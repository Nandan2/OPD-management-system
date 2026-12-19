"""Inference pipeline: validation -> rules -> ML -> confidence -> final recommendation."""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from xgboost import XGBClassifier

from .features import TextEmbedder, build_features
from .rules import (
    DEPARTMENTS, RED_FLAG_CODES, RED_FLAG_LABELS, TRIAGE_LEVEL_NAMES, apply_level_safety,
    assessability, clean_vitals, get_age_years, normalize_complaint, rule_red_flags,
    vital_rule_override,
)

PACKAGE_DIR = Path(__file__).resolve().parent
DEFAULT_ARTIFACT_DIR = PACKAGE_DIR / "artifacts"
DEFAULT_DATA_DIR = PACKAGE_DIR.parents[1] / "data"


def cost_matrix(miss_mult: float = 1.0, over_mult: float = 1.0, under_mult: float = 1.0) -> np.ndarray:
    """Cost[true-1, pred-1] for levels 1..5, matching evaluate.py's cost model."""
    c = np.zeros((5, 5), dtype=float)
    for t in range(1, 6):
        for p in range(1, 6):
            if t <= 2:
                c[t - 1, p - 1] = 0.0 if p <= 2 else 20.0 * miss_mult
            elif p > t:
                c[t - 1, p - 1] = 2.0 * (p - t) * under_mult
            elif p < t:
                c[t - 1, p - 1] = min(1.0 * (t - p) * over_mult, 4.0)
    return c


def decide_levels(probs: np.ndarray, miss_mult: float = 1.0, over_mult: float = 1.0, under_mult: float = 1.0) -> np.ndarray:
    """Choose the level with the lowest expected safety-weighted cost."""
    c = cost_matrix(miss_mult, over_mult, under_mult)
    # c[true_level - 1, predicted_level - 1]: sum over true classes for each prediction.
    expected = np.asarray(probs, dtype=float) @ c
    return expected.argmin(axis=1) + 1


@dataclass
class ModelArtifacts:
    embedder: TextEmbedder
    level_model: XGBClassifier
    dept_model: XGBClassifier
    dept_classes: list[str]
    flag_models: dict[str, XGBClassifier]
    meta: dict[str, Any]
    feature_columns: list[str]


class TriageEngine:
    """Loaded model artifacts plus the deterministic safety layer."""

    def __init__(self, artifact_dir: str | Path = DEFAULT_ARTIFACT_DIR) -> None:
        self.artifact_dir = Path(artifact_dir)
        self._load()

    def _load(self) -> None:
        a = self.artifact_dir
        meta = json.loads((a / "meta.json").read_text(encoding="utf-8"))
        self.embedder = joblib.load(a / "embedder.joblib")
        self.level_model = XGBClassifier()
        self.level_model.load_model(str(a / "level_model.json"))
        self.dept_model = XGBClassifier()
        self.dept_model.load_model(str(a / "dept_model.json"))
        self.dept_classes = meta["dept_classes"]
        self.feature_columns = meta["feature_columns"]
        self.flag_models: dict[str, XGBClassifier] = {}
        for code in meta["flag_codes"]:
            path = a / "flags" / f"{code}.json"
            if path.exists():
                m = XGBClassifier()
                m.load_model(str(path))
                self.flag_models[code] = m
        self.meta = meta
        self.flag_thresholds: dict[str, float] = meta["flag_thresholds"]
        self.rule_union_flags: set[str] = set(meta.get("flag_rule_union_enabled", []))

    # ------------------------------------------------------------------ batch
    def predict_dataframe(self, df: pd.DataFrame) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
        """Predict a batch. Returns the submission frame and rich per-visit results."""
        if df.empty:
            empty = pd.DataFrame(columns=["visit_id", "triage_level", "department", "red_flags", "confidence"])
            return empty, []
        X = build_features(df, self.embedder)
        X = X.reindex(columns=self.feature_columns, fill_value=0.0)
        level_probs = self.level_model.predict_proba(X)
        level_probs = self._align_probs(level_probs, self.level_model.classes_, np.arange(5))
        dept_probs = self.dept_model.predict_proba(X)
        dept_probs = self._align_probs(dept_probs, self.dept_model.classes_, np.arange(len(self.dept_classes)))

        flag_probs: dict[str, np.ndarray] = {}
        for code, model in self.flag_models.items():
            p = np.asarray(model.predict_proba(X), dtype=float)
            flag_probs[code] = p[:, 1] if p.ndim == 2 and p.shape[1] > 1 else p.ravel()

        decision = self.meta.get("decision", {})
        miss_mult = float(decision.get("miss_multiplier", 1.0))
        over_mult = float(decision.get("over_multiplier", 1.0))
        under_mult = float(decision.get("under_multiplier", 1.0))
        ml_levels = decide_levels(level_probs, miss_mult, over_mult, under_mult)
        ml_depts = [self.dept_classes[i] for i in dept_probs.argmax(axis=1)]

        rows: list[dict[str, Any]] = []
        rich: list[dict[str, Any]] = []
        for pos, (_, rec) in enumerate(df.iterrows()):
            vitals = clean_vitals(rec)
            assess = assessability(rec, vitals)
            override = vital_rule_override(rec, vitals)
            r_flags = rule_red_flags(rec, vitals)
            ml_flags = [code for code in RED_FLAG_CODES if flag_probs.get(code, np.zeros(len(df)))[pos] >= self.flag_thresholds.get(code, 0.5)]
            # All high-precision rule flags are kept; per-code tuning only decides
            # whether safety rules are unioned with a model's output.
            flags = sorted(set(ml_flags) | {c for c in r_flags if c in self.rule_union_flags})
            red_flag_details = [
                {"code": c, "label": RED_FLAG_LABELS.get(c, c), "source": "rule+model" if (c in ml_flags and c in r_flags) else ("rule" if c in r_flags else "model"),
                 "probability": round(float(flag_probs.get(c, np.zeros(len(df)))[pos]), 4)}
                for c in flags
            ]
            p_levels = {str(i + 1): round(float(level_probs[pos, i]), 4) for i in range(5)}
            p_emerg = float(level_probs[pos, 0] + level_probs[pos, 1])

            if assess["abstain"]:
                final_level: int | None = None
                dept = ""
                confidence = round(min(0.35, float(level_probs[pos].max()) * 0.5), 4)
                level_reasons = [assess["reason"]]
                override_applied = False
            else:
                raw_ml = int(ml_levels[pos])
                final_level, level_reasons = apply_level_safety(raw_ml, override, flags)
                override_applied = bool(override.get("override_active")) and (final_level != raw_ml or override["emergency_override"])
                if final_level <= 2:
                    dept = "Emergency/Casualty"
                else:
                    dept = ml_depts[pos]
                    if dept == "Emergency/Casualty":
                        dept = "General Medicine"
                    age = get_age_years(rec)
                    if age < 12 and dept in {"General Medicine", "Pulmonology/Chest & TB", "Cardiology"}:
                        dept = "Paediatrics"
                        level_reasons.append("Child under 12 with a medical complaint: Paediatrics")
                if override.get("override_active"):
                    for t in override["triggers"]:
                        if final_level is not None and t["level"] <= max(final_level, raw_ml):
                            level_reasons.append(f"{t['rule']}: {t['value']}")
                confidence = round(float(min(1.0, max(0.0, level_probs[pos].max()))), 4)

            rows.append({
                "visit_id": rec.get("visit_id", f"LIVE-{pos + 1}"),
                "triage_level": "ABSTAIN" if final_level is None else int(final_level),
                "department": dept,
                "red_flags": ";".join(flags),
                "confidence": confidence,
            })
            rich.append({
                "visit_id": rec.get("visit_id", f"LIVE-{pos + 1}"),
                "ml_level": None if assess["abstain"] else int(ml_levels[pos]),
                "ml_department": None if assess["abstain"] else ml_depts[pos],
                "final_level": final_level,
                "level_name": TRIAGE_LEVEL_NAMES.get(final_level, "Cannot assess") if final_level else "Cannot assess",
                "department": dept,
                "red_flags": flags,
                "red_flag_details": red_flag_details,
                "rule_flags": r_flags,
                "ml_flags": ml_flags,
                "confidence": confidence,
                "level_probabilities": p_levels,
                "emergency_probability": round(p_emerg, 4),
                "abstain": bool(assess["abstain"]),
                "abstain_reason": assess["reason"],
                "override_applied": bool(override_applied),
                "override": override,
                "rule_override_status": (
                    "Emergency rule overrides model" if override.get("emergency_override") and override_applied else
                    "Safety rule raised urgency" if override_applied else
                    "Rules checked - no override" if not assess["abstain"] else "Not applicable - ABSTAIN"
                ),
                "level_reasons": level_reasons,
                "red_flag_override": bool(flags and not assess["abstain"] and int(ml_levels[pos]) > 2),
                "vitals": {k: vitals[k] for k in ["sbp", "dbp", "hr", "temp", "spo2", "usable_vitals"]},
                "vital_inputs": {k: vitals[k] for k in ["raw_sbp", "raw_dbp", "raw_hr", "raw_temp", "raw_spo2"]},
                "vital_warnings": vitals["warnings"],
                "flags_ml": [{"code": c, "label": RED_FLAG_LABELS.get(c, c), "probability": round(float(flag_probs.get(c, np.zeros(len(df)))[pos]), 4)} for c in RED_FLAG_CODES if flag_probs.get(c, np.zeros(len(df)))[pos] > 0.1],
            })
        return pd.DataFrame(rows, columns=["visit_id", "triage_level", "department", "red_flags", "confidence"]), rich

    @staticmethod
    def _align_probs(probs: np.ndarray, classes: np.ndarray, expected: np.ndarray) -> np.ndarray:
        out = np.zeros((probs.shape[0], len(expected)), dtype=float)
        for j, cls in enumerate(classes):
            idx = int(cls)
            if 0 <= idx < len(expected):
                out[:, idx] = probs[:, j]
        return out

    # ---------------------------------------------------------------- single
    def predict_patient(self, record: dict[str, Any]) -> dict[str, Any]:
        """Predict one patient. Includes explanation and safety-layer state."""
        df = pd.DataFrame([record])
        _, rich = self.predict_dataframe(df)
        return self._explain_single(rich[0], record)

    def _explain_single(self, r: dict[str, Any], record: dict[str, Any]) -> dict[str, Any]:
        level = r["final_level"]
        ml_level = r["ml_level"]
        main_reason = ""
        if r["abstain"]:
            main_reason = "The intake form does not contain enough usable information for a safe triage decision."
        elif r["override"]["emergency_override"] and r["override_applied"]:
            trig = "; ".join(f"{t['rule']} ({t['value']})" for t in r["override"]["triggers"] if t["level"] <= 2)
            main_reason = f"Hard-coded vital-sign rule overrides the ML model: {trig}."
        elif r["red_flag_override"]:
            main_reason = "A red-flag rule requires at least Emergency (level 2), so the model's lower-acuity suggestion was raised."
        elif r["override_applied"]:
            trig = "; ".join(f"{t['rule']} ({t['value']})" for t in r["override"]["triggers"] if t["level"] == r["override"]["override_level"])
            main_reason = f"Safety rule raised the recommendation: {trig}."
        elif level is not None:
            probs = r["level_probabilities"]
            main_reason = (
                f"The model recommends {TRIAGE_LEVEL_NAMES[level]} (level {level}) with "
                f"{probs[str(level)] * 100:.0f}% class probability. No critical vital-sign override fired."
            )
            if r["department"] == "Emergency/Casualty":
                main_reason += " All level 1-2 patients go to Emergency/Casualty."
            elif r["red_flags"]:
                main_reason += " Red flags are listed for clinician review."
        vitals = r["vitals"]
        vitals_summary = []
        if vitals["sbp"] is not None and vitals["dbp"] is not None:
            vitals_summary.append(f"BP {vitals['sbp']:.0f}/{vitals['dbp']:.0f} mmHg")
        elif vitals["sbp"] is not None:
            vitals_summary.append(f"Systolic BP {vitals['sbp']:.0f} mmHg")
        if vitals["hr"] is not None:
            vitals_summary.append(f"Pulse {vitals['hr']:.0f}/min")
        if vitals["temp"] is not None:
            vitals_summary.append(f"Temperature {vitals['temp']:.1f} C")
        if vitals["spo2"] is not None:
            vitals_summary.append(f"SpO2 {vitals['spo2']:.0f}%")
        return {
            **r,
            "triage_level": "ABSTAIN" if level is None else level,
            "level_name": TRIAGE_LEVEL_NAMES.get(level, "Cannot assess") if level else "Cannot assess",
            "explanation": main_reason,
            "vitals_summary": ", ".join(vitals_summary) if vitals_summary else "No usable vital signs recorded",
            "normalized_complaint": normalize_complaint(record.get("chief_complaint")),
            "age_years": get_age_years(record),
            "model_version": self.meta.get("model_version", "1.0.0"),
            "scoring_note": "Synthetic hackathon model. Clinician review is required. Not for clinical use.",
        }

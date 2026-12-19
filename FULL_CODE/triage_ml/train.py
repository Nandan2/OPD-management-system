#!/usr/bin/env python3
"""Train TRIAGE AI on the labelled training split and write the official submission.

    python -m triage_ml.train

Validation is a time-based holdout (last 6 OPD dates of the training period).
The final artifacts are refit on all labelled training data. No hidden test
labels are used. All metrics come from the official evaluate.py.
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from xgboost import XGBClassifier

PACKAGE_DIR = Path(__file__).resolve().parent
ROOT = PACKAGE_DIR.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import evaluate as official  # noqa: E402

from triage_ml.features import TextEmbedder, build_features  # noqa: E402
from triage_ml.pipeline import TriageEngine, decide_levels  # noqa: E402
from triage_ml.rules import (  # noqa: E402
    DEPARTMENTS, RED_FLAG_CODES, RED_FLAG_LABELS, apply_level_safety, assessability,
    clean_vitals, get_age_years, rule_red_flags, vital_rule_override,
)

ARTIFACT_DIR = PACKAGE_DIR / "artifacts"
DATA_DIR = ROOT / "data"
SUBMISSION_PATH = ROOT / "submission" / "H1_predictions.csv"
VALIDATION_START = "2026-08-24T00:00:00"
SEED = 42
MODEL_VERSION = "triage-ai-xgb-1.0.0"


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def parse_flags(value: Any) -> set[str]:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return set()
    s = str(value).strip()
    if not s or s.lower() == "nan":
        return set()
    return {x.strip() for x in s.replace(",", ";").split(";") if x.strip()}


def f1_counts(y_true: np.ndarray, y_pred: np.ndarray) -> tuple[float, float, float, int, int, int]:
    tp = int(((y_true == 1) & (y_pred == 1)).sum())
    fp = int(((y_true == 0) & (y_pred == 1)).sum())
    fn = int(((y_true == 1) & (y_pred == 0)).sum())
    prec = tp / (tp + fp) if (tp + fp) else (1.0 if fn == 0 else 0.0)
    rec = tp / (tp + fn) if (tp + fn) else 1.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
    return f1, prec, rec, tp, fp, fn


def fit_flag(X_tr, y_tr, X_val, y_val, n_estimators: int, seed: int) -> tuple[XGBClassifier, int]:
    n_pos = int(y_tr.sum())
    n_neg = int(len(y_tr) - n_pos)
    spw = float(np.clip(np.sqrt(max(n_neg, 1) / max(n_pos, 1)), 1.0, 8.0))
    model = XGBClassifier(
        objective="binary:logistic", eval_metric="logloss", n_estimators=n_estimators,
        learning_rate=0.05, max_depth=4, min_child_weight=1, subsample=0.9,
        colsample_bytree=0.8, reg_lambda=1.0, scale_pos_weight=spw,
        tree_method="hist", n_jobs=-1, random_state=seed + 7, early_stopping_rounds=30,
    )
    model.fit(X_tr, y_tr, eval_set=[(X_val, y_val)], verbose=False)
    best = int(getattr(model, "best_iteration", n_estimators - 1))
    return model, best


def predict_flags_val(flag_models: dict[str, XGBClassifier], X: pd.DataFrame) -> dict[str, np.ndarray]:
    out = {}
    for code, model in flag_models.items():
        p = model.predict_proba(X)
        out[code] = p[:, 1] if p.ndim == 2 and p.shape[1] > 1 else p.ravel()
    return out


def build_validation_submission(
    val_df: pd.DataFrame, level_probs: np.ndarray, ml_depts: list[str], flag_probs: dict[str, np.ndarray],
    thresholds: dict[str, float], rule_union: set[str], miss_mult: float,
) -> pd.DataFrame:
    ml_levels = decide_levels(level_probs, miss_mult)
    rows = []
    for pos, (_, rec) in enumerate(val_df.iterrows()):
        vitals = clean_vitals(rec)
        assess = assessability(rec, vitals)
        override = vital_rule_override(rec, vitals)
        r_flags = set(rule_red_flags(rec, vitals))
        ml_flags = {c for c in RED_FLAG_CODES if c in flag_probs and flag_probs[c][pos] >= thresholds[c]}
        flags = sorted(ml_flags | {c for c in r_flags if c in rule_union})
        if assess["abstain"]:
            p_level, p_dept = 0, ""
        else:
            p_level, _ = apply_level_safety(int(ml_levels[pos]), override, flags)
            if p_level <= 2:
                p_dept = "Emergency/Casualty"
            else:
                p_dept = ml_depts[pos]
                if p_dept == "Emergency/Casualty":
                    p_dept = "General Medicine"
                age = get_age_years(rec)
                if age < 12 and p_dept in {"General Medicine", "Pulmonology/Chest & TB", "Cardiology"}:
                    p_dept = "Paediatrics"
        rows.append({
            "visit_id": rec["visit_id"], "p_level": int(p_level), "p_dept": p_dept,
            "p_flags": flags, "p_conf": float(np.max(level_probs[pos])),
        })
    return pd.DataFrame(rows)


def main() -> None:
    started = time.time()
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    (ARTIFACT_DIR / "flags").mkdir(exist_ok=True)
    (ROOT / "submission").mkdir(exist_ok=True)

    log("Loading labelled training data")
    intake = pd.read_csv(DATA_DIR / "intake_train.csv")
    labels = pd.read_csv(DATA_DIR / "train_labels.csv")
    df = intake.merge(labels, on="visit_id", how="inner", validate="one_to_one")
    df = df.sort_values("arrival_ts").reset_index(drop=True)
    log(f"Rows: {len(df)} | levels: {df['triage_level'].value_counts().sort_index().to_dict()}")

    val_mask = df["arrival_ts"] >= VALIDATION_START
    train_df = df.loc[~val_mask].reset_index(drop=True)
    val_df = df.loc[val_mask].reset_index(drop=True)
    log(f"Time holdout: train={len(train_df)} val={len(val_df)} (from {VALIDATION_START})")

    y_level_tr = train_df["triage_level"].astype(int).to_numpy() - 1
    y_level_val = val_df["triage_level"].astype(int).to_numpy() - 1
    y_emerg_tr = train_df["true_emergency"].astype(int).to_numpy()

    # ---------------------------------------------------------- text features
    log("Fitting multilingual TF-IDF + SVD text embeddings (word + char n-grams)")
    embedder = TextEmbedder(n_components=160, random_state=SEED)
    embedder.fit_transform(train_df["chief_complaint"])
    X_tr = build_features(train_df, embedder)
    X_val = build_features(val_df, embedder)
    feature_columns = list(X_tr.columns)
    log(f"Feature matrix: train={X_tr.shape} val={X_val.shape}")

    # ------------------------------------------------------------- level model
    log("Training 5-level XGBoost classifier")
    level_model = XGBClassifier(
        objective="multi:softprob", num_class=5, eval_metric="mlogloss",
        n_estimators=1200, learning_rate=0.035, max_depth=6, min_child_weight=2,
        subsample=0.9, colsample_bytree=0.7, reg_lambda=1.5, reg_alpha=0.2,
        tree_method="hist", n_jobs=-1, random_state=SEED, early_stopping_rounds=70,
    )
    level_model.fit(X_tr, y_level_tr, eval_set=[(X_val, y_level_val)], verbose=False)
    best_level_iter = int(getattr(level_model, "best_iteration", 1199))
    level_probs_val = level_model.predict_proba(X_val)
    log(f"Level model best_iteration={best_level_iter} | val logloss={level_model.best_score:.4f}")

    # -------------------------------------------------------- department model
    log("Training 13-department XGBoost classifier on non-emergency visits")
    dept_classes = sorted(train_df.loc[train_df["triage_level"] >= 3, "department"].unique().tolist())
    dept_to_idx = {d: i for i, d in enumerate(dept_classes)}
    tr_dept_mask = (train_df["triage_level"] >= 3).to_numpy()
    val_dept_mask = (val_df["triage_level"] >= 3).to_numpy()
    y_dept_tr = train_df.loc[tr_dept_mask, "department"].map(dept_to_idx).astype(int).to_numpy()
    y_dept_val = val_df.loc[val_dept_mask, "department"].map(dept_to_idx).astype(int).to_numpy()
    dept_model = XGBClassifier(
        objective="multi:softprob", num_class=len(dept_classes), eval_metric="mlogloss",
        n_estimators=950, learning_rate=0.04, max_depth=6, min_child_weight=2,
        subsample=0.9, colsample_bytree=0.7, reg_lambda=1.5,
        tree_method="hist", n_jobs=-1, random_state=SEED + 1, early_stopping_rounds=60,
    )
    dept_model.fit(X_tr.loc[tr_dept_mask], y_dept_tr, eval_set=[(X_val.loc[val_dept_mask], y_dept_val)], verbose=False)
    best_dept_iter = int(getattr(dept_model, "best_iteration", 949))
    dept_probs_val = dept_model.predict_proba(X_val)
    # Align department probabilities to dept_classes order.
    aligned_dept = np.zeros((len(X_val), len(dept_classes)))
    for j, cls in enumerate(dept_model.classes_):
        aligned_dept[:, int(cls)] = dept_probs_val[:, j]
    ml_depts_val = [dept_classes[i] for i in aligned_dept.argmax(axis=1)]
    log(f"Dept model best_iteration={best_dept_iter} | val logloss={dept_model.best_score:.4f}")

    # ---------------------------------------------------------- red-flag models
    log("Training one-vs-rest red-flag XGBoost models")
    y_flags_tr = {c: np.array([1 if c in s else 0 for s in train_df["red_flags"].map(parse_flags)], dtype=int) for c in RED_FLAG_CODES}
    y_flags_val = {c: np.array([1 if c in s else 0 for s in val_df["red_flags"].map(parse_flags)], dtype=int) for c in RED_FLAG_CODES}
    flag_models: dict[str, XGBClassifier] = {}
    flag_best_iter: dict[str, int] = {}
    for code in RED_FLAG_CODES:
        n_pos = int(y_flags_tr[code].sum())
        if n_pos == 0:
            log(f"  {code}: skipped (no training positives)")
            continue
        model, best = fit_flag(X_tr, y_flags_tr[code], X_val, y_flags_val[code], 320, SEED + len(flag_models))
        flag_models[code] = model
        flag_best_iter[code] = best
    flag_probs_val = predict_flags_val(flag_models, X_val)
    log(f"Flag models trained: {len(flag_models)}")

    # Precompute safety-rule flags on validation.
    val_rule_flags = [set(rule_red_flags(r, clean_vitals(r))) for _, r in val_df.iterrows()]

    # Tune per-code thresholds and whether to union the rule.
    log("Tuning red-flag thresholds on validation")
    thresholds: dict[str, float] = {}
    rule_union_enabled: list[str] = []
    flag_report: dict[str, Any] = {}
    grid = np.round(np.arange(0.02, 0.91, 0.02), 2)
    for code in RED_FLAG_CODES:
        yt = y_flags_val[code]
        n_true = int(yt.sum())
        rule_pred = np.array([1 if code in s else 0 for s in val_rule_flags], dtype=int)
        if code not in flag_probs_val:
            thresholds[code] = 0.5
            f1, prec, rec, tp, fp, fn = f1_counts(yt, rule_pred) if rule_pred.sum() else (1.0, 1.0, 1.0, 0, 0, 0)
            flag_report[code] = {"label": RED_FLAG_LABELS[code], "threshold": 0.5, "rule_union": False, "val_true": n_true,
                                 "f1": round(f1, 4), "precision": round(prec, 4), "recall": round(rec, 4), "tp": tp, "fp": fp, "fn": fn}
            continue
        probs = flag_probs_val[code]
        rf1, rprec, rrec, _, _, _ = f1_counts(yt, rule_pred)
        best_ml = (-1.0, 0.5, 1.0)
        best_union = (-1.0, 0.5)
        for th in grid:
            mp = (probs >= th).astype(int)
            f1_ml, _, _, _, _, _ = f1_counts(yt, mp)
            if f1_ml > best_ml[0] + 1e-12:
                best_ml = (f1_ml, float(th), 1.0)
            up = ((mp == 1) | (rule_pred == 1)).astype(int)
            f1_u, _, _, _, _, _ = f1_counts(yt, up)
            if f1_u > best_union[0] + 1e-12:
                best_union = (f1_u, float(th))
        # Use safety-rule union only when the rule is precise enough and does not hurt F1.
        enable_union = (rf1 >= 0.45) and (best_union[0] >= best_ml[0] - 0.015)
        if enable_union:
            th = best_union[1]
            union_set = True
            rule_union_enabled.append(code)
        else:
            th = best_ml[1]
            union_set = False
        thresholds[code] = round(float(th), 3)
        pred = ((probs >= th) | (rule_pred == 1 if union_set else False)).astype(int)
        f1, prec, rec, tp, fp, fn = f1_counts(yt, pred)
        flag_report[code] = {
            "label": RED_FLAG_LABELS[code], "threshold": thresholds[code], "rule_union": union_set,
            "val_true": n_true, "f1": round(f1, 4), "precision": round(prec, 4), "recall": round(rec, 4),
            "tp": tp, "fp": fp, "fn": fn, "rule_f1_alone": round(rf1, 4),
        }
    log(f"Rule union enabled for: {rule_union_enabled}")

    # -------------------------------------------------- tune emergency penalty
    log("Tuning the decision-rule emergency penalty with evaluate.py")
    truth_val = official.load_truth(str(DATA_DIR / "train_labels.csv"))
    truth_val = truth_val[truth_val["visit_id"].isin(set(val_df["visit_id"]))].copy()
    tuning_history = []
    best = None
    for miss_mult in [0.7, 0.85, 1.0, 1.15, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 7.0, 10.0]:
        sub = build_validation_submission(
            val_df, level_probs_val, ml_depts_val, flag_probs_val, thresholds, set(rule_union_enabled), miss_mult,
        )
        res = official.score(sub, truth_val)
        tuning_history.append({
            "miss_multiplier": miss_mult, "primary_score": res["primary_score"],
            "emergency_recall": res["emergency_recall"], "normalised_safety_score": res["normalised_safety_score"],
            "missed_emergencies": res["n_missed_emergencies"], "n_abstain": res["n_abstain"],
        })
        log(f"  miss_mult={miss_mult:>4}: primary={res['primary_score']:.4f} recall={res['emergency_recall']:.4f} "
            f"safety={res['normalised_safety_score']:.4f} missed={res['n_missed_emergencies']}")
        if best is None or res["primary_score"] > best[0] + 1e-9:
            best = (res["primary_score"], miss_mult, sub.copy(), res)
    assert best is not None
    best_primary, best_miss_mult, best_sub, best_res = best
    log(f"Selected miss_multiplier={best_miss_mult} | validation primary={best_primary:.4f} | emergency recall={best_res['emergency_recall']:.4f}")

    official.report(best_res)
    metrics = {
        "model_version": MODEL_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "validation": {
            "method": "time-based holdout (last 6 OPD dates of labelled training period: 2026-08-24 to 2026-08-29)",
            "n_train": int(len(train_df)), "n_validation": int(len(val_df)),
            "validation_start": VALIDATION_START,
        },
        "official_evaluate": best_res,
        "decision": {
            "miss_multiplier": best_miss_mult, "over_multiplier": 1.0, "under_multiplier": 1.0,
            "method": "expected-cost minimisation over XGBoost class probabilities, followed by hard safety rules",
        },
        "tuning_history": tuning_history,
        "flag_thresholds": thresholds,
        "flag_rule_union_enabled": sorted(rule_union_enabled),
        "flag_metrics": flag_report,
        "models": {
            "level": {"type": "XGBClassifier multi:softprob", "n_estimators": best_level_iter + 1, "classes": 5},
            "department": {"type": "XGBClassifier multi:softprob", "n_estimators": best_dept_iter + 1, "classes": len(dept_classes)},
            "red_flags": {"type": "30 one-vs-rest XGBClassifier binary:logistic", "trained": len(flag_models)},
            "text_embeddings": {"type": "TF-IDF word(1,2) + char_wb(2,5) -> TruncatedSVD(160) + L2 normalisation", "dimensions": 160},
            "assessability": {"type": "deterministic primer-section-7 gate", "features": ["complaint informativeness", "usable vital count"]},
        },
        "feature_count": len(feature_columns),
        "safety_note": "Validation metrics use synthetic data and the official evaluate.py. The triage rubric is simplified for the hackathon and is not for clinical use.",
    }
    (ARTIFACT_DIR / "validation_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    best_sub[["visit_id", "p_level", "p_dept", "p_flags", "p_conf"]].rename(columns={
        "p_level": "triage_level", "p_dept": "department", "p_flags": "red_flags", "p_conf": "confidence",
    }).to_csv(ARTIFACT_DIR / "validation_predictions.csv", index=False)

    # ------------------------------------------------------ refit on all data
    log("Refitting embeddings and all models on 100% of labelled training data")
    full_embedder = TextEmbedder(n_components=160, random_state=SEED)
    full_embedder.fit_transform(df["chief_complaint"])
    X_full = build_features(df, full_embedder)[feature_columns]

    level_full = XGBClassifier(
        objective="multi:softprob", num_class=5, eval_metric="mlogloss",
        n_estimators=int(best_level_iter * 1.12) + 25, learning_rate=0.035, max_depth=6, min_child_weight=2,
        subsample=0.9, colsample_bytree=0.7, reg_lambda=1.5, reg_alpha=0.2,
        tree_method="hist", n_jobs=-1, random_state=SEED,
    )
    level_full.fit(X_full, df["triage_level"].astype(int).to_numpy() - 1, verbose=False)

    full_dept_mask = (df["triage_level"] >= 3).to_numpy()
    y_dept_full = df.loc[full_dept_mask, "department"].map(dept_to_idx).astype(int).to_numpy()
    dept_full = XGBClassifier(
        objective="multi:softprob", num_class=len(dept_classes), eval_metric="mlogloss",
        n_estimators=int(best_dept_iter * 1.12) + 20, learning_rate=0.04, max_depth=6, min_child_weight=2,
        subsample=0.9, colsample_bytree=0.7, reg_lambda=1.5,
        tree_method="hist", n_jobs=-1, random_state=SEED + 1,
    )
    dept_full.fit(X_full.loc[full_dept_mask], y_dept_full, verbose=False)

    for code, model in flag_models.items():
        y_full = np.array([1 if code in s else 0 for s in df["red_flags"].map(parse_flags)], dtype=int)
        n_pos = int(y_full.sum())
        n_neg = int(len(y_full) - n_pos)
        spw = float(np.clip(np.sqrt(max(n_neg, 1) / max(n_pos, 1)), 1.0, 8.0))
        m = XGBClassifier(
            objective="binary:logistic", eval_metric="logloss",
            n_estimators=int(flag_best_iter[code] * 1.12) + 15, learning_rate=0.05, max_depth=4,
            min_child_weight=1, subsample=0.9, colsample_bytree=0.8, reg_lambda=1.0,
            scale_pos_weight=spw, tree_method="hist", n_jobs=-1, random_state=SEED + 7,
        )
        m.fit(X_full, y_full, verbose=False)
        m.save_model(str(ARTIFACT_DIR / "flags" / f"{code}.json"))
    level_full.save_model(str(ARTIFACT_DIR / "level_model.json"))
    dept_full.save_model(str(ARTIFACT_DIR / "dept_model.json"))
    joblib.dump(full_embedder, ARTIFACT_DIR / "embedder.joblib", compress=3)

    meta = {
        "model_version": MODEL_VERSION,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "feature_columns": feature_columns,
        "feature_count": len(feature_columns),
        "level_classes": [1, 2, 3, 4, 5],
        "dept_classes": dept_classes,
        "flag_codes": [c for c in RED_FLAG_CODES if c in flag_models],
        "flag_thresholds": thresholds,
        "flag_rule_union_enabled": sorted(rule_union_enabled),
        "decision": metrics["decision"],
        "validation_metrics": best_res,
        "safety_note": metrics["safety_note"],
    }
    (ARTIFACT_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    # --------------------------------------------------- test predictions CSV
    log("Generating test predictions with refit models")
    test_df = pd.read_csv(DATA_DIR / "intake_test.csv")
    engine = TriageEngine(ARTIFACT_DIR)
    pred, _ = engine.predict_dataframe(test_df)
    pred.to_csv(SUBMISSION_PATH, index=False, encoding="utf-8")
    # Official format check + coverage check.
    loaded = official.load_submission(str(SUBMISSION_PATH))
    test_ids = set(test_df["visit_id"])
    got_ids = set(loaded["visit_id"])
    assert len(loaded) == len(test_df), f"row count {len(loaded)} != {len(test_df)}"
    assert got_ids == test_ids, f"ID mismatch: missing={len(test_ids - got_ids)} extra={len(got_ids - test_ids)}"
    log(f"Submission written: {SUBMISSION_PATH} ({len(loaded)} rows)")
    log("Prediction distribution:")
    print(pred["triage_level"].astype(str).value_counts().sort_index().to_string())
    print("\nDepartment distribution:")
    print(pred["department"].replace("", "(ABSTAIN)").value_counts().to_string())

    summary = {
        "validation_primary_score": best_res["primary_score"],
        "emergency_recall": best_res["emergency_recall"],
        "safety_score": best_res["normalised_safety_score"],
        "department_accuracy": best_res["department_accuracy"],
        "red_flag_micro_f1": best_res["red_flag_micro_f1"],
        "abstention_rate": round(best_res["n_abstain"] / best_res["n_scored"], 4),
        "miss_multiplier": best_miss_mult,
        "submission_rows": int(len(loaded)),
        "elapsed_seconds": round(time.time() - started, 1),
    }
    (ARTIFACT_DIR / "training_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    log(f"Done in {time.time() - started:.1f}s | {summary}")


if __name__ == "__main__":
    main()

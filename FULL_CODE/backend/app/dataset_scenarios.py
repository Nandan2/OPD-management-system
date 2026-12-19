"""Populate the live OPD dashboard with a curated, all-scenario sample from SQLite datasets.

Reads real rows from ``intake_train`` joined with ``train_labels`` (never hard-coded values),
registers them for today's OPD date with ``source="dataset_sample"``, and runs real AI
triage assessments so every scenario appears immediately on ``/dashboard`` and ``/queue``.

Usage from FULL_CODE/backend:
    python -m app.dataset_scenarios
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, time as dtime, timedelta
from pathlib import Path
from typing import Any

FULL_CODE_DIR = Path(__file__).resolve().parents[2]
if str(FULL_CODE_DIR) not in sys.path:
    sys.path.insert(0, str(FULL_CODE_DIR))

from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import SessionLocal, init_db
from .models import Assessment, AuditLog, IntakeTrainRecord, Patient, TrainLabel, now_local
from .schemas import PatientCreate
from .services import get_engine, register_patient

# Curated representative visit_ids spanning:
# - Levels 1, 2, 3, 4, 5 and ABSTAIN / unassessable
# - All 13 departments
# - Infant (<2 yr), pregnant (Y / unknown), elderly (75+), sex=Other
# - Ambulance-referred, brought by family, walk-in
# - Vital anomalies: BP 0/0, SpO2 105 & 999, Fahrenheit temp 102.0, missing BP, missing all vitals
# - Multilingual complaints: English, Hinglish, Marathi, Bengali-transliterated, Devanagari
# - Multi red flags, shock/hypoxia, bleeding/trauma, seizure, anaphylaxis, snakebite, sepsis
DATASET_SCENARIO_IDS: list[tuple[str, str]] = [
    ("L1_cardiac_shock_marathi", "OPD-0VRDDIXZ"),
    ("L1_stroke_unconscious_bengali", "OPD-12JSLXCW"),
    ("L1_hypoxia_respiratory", "OPD-1PDCMNAW"),
    ("L1_major_trauma_bleeding", "OPD-2FBBFROZ"),
    ("L2_infant_seizure_bengali", "OPD-07BXHF24"),
    ("L2_pregnant_reduced_fm", "OPD-02WHGN7C"),
    ("L2_elderly_sepsis_multi_rf", "OPD-02TYVKAX"),
    ("L2_anaphylaxis_missing_bp", "OPD-08TCS1YB"),
    ("L2_snakebite_marathi_preg_unknown", "OPD-08FSUC29"),
    ("L2_snakebite_devanagari", "OPD-0WMTN49B"),
    ("anomaly_spo2_999_elderly", "OPD-H4NX3567"),
    ("anomaly_spo2_105_pulmonology", "OPD-R1067PSM"),
    ("anomaly_temp_102_fahrenheit", "OPD-00YKASWD"),
    ("anomaly_bp_zero_fever", "OPD-95YIJRNG"),
    ("missing_bp_dog_bite_surgery", "OPD-00ARIWBN"),
    ("abstain_vague_hinglish", "OPD-03OVIEKH"),
    ("abstain_missing_all_vitals", "OPD-09BCAQAZ"),
    ("dept_cardiology_sex_other", "OPD-1SIX44QA"),
    ("dept_dental_child", "OPD-04P4A6IG"),
    ("dept_dermatology", "OPD-00QDNZYK"),
    ("dept_ent_epistaxis", "OPD-0CIIEM6P"),
    ("dept_obgyn_anc_pregnant", "OPD-0867T1TE"),
    ("dept_ophthalmology", "OPD-0GL58SFM"),
    ("dept_orthopaedics_fall", "OPD-00XVTITA"),
    ("dept_paediatrics", "OPD-0BNJ6NJT"),
    ("dept_psychiatry_withdrawal", "OPD-9QVUBCBI"),
]


def load_dataset_scenarios_into_dashboard(db: Session) -> dict[str, Any]:
    """Insert curated dataset rows into today's live dashboard with real AI triage."""
    engine = get_engine()
    now = now_local()
    midnight = datetime.combine(now.date(), dtime.min)
    window_start = max(midnight + timedelta(minutes=1), now - timedelta(hours=3))
    window_end = max(window_start, now - timedelta(minutes=1))

    visit_ids = [vid for _, vid in DATASET_SCENARIO_IDS]
    existing_ids = set(db.scalars(select(Patient.visit_id).where(Patient.visit_id.in_(visit_ids))).all())
    rows = db.execute(
        select(IntakeTrainRecord, TrainLabel)
        .join(TrainLabel, IntakeTrainRecord.visit_id == TrainLabel.visit_id)
        .where(IntakeTrainRecord.visit_id.in_(visit_ids))
    ).all()
    by_id = {intake.visit_id: (intake, label) for intake, label in rows}

    created: list[dict[str, Any]] = []
    skipped: list[str] = []
    missing: list[str] = []
    n = len(DATASET_SCENARIO_IDS)

    for idx, (tag, vid) in enumerate(DATASET_SCENARIO_IDS):
        if vid in existing_ids:
            skipped.append(vid)
            continue
        pair = by_id.get(vid)
        if pair is None:
            missing.append(vid)
            continue
        intake, label = pair
        frac = idx / max(1, n - 1)
        arrival = window_start + (window_end - window_start) * frac

        payload = PatientCreate(
            visit_id=intake.visit_id,
            age_years=intake.age_years if intake.age_years is not None else 0,
            age_months=intake.age_months,
            sex=intake.sex if intake.sex in {"M", "F", "Other"} else "Other",
            pregnant=intake.pregnant,
            arrival_mode=(
                intake.arrival_mode
                if intake.arrival_mode in {"walk-in", "brought by family", "ambulance-referred"}
                else "walk-in"
            ),
            bp_systolic=intake.bp_systolic,
            bp_diastolic=intake.bp_diastolic,
            pulse_bpm=intake.pulse_bpm,
            temp_c=intake.temp_c,
            spo2_pct=intake.spo2_pct,
            chief_complaint=intake.chief_complaint or "",
            known_conditions=intake.known_conditions or "",
            current_medications=intake.current_medications or "",
        )
        patient = register_patient(db, payload, source="dataset_sample", arrival_ts=arrival)

        started = time.perf_counter()
        result = engine.predict_patient(patient.to_record())
        elapsed_ms = (time.perf_counter() - started) * 1000.0

        assessment = Assessment(
            patient_id=patient.id,
            visit_id=patient.visit_id,
            created_at=arrival,
            ml_level=result.get("ml_level"),
            ml_department=result.get("ml_department"),
            final_level=result.get("final_level"),
            triage_level=str(result["triage_level"]),
            level_name=result["level_name"],
            department=result["department"] or "",
            red_flags=result.get("red_flags", []),
            red_flag_details=result.get("red_flag_details", []),
            confidence=float(result.get("confidence", 0.0)),
            explanation=result.get("explanation", ""),
            probabilities=result.get("level_probabilities", {}),
            emergency_probability=float(result.get("emergency_probability", 0.0)),
            abstain=bool(result.get("abstain")),
            abstain_reason=result.get("abstain_reason", ""),
            override_applied=bool(result.get("override_applied")),
            override_level=result.get("override", {}).get("override_level"),
            override_status=result.get("rule_override_status", ""),
            rule_triggers=result.get("override", {}).get("triggers", []),
            vital_warnings=result.get("vital_warnings", []),
            vitals=result.get("vitals", {}),
            vitals_summary=result.get("vitals_summary", ""),
            level_reasons=result.get("level_reasons", []),
            assessment_ms=elapsed_ms,
            model_version=result.get("model_version", ""),
            status="pending_confirmation",
        )
        db.add(assessment)
        db.flush()
        db.add(
            AuditLog(
                visit_id=patient.visit_id,
                assessment_id=assessment.id,
                action="assessment_created",
                actor="dataset_sample",
                details={
                    "scenario_tag": tag,
                    "triage_level": assessment.triage_level,
                    "department": assessment.department,
                    "ml_level": assessment.ml_level,
                    "override_applied": assessment.override_applied,
                    "abstain": assessment.abstain,
                    "ground_truth_level": label.triage_level,
                    "ground_truth_department": label.department,
                    "ground_truth_assessable": label.assessable,
                },
            )
        )
        db.commit()
        created.append(
            {
                "scenario": tag,
                "visit_id": patient.visit_id,
                "predicted_level": assessment.triage_level,
                "predicted_dept": assessment.department,
                "ground_truth_level": label.triage_level if label.assessable else "ABSTAIN",
                "ground_truth_dept": label.department,
                "warnings": len(assessment.vital_warnings),
                "red_flags": assessment.red_flags,
            }
        )

    return {
        "created_count": len(created),
        "skipped_count": len(skipped),
        "missing": missing,
        "created": created,
    }


def main() -> int:
    init_db()
    with SessionLocal() as db:
        summary = load_dataset_scenarios_into_dashboard(db)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

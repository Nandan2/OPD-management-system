from __future__ import annotations

import time

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import SARVAM_API_KEY, SARVAM_CHAT_MODEL, SARVAM_STT_MODEL
from ..database import get_db
from ..intake_extractor import extract_intake
from ..models import now_local
from ..sarvam_client import transcribe_audio_sarvam
from ..schemas import (
    DepartmentRequest, ExtractIntakeRequest, PatientCreate, PredictRequest, ReassessRequest, RedFlagRequest,
    VitalUpdateRequest,
)
from ..services import (
    _latest, age_display, analyze_patient, assessment_to_dict, get_audit, get_engine, get_monitoring, get_patient,
    patient_detail, patient_to_dict, queue_item, reassess_patient, record_vital_reading, register_and_predict,
    register_patient, get_performance,
)
from triage_ml.rules import (
    DEPARTMENTS, RED_FLAG_CODES, RED_FLAG_LABELS, TRIAGE_LEVEL_NAMES, TRIAGE_LEVEL_TARGETS,
    assessability, clean_vitals, get_age_years, rule_red_flags, vital_rule_override,
)

router = APIRouter(prefix="/api", tags=["patients & triage"])


@router.get("/meta")
def meta() -> dict:
    """Static reference data for the UI. No protected patient information."""
    return {
        "product": "TRIAGE AI", "tagline": "Smarter Triage. Faster Response. Safer Care.",
        "departments": DEPARTMENTS,
        "red_flag_codes": [{"code": c, "label": RED_FLAG_LABELS[c]} for c in RED_FLAG_CODES],
        "triage_levels": [{"level": lvl, "name": TRIAGE_LEVEL_NAMES[lvl], "target": TRIAGE_LEVEL_TARGETS[lvl]} for lvl in range(1, 6)],
        "arrival_modes": ["walk-in", "brought by family", "ambulance-referred"],
        "notice": "Synthetic hackathon prototype. Clinician-assisting only. Not for clinical use.",
    }


@router.post("/patients", status_code=status.HTTP_201_CREATED)
def create_patient(payload: PatientCreate, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    patient = register_patient(db, payload, source="registration")
    return {
        "patient": patient_to_dict(patient),
        "queue_item": queue_item(patient, None, now_local()),
        "message": "Patient registered. Run AI triage to get a recommendation.",
    }


@router.get("/patients/{visit_id}")
def read_patient(visit_id: str, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return patient_detail(db, visit_id)


@router.post("/patients/{visit_id}/analyze")
def run_analysis(visit_id: str, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    assessment = analyze_patient(db, visit_id, actor=user["email"])
    patient = get_patient(db, visit_id)
    return {
        "patient": patient_to_dict(patient),
        "assessment": assessment_to_dict(assessment),
        "queue_item": queue_item(patient, _latest(patient), now_local()),
    }


@router.post("/triage/predict")
def triage_predict(payload: PredictRequest, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    """One-call API: register (or reuse visit_id), run AI triage and store the assessment."""
    patient, assessment = register_and_predict(db, payload, actor=user["email"])
    return {
        "patient": patient_to_dict(patient),
        "result": assessment_to_dict(assessment),
        "queue_item": queue_item(patient, _latest(patient), now_local()),
    }


def _processing_bundle(record: dict) -> dict:
    engine = get_engine()
    started = time.perf_counter()
    result = engine.predict_patient(record)
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    vitals = clean_vitals(record)
    return {
        "result": result,
        "processing": {
            "elapsed_ms": elapsed_ms,
            "normalized_complaint": result.get("normalized_complaint", ""),
            "cleaned_vitals": {k: vitals[k] for k in ["sbp", "dbp", "hr", "temp", "spo2", "usable_vitals"]},
            "vital_warnings": vitals["warnings"],
            "assessability": assessability(record, vitals),
            "rule_flags": rule_red_flags(record, vitals),
            "rule_triggers": vital_rule_override(record, vitals)["triggers"],
        },
    }


@router.post("/triage/preview")
def triage_preview(payload: PredictRequest, user: dict = Depends(get_current_user)) -> dict:
    """Run AI triage without saving a patient or assessment."""
    return {**_processing_bundle(payload.model_dump()), "notice": "Preview only. Nothing was saved."}


@router.post("/triage/red-flags")
def detect_red_flags(payload: RedFlagRequest, user: dict = Depends(get_current_user)) -> dict:
    """Dedicated red-flag endpoint: high-precision safety rules plus ML red-flag models."""
    rec = payload.model_dump()
    bundle = _processing_bundle(rec)
    r = bundle["result"]
    return {
        "visit_id": rec.get("visit_id") or "PREVIEW",
        "red_flags": r["red_flags"],
        "red_flag_details": r["red_flag_details"],
        "rule_flags": r["rule_flags"],
        "ml_flags": r["ml_flags"],
        "flags_ml_ranked": r["flags_ml"][:8],
        "flag_override": r["red_flag_override"],
        "vital_warnings": r["vital_warnings"],
        "notice": "Decision support only. Confirm every red flag with the patient.",
    }


@router.post("/triage/department")
def recommend_department(payload: DepartmentRequest, user: dict = Depends(get_current_user)) -> dict:
    rec = payload.model_dump()
    age_years = get_age_years(rec)
    bundle = _processing_bundle(rec)
    r = bundle["result"]
    emergency = r["final_level"] is not None and r["final_level"] <= 2
    return {
        "visit_id": rec.get("visit_id") or "PREVIEW",
        "recommended_department": r["department"] or None,
        "ml_department": r["ml_department"],
        "triage_level": r["triage_level"],
        "basis": (
            "Every level 1-2 patient goes to Emergency/Casualty." if emergency else
            "Cannot recommend a department for an ABSTAIN case; the nurse decides." if r["abstain"] else
            "Department model prediction for this complaint" + (" (child under 12 medical routing applied)." if age_years < 12 else ".")
        ),
        "alternatives": [],
        "notice": "Synthetic model output. Not a diagnosis.",
    }


@router.get("/patients/{visit_id}/monitoring")
def read_monitoring(visit_id: str, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return get_monitoring(db, visit_id)


@router.post("/patients/{visit_id}/vitals")
def add_vital_reading(
    visit_id: str,
    payload: VitalUpdateRequest,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> dict:
    return record_vital_reading(db, visit_id, payload, user)


@router.post("/patients/{visit_id}/reassess")
def run_reassessment(
    visit_id: str,
    payload: ReassessRequest,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> dict:
    return reassess_patient(db, visit_id, payload, user)


@router.get("/patients/{visit_id}/audit")
def read_audit(visit_id: str, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return {"visit_id": visit_id.upper(), "events": get_audit(db, visit_id)}


@router.post("/extract-intake")
def extract_voice_intake(
    payload: ExtractIntakeRequest,
    x_sarvam_api_key: str | None = Header(default=None),
    user: dict = Depends(get_current_user),
) -> dict:
    """Parse multilingual voice/text transcript into structured OPD intake fields and safety checks."""
    return extract_intake(payload.transcript, payload.language, sarvam_api_key=x_sarvam_api_key)


@router.get("/voice/status")
def voice_status(user: dict = Depends(get_current_user)) -> dict:
    """Report whether server-side Sarvam AI credentials are configured."""
    return {
        "sarvam_configured": bool(SARVAM_API_KEY),
        "stt_model": SARVAM_STT_MODEL,
        "chat_model": SARVAM_CHAT_MODEL,
    }


@router.post("/voice/transcribe")
async def voice_transcribe(
    audio: UploadFile = File(...),
    language: str = Form("auto"),
    x_sarvam_api_key: str | None = Header(default=None),
    user: dict = Depends(get_current_user),
) -> dict:
    """Transcribe recorded OPD voice audio via Sarvam AI Speech-to-Text."""
    raw = await audio.read()
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Audio clip exceeds 15 MB limit.")
    return transcribe_audio_sarvam(
        audio_bytes=raw,
        filename=audio.filename or "voice_intake.webm",
        content_type=audio.content_type or "audio/webm",
        language=language,
        api_key=x_sarvam_api_key,
    )

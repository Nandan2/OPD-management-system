"""Business logic: registration, AI triage, nurse workflow, queue and analytics."""
from __future__ import annotations

import json
import secrets
import string
import threading
import time
from collections import Counter, defaultdict
from datetime import datetime, time as dtime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from triage_ml.pipeline import TriageEngine
from triage_ml.rules import (
    DEPARTMENTS, RED_FLAG_LABELS, TRIAGE_LEVEL_NAMES, TRIAGE_LEVEL_TARGETS, vital_rule_override,
    clean_vitals, assessability, rule_red_flags,
)

from .config import ARTIFACT_DIR, DATA_DIR, SUBMISSION_PATH
from .models import Assessment, AuditLog, Patient, VitalReading, now_local
from .monitoring import compare_vital_readings
from .schemas import (
    ConfirmRequest, EscalateRequest, OverrideRequest, PatientCreate, ReassessRequest, VitalUpdateRequest,
)
from .seed_data import DEMO_SCENARIOS, SEED_CASES

_engine_lock = threading.Lock()
_engine: TriageEngine | None = None

LEVEL_COLORS = {
    "1": "#dc2626", "2": "#ea580c", "3": "#eab308", "4": "#16a34a", "5": "#0d9488",
    "ABSTAIN": "#7c3aed", "Pending": "#94a3b8",
}
STATUS_LABELS = {
    "pending_assessment": "Pending assessment",
    "pending_confirmation": "Awaiting nurse confirmation",
    "confirmed": "Confirmed",
    "overridden": "Overridden by nurse",
    "escalated": "Escalated to Emergency",
}


def get_engine() -> TriageEngine:
    global _engine
    if _engine is None:
        with _engine_lock:
            if _engine is None:
                _engine = TriageEngine(ARTIFACT_DIR)
    return _engine


# ---------------------------------------------------------------------------
# Serialisation helpers
# ---------------------------------------------------------------------------
def age_display(age_years: int, age_months: int | None) -> str:
    if age_months is not None and age_years < 2:
        if age_months < 1:
            return "Newborn"
        return f"{age_months} mo"
    return f"{age_years} yr"


def patient_to_dict(p: Patient) -> dict[str, Any]:
    return {
        "visit_id": p.visit_id, "patient_id": p.patient_id,
        "arrival_ts": p.arrival_ts.isoformat(),
        "age_years": p.age_years, "age_months": p.age_months,
        "age_display": age_display(p.age_years, p.age_months),
        "sex": p.sex, "pregnant": p.pregnant, "arrival_mode": p.arrival_mode,
        "bp_systolic": p.bp_systolic, "bp_diastolic": p.bp_diastolic, "pulse_bpm": p.pulse_bpm,
        "temp_c": p.temp_c, "spo2_pct": p.spo2_pct,
        "chief_complaint": p.chief_complaint, "known_conditions": p.known_conditions,
        "current_medications": p.current_medications, "source": p.source,
        "created_at": p.created_at.isoformat(),
    }


def assessment_to_dict(a: Assessment | None) -> dict[str, Any] | None:
    if a is None:
        return None
    effective = a.nurse_level if a.nurse_level is not None else a.final_level
    return {
        "id": a.id, "visit_id": a.visit_id, "created_at": a.created_at.isoformat(),
        "ml_level": a.ml_level, "ml_department": a.ml_department,
        "final_level": a.final_level, "triage_level": a.triage_level,
        "level_name": a.level_name, "department": a.department,
        "red_flags": a.red_flags or [], "red_flag_details": a.red_flag_details or [],
        "confidence": a.confidence, "explanation": a.explanation,
        "probabilities": a.probabilities or {}, "emergency_probability": a.emergency_probability,
        "abstain": a.abstain, "abstain_reason": a.abstain_reason,
        "override_applied": a.override_applied, "override_level": a.override_level,
        "override_status": a.override_status, "rule_triggers": a.rule_triggers or [],
        "vital_warnings": a.vital_warnings or [], "vitals": a.vitals or {},
        "vitals_summary": a.vitals_summary, "level_reasons": a.level_reasons or [],
        "assessment_ms": round(a.assessment_ms, 2), "model_version": a.model_version,
        "status": a.status, "status_label": STATUS_LABELS.get(a.status, a.status),
        "nurse_level": a.nurse_level, "nurse_department": a.nurse_department,
        "effective_level": effective, "effective_department": a.nurse_department or a.department,
        "override_reason": a.override_reason, "review_note": a.review_note,
        "reviewed_by": a.reviewed_by, "reviewed_at": a.reviewed_at.isoformat() if a.reviewed_at else None,
    }


def _latest(patient: Patient) -> Assessment | None:
    return patient.assessments[-1] if patient.assessments else None


def _latest_reading(patient: Patient) -> VitalReading | None:
    return patient.vital_readings[-1] if patient.vital_readings else None


def _unreassessed_deterioration(patient: Patient) -> VitalReading | None:
    for r in reversed(patient.vital_readings):
        if r.deterioration_detected and r.reassessed_assessment_id is None:
            return r
    return None


def vital_reading_to_dict(r: VitalReading, last_assessment_at: str | None = None) -> dict[str, Any]:
    return {
        "id": r.id,
        "visit_id": r.visit_id,
        "recorded_at": r.recorded_at.isoformat(),
        "recorded_by": r.recorded_by,
        "raw_vitals": {
            "bp_systolic": r.bp_systolic,
            "bp_diastolic": r.bp_diastolic,
            "pulse_bpm": r.pulse_bpm,
            "temp_c": r.temp_c,
            "spo2_pct": r.spo2_pct,
        },
        "current_vitals": r.cleaned_vitals or {},
        "previous_vitals": r.previous_vitals or {},
        "deltas": r.deltas or {},
        "vital_warnings": r.vital_warnings or [],
        "notes": r.notes or "",
        "deterioration_detected": bool(r.deterioration_detected),
        "severity": r.severity or "none",
        "escalation_reasons": r.escalation_reasons or [],
        "recommended_level": r.recommended_level,
        "reassessment_recommended": bool(r.reassessment_recommended),
        "reassessed_assessment_id": r.reassessed_assessment_id,
        "last_assessment_at": last_assessment_at,
    }


def _category(a: Assessment | None) -> str:
    if a is None:
        return "Pending"
    if a.nurse_level is not None:
        return str(a.nurse_level)
    if a.abstain or a.final_level is None:
        return "ABSTAIN"
    return str(a.final_level)


def _priority_rank(a: Assessment | None) -> float:
    if a is None:
        return 2.5  # not yet assessed: ahead of level 3-5, behind confirmed emergencies
    if a.status == "escalated":
        return 0.4
    if a.nurse_level is not None:
        return float(a.nurse_level)
    if a.abstain or a.final_level is None:
        return 0.0  # ABSTAIN needs immediate nurse review
    return float(a.final_level)


def _fmt_wait(minutes: float) -> str:
    mins = max(0, int(round(minutes)))
    if mins < 1:
        return "<1 min"
    if mins < 60:
        return f"{mins} min"
    return f"{mins // 60}h {mins % 60:02d}m"


def queue_item(p: Patient, a: Assessment | None, now: datetime) -> dict[str, Any]:
    end = now
    alert = _unreassessed_deterioration(p)
    if a is not None and a.status in {"confirmed", "overridden"} and a.reviewed_at is not None and alert is None:
        end = a.reviewed_at
    wait = max(0.0, (end - p.arrival_ts).total_seconds() / 60.0)
    cat = _category(a)
    rank = _priority_rank(a)
    if alert is not None:
        rank = min(rank, 0.2 if alert.severity == "critical" else 0.6)
    effective_level = (a.nurse_level if a is not None and a.nurse_level is not None else (a.final_level if a else None))
    if a is None:
        label, dept, status = "Not yet assessed", "", "pending_assessment"
    else:
        label = TRIAGE_LEVEL_NAMES.get(effective_level, "Cannot assess") if effective_level else (
            "Awaiting nurse" if a.status == "escalated" else "Cannot assess"
        )
        if a.status == "escalated" and effective_level:
            label = f"{TRIAGE_LEVEL_NAMES.get(effective_level, '')} · escalated"
        dept = a.nurse_department or a.department
        status = a.status
    return {
        "visit_id": p.visit_id, "patient_id": p.patient_id, "arrival_ts": p.arrival_ts.isoformat(),
        "age_years": p.age_years, "age_months": p.age_months, "age_display": age_display(p.age_years, p.age_months),
        "sex": p.sex, "pregnant": p.pregnant, "arrival_mode": p.arrival_mode,
        "chief_complaint": p.chief_complaint, "known_conditions": p.known_conditions,
        "vitals": {"bp_systolic": p.bp_systolic, "bp_diastolic": p.bp_diastolic, "pulse_bpm": p.pulse_bpm,
                   "temp_c": p.temp_c, "spo2_pct": p.spo2_pct},
        "assessment_id": a.id if a else None, "assessed": a is not None,
        "ml_level": a.ml_level if a else None, "final_level": a.final_level if a else None,
        "nurse_level": a.nurse_level if a else None, "effective_level": effective_level,
        "category": cat, "triage_level": cat, "triage_label": label,
        "department": dept, "effective_department": dept,
        "red_flags": (a.red_flags or []) if a else [],
        "red_flag_labels": [RED_FLAG_LABELS.get(c, c) for c in ((a.red_flags or []) if a else [])],
        "confidence": a.confidence if a else None,
        "abstain": bool(a.abstain) if a else False,
        "status": status, "status_label": STATUS_LABELS.get(status, status),
        "override_applied": bool(a.override_applied) if a else False,
        "override_status": a.override_status if a else "",
        "override_reason": a.override_reason if a else None,
        "emergency_probability": a.emergency_probability if a else None,
        "source": p.source,
        "waiting_minutes": round(wait, 2), "waiting_display": _fmt_wait(wait),
        "priority_rank": rank,
        "is_active": status in {"pending_assessment", "pending_confirmation", "escalated"} or alert is not None,
        "requires_immediate_nurse": (
            (a is not None and ((a.abstain and a.nurse_level is None) or a.status == "escalated"))
            or alert is not None
        ),
        "assessed_at": a.created_at.isoformat() if a else None,
        "last_assessment_at": a.created_at.isoformat() if a else None,
        "reviewed_at": a.reviewed_at.isoformat() if a and a.reviewed_at else None,
        "deterioration_alert": alert is not None,
        "deterioration_severity": alert.severity if alert else "none",
        "deterioration_reasons": (alert.escalation_reasons or []) if alert else [],
        "reassessment_recommended": alert is not None,
        "monitoring_readings_count": len(p.vital_readings),
    }


# ---------------------------------------------------------------------------
# Patient registration and AI triage
# ---------------------------------------------------------------------------
def _new_visit_id(db: Session) -> str:
    alphabet = string.ascii_uppercase + string.digits
    for _ in range(20):
        vid = "OPD-" + "".join(secrets.choice(alphabet) for _ in range(8))
        if db.scalar(select(Patient).where(Patient.visit_id == vid)) is None:
            return vid
    raise HTTPException(status_code=500, detail="Could not generate a unique visit ID.")


def register_patient(db: Session, payload: PatientCreate, source: str = "registration", arrival_ts: datetime | None = None) -> Patient:
    visit_id = payload.visit_id or _new_visit_id(db)
    existing = db.scalar(select(Patient).where(Patient.visit_id == visit_id))
    if existing is not None:
        raise HTTPException(status_code=409, detail=f"Patient ID {visit_id} already exists. Use a new ID or open the existing patient.")
    patient = Patient(
        visit_id=visit_id, patient_id=visit_id, arrival_ts=arrival_ts or now_local(),
        age_years=payload.age_years, age_months=payload.age_months, sex=payload.sex, pregnant=payload.pregnant,
        arrival_mode=payload.arrival_mode, bp_systolic=payload.bp_systolic, bp_diastolic=payload.bp_diastolic,
        pulse_bpm=payload.pulse_bpm, temp_c=payload.temp_c, spo2_pct=payload.spo2_pct,
        chief_complaint=payload.chief_complaint, known_conditions=payload.known_conditions,
        current_medications=payload.current_medications, source=source,
    )
    db.add(patient)
    db.flush()
    db.add(AuditLog(visit_id=visit_id, action="patient_registered", actor=source, details={"source": source}))
    db.commit()
    db.refresh(patient)
    return patient


def get_patient(db: Session, visit_id: str) -> Patient:
    patient = db.scalar(
        select(Patient)
        .options(selectinload(Patient.assessments), selectinload(Patient.vital_readings))
        .where(Patient.visit_id == visit_id.strip().upper())
    )
    if patient is None:
        raise HTTPException(status_code=404, detail=f"Patient {visit_id} was not found.")
    return patient


def analyze_patient(db: Session, visit_id: str, actor: str = "system", source: str | None = None) -> Assessment:
    patient = get_patient(db, visit_id)
    engine = get_engine()
    started = time.perf_counter()
    result = engine.predict_patient(patient.to_record())
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    a = Assessment(
        patient_id=patient.id, visit_id=patient.visit_id,
        ml_level=result.get("ml_level"), ml_department=result.get("ml_department"),
        final_level=result.get("final_level"), triage_level=str(result["triage_level"]),
        level_name=result["level_name"], department=result["department"] or "",
        red_flags=result.get("red_flags", []), red_flag_details=result.get("red_flag_details", []),
        confidence=float(result.get("confidence", 0.0)), explanation=result.get("explanation", ""),
        probabilities=result.get("level_probabilities", {}),
        emergency_probability=float(result.get("emergency_probability", 0.0)),
        abstain=bool(result.get("abstain")), abstain_reason=result.get("abstain_reason", ""),
        override_applied=bool(result.get("override_applied")), override_level=result.get("override", {}).get("override_level"),
        override_status=result.get("rule_override_status", ""),
        rule_triggers=result.get("override", {}).get("triggers", []),
        vital_warnings=result.get("vital_warnings", []), vitals=result.get("vitals", {}),
        vitals_summary=result.get("vitals_summary", ""), level_reasons=result.get("level_reasons", []),
        assessment_ms=elapsed_ms, model_version=result.get("model_version", ""), status="pending_confirmation",
    )
    db.add(a)
    db.flush()
    if source:
        patient.source = source
    db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="assessment_created", actor=actor, details={
        "triage_level": a.triage_level, "department": a.department, "ml_level": a.ml_level,
        "override_applied": a.override_applied, "abstain": a.abstain, "assessment_ms": round(elapsed_ms, 2),
    }))
    db.commit()
    db.refresh(a)
    return a


def register_and_predict(db: Session, payload: PatientCreate, actor: str = "integration") -> tuple[Patient, Assessment]:
    """One-call API: reuse an existing patient or register a new one, then assess."""
    existing = None
    if payload.visit_id:
        existing = db.scalar(select(Patient).where(Patient.visit_id == payload.visit_id))
    if existing is not None:
        patient = get_patient(db, existing.visit_id)
        source = None
    else:
        patient = register_patient(db, payload, source="api")
        source = None
    assessment = analyze_patient(db, patient.visit_id, actor=actor, source=source)
    patient = get_patient(db, patient.visit_id)
    return patient, assessment


# ---------------------------------------------------------------------------
# Nurse workflow
# ---------------------------------------------------------------------------
def _get_assessment(db: Session, assessment_id: int) -> tuple[Assessment, Patient]:
    a = db.get(Assessment, assessment_id)
    if a is None:
        raise HTTPException(status_code=404, detail=f"Assessment {assessment_id} was not found.")
    patient = db.scalar(select(Patient).options(selectinload(Patient.assessments)).where(Patient.id == a.patient_id))
    if patient is None:
        raise HTTPException(status_code=404, detail="Patient for this assessment was not found.")
    return a, patient


def _review_meta(a: Assessment, user: dict[str, Any]) -> None:
    a.reviewed_by = f"{user['name']} ({user['role']})"
    a.reviewed_at = now_local()


def _validate_department(dept: str) -> str:
    for d in DEPARTMENTS:
        if d.lower() == dept.strip().lower():
            return d
    raise HTTPException(status_code=422, detail=f"Unknown department. Choose one of: {', '.join(DEPARTMENTS)}")


def _queue_response(db: Session, visit_id: str) -> dict[str, Any]:
    patient = get_patient(db, visit_id)
    return queue_item(patient, _latest(patient), now_local())


def confirm_assessment(db: Session, assessment_id: int, req: ConfirmRequest, user: dict[str, Any]) -> dict[str, Any]:
    a, patient = _get_assessment(db, assessment_id)
    if a.status in {"confirmed", "overridden"}:
        raise HTTPException(status_code=409, detail=f"This assessment is already {a.status}. Re-open is not allowed in the prototype.")
    assigned = req.nurse_level if req.nurse_level is not None else (a.nurse_level if a.nurse_level is not None else a.final_level)
    if assigned is None:
        raise HTTPException(status_code=400, detail="ABSTAIN cannot be confirmed. Assign a triage level via Override, or escalate to the nurse.")
    dept = _validate_department(req.nurse_department) if req.nurse_department else (a.nurse_department or a.department or "General Medicine")
    if assigned <= 2:
        dept = "Emergency/Casualty"
    if a.final_level is not None and req.nurse_level is not None and req.nurse_level != a.final_level:
        # Assigning a different level is an override and needs a reason.
        raise HTTPException(status_code=422, detail="A different triage level is an override. Use Override Recommendation and give a reason.")
    a.nurse_level = assigned
    a.nurse_department = dept
    a.status = "confirmed"
    a.review_note = (req.note or "").strip() or None
    a.reviewed_by = None
    _review_meta(a, user)
    db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="triage_confirmed", actor=user["email"], details={
        "level": assigned, "department": dept, "note": a.review_note,
    }))
    db.commit()
    return {"assessment": assessment_to_dict(a), "queue_item": _queue_response(db, patient.visit_id)}


def override_assessment(db: Session, assessment_id: int, req: OverrideRequest, user: dict[str, Any]) -> dict[str, Any]:
    a, patient = _get_assessment(db, assessment_id)
    if a.status in {"confirmed", "overridden"}:
        raise HTTPException(status_code=409, detail=f"This assessment is already {a.status}. A second review is not allowed in the prototype.")
    dept = _validate_department(req.department)
    if req.triage_level <= 2:
        dept = "Emergency/Casualty"
    reason = req.reason.strip()
    if len(reason) < 3:
        raise HTTPException(status_code=422, detail="A clinical reason is required for every override.")
    a.nurse_level = req.triage_level
    a.nurse_department = dept
    a.status = "overridden"
    a.override_reason = reason
    a.reviewed_by = None
    _review_meta(a, user)
    db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="triage_overridden", actor=user["email"], details={
        "from_level": a.triage_level, "to_level": req.triage_level, "from_department": a.department,
        "to_department": dept, "reason": reason,
    }))
    db.commit()
    return {"assessment": assessment_to_dict(a), "queue_item": _queue_response(db, patient.visit_id)}


def escalate_assessment(db: Session, assessment_id: int, req: EscalateRequest, user: dict[str, Any]) -> dict[str, Any]:
    a, patient = _get_assessment(db, assessment_id)
    current_effective = a.nurse_level if a.nurse_level is not None else a.final_level
    if a.status == "escalated" and current_effective is not None and current_effective <= 2:
        raise HTTPException(status_code=409, detail="This assessment is already escalated to Emergency.")
    reason = (req.reason or "").strip() or "Escalated to Emergency/Casualty for immediate review."
    target_level = 1 if current_effective == 1 else 2
    a.nurse_level = target_level
    a.nurse_department = "Emergency/Casualty"
    a.status = "escalated"
    a.override_reason = reason
    a.reviewed_by = None
    _review_meta(a, user)
    db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="escalated_to_emergency", actor=user["email"], details={
        "reason": reason, "target": req.target or "emergency", "to_level": target_level, "to_department": "Emergency/Casualty",
    }))
    db.commit()
    return {"assessment": assessment_to_dict(a), "queue_item": _queue_response(db, patient.visit_id)}


# ---------------------------------------------------------------------------
# Queue
# ---------------------------------------------------------------------------
def _load_patients(db: Session, date_filter: str = "today", now: datetime | None = None) -> list[Patient]:
    stmt = (
        select(Patient)
        .options(selectinload(Patient.assessments), selectinload(Patient.vital_readings))
        .order_by(Patient.arrival_ts.asc(), Patient.id.asc())
    )
    if date_filter == "today":
        now = now or now_local()
        start = datetime.combine(now.date(), dtime.min)
        end = start + timedelta(days=1)
        stmt = stmt.where(Patient.arrival_ts >= start, Patient.arrival_ts < end)
    return list(db.scalars(stmt).all())


def _apply_filters(items: list[dict[str, Any]], level: str | None, department: str | None, status: str | None, search: str | None) -> list[dict[str, Any]]:
    out = items
    if level and level.lower() != "all":
        want = "ABSTAIN" if level.upper() == "ABSTAIN" else level
        out = [i for i in out if i["category"] == want]
    if department and department.lower() != "all":
        out = [i for i in out if (i["effective_department"] or "").lower() == department.lower()]
    if status and status.lower() != "all":
        out = [i for i in out if i["status"] == status]
    if search and search.strip():
        q = search.strip().lower()
        out = [i for i in out if q in i["visit_id"].lower() or q in (i["chief_complaint"] or "").lower() or q in (i["effective_department"] or "").lower()]
    return out


def get_queue(
    db: Session, date_filter: str = "today", level: str | None = None, department: str | None = None,
    status: str | None = None, search: str | None = None, now: datetime | None = None,
) -> dict[str, Any]:
    now = now or now_local()
    patients = _load_patients(db, date_filter, now)
    all_items = [queue_item(p, _latest(p), now) for p in patients]
    all_sorted = sorted(all_items, key=lambda i: (i["priority_rank"], i["arrival_ts"], i["visit_id"]))
    filtered = _apply_filters(all_sorted, level, department, status, search)
    return {
        "items": filtered, "total": len(all_items), "shown": len(filtered),
        "counts": dict(Counter(i["category"] for i in all_items)),
        "status_counts": dict(Counter(i["status"] for i in all_items)),
        "generated_at": now.isoformat(),
        "sorting_rule": "ABSTAIN and escalated cases first, then level 1 to 5, then arrival time (oldest first). Pending assessment sits between level 2 and level 3.",
        "date_filter": date_filter,
    }


# ---------------------------------------------------------------------------
# Analytics
# ---------------------------------------------------------------------------
def get_overview(db: Session) -> dict[str, Any]:
    now = now_local()
    patients = _load_patients(db, "today", now)
    all_items = [queue_item(p, _latest(p), now) for p in patients]
    active_items = [i for i in all_items if i["is_active"]]
    sorted_active = sorted(active_items, key=lambda i: (i["priority_rank"], i["arrival_ts"], i["visit_id"]))
    sorted_all = sorted(all_items, key=lambda i: (i["priority_rank"], i["arrival_ts"], i["visit_id"]))

    latest_assessments = [a for p in patients if (a := _latest(p)) is not None]
    cat_counts = Counter(i["category"] for i in all_items)
    distribution = [
        {"key": key, "name": name, "count": int(cat_counts.get(key, 0)), "color": LEVEL_COLORS[key]}
        for key, name in [
            ("1", "Resuscitation"), ("2", "Emergency"), ("3", "Urgent"), ("4", "Less Urgent"),
            ("5", "Non-Urgent"), ("ABSTAIN", "Cannot assess"), ("Pending", "Not yet assessed"),
        ]
    ]

    avg_ms = round(sum(a.assessment_ms for a in latest_assessments) / len(latest_assessments), 1) if latest_assessments else 0.0

    # Emergency notifications: active high-acuity cases, nurse escalations, and waiting-queue deteriorations.
    notifications = []
    for i in sorted_active:
        if i.get("deterioration_alert"):
            severity = "critical" if i.get("deterioration_severity") == "critical" else "emergency"
            title = "Vital deterioration — reassess now"
        elif i["category"] == "1" or i["status"] == "escalated":
            severity, title = "critical", "Immediate nurse review"
        elif i["category"] == "2":
            severity, title = "emergency", "Emergency patient waiting"
        elif i["category"] == "ABSTAIN":
            severity, title = "critical", "Cannot assess — send to nurse now"
        else:
            continue
        if i.get("deterioration_alert") and i.get("deterioration_reasons"):
            message = "; ".join(i["deterioration_reasons"][:2])
        elif i["status"] == "escalated" and i["override_reason"]:
            message = i["override_reason"]
        elif i["category"] == "ABSTAIN":
            message = i["chief_complaint"] or "No usable complaint or vital signs recorded."
        elif i["red_flag_labels"]:
            message = ", ".join(i["red_flag_labels"][:2]) + (f" · {i['age_display']} {i['sex']}" if i["age_display"] else "")
        else:
            message = (i["chief_complaint"] or "High-acuity presentation")[:110]
        notifications.append({
            "visit_id": i["visit_id"], "severity": severity, "title": title, "message": message,
            "triage_label": i["triage_label"], "category": i["category"], "waiting_display": i["waiting_display"],
            "arrival_ts": i["arrival_ts"], "status": i["status"], "assessment_id": i["assessment_id"],
        })
    notifications = notifications[:6]

    recent = sorted(
        [i for i in all_items if i["assessed"]], key=lambda i: i["assessed_at"] or "", reverse=True,
    )[:8]
    recent_out = [{
        "visit_id": i["visit_id"], "age_display": i["age_display"], "sex": i["sex"],
        "chief_complaint": i["chief_complaint"], "category": i["category"], "triage_label": i["triage_label"],
        "department": i["effective_department"] or "Unassigned", "status": i["status"], "status_label": i["status_label"],
        "confidence": i["confidence"], "assessed_at": i["assessed_at"], "red_flags": i["red_flags"],
        "assessment_id": i["assessment_id"], "source": i["source"],
    } for i in recent]

    # Department-wise statistics.
    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for i in all_items:
        buckets[i["effective_department"] or "Unassigned"].append(i)
    dept_stats = []
    for dept, rows in buckets.items():
        dept_stats.append({
            "department": dept, "count": len(rows),
            "emergencies": sum(1 for r in rows if r["category"] in {"1", "2"}),
            "active": sum(1 for r in rows if r["is_active"]),
            "avg_wait_minutes": round(sum(r["waiting_minutes"] for r in rows) / len(rows), 1),
            "max_wait_minutes": round(max(r["waiting_minutes"] for r in rows), 1),
        })
    dept_stats.sort(key=lambda d: (-d["count"], d["department"]))

    return {
        "as_of": now.isoformat(),
        "total_patients_today": len(all_items),
        "critical_cases": int(cat_counts.get("1", 0)),
        "emergency_cases": int(cat_counts.get("2", 0)),
        "urgent_cases": int(cat_counts.get("3", 0)),
        "pending_assessments": sum(1 for i in all_items if not i["assessed"]),
        "pending_confirmations": sum(1 for i in all_items if i["status"] == "pending_confirmation"),
        "abstain_cases": int(cat_counts.get("ABSTAIN", 0)),
        "escalated_cases": sum(1 for i in all_items if i["status"] == "escalated"),
        "confirmed_cases": sum(1 for i in all_items if i["status"] == "confirmed"),
        "overridden_cases": sum(1 for i in all_items if i["status"] == "overridden"),
        "active_queue": len(active_items),
        "average_assessment_ms": avg_ms,
        "assessments_today": len(latest_assessments),
        "triage_distribution": distribution,
        "department_stats": dept_stats,
        "emergency_notifications": notifications,
        "recent_assessments": recent_out,
        "live_queue": sorted_all[:8],
        "model_version": get_engine().meta.get("model_version", "unknown"),
        "notice": "Synthetic demo data only. Clinician review is required for every recommendation.",
    }


def get_performance(db: Session) -> dict[str, Any]:
    validation_path = ARTIFACT_DIR / "validation_metrics.json"
    meta_path = ARTIFACT_DIR / "meta.json"
    if not validation_path.exists() or not meta_path.exists():
        raise HTTPException(status_code=503, detail="Model evaluation metrics are not available. Run the training pipeline first.")
    metrics = json.loads(validation_path.read_text(encoding="utf-8"))
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    off = metrics["official_evaluate"]

    all_assessments = list(db.scalars(select(Assessment)).all())
    reviewed = [a for a in all_assessments if a.status in {"confirmed", "overridden", "escalated"}]
    overridden = [a for a in reviewed if a.status == "overridden"]
    confirmed = [a for a in reviewed if a.status == "confirmed"]
    escalated = [a for a in reviewed if a.status == "escalated"]
    nurse_override_rate = round(len(overridden) / len(reviewed), 4) if reviewed else 0.0

    flag_rows = [{"code": code, **vals} for code, vals in metrics.get("flag_metrics", {}).items()]
    flag_rows.sort(key=lambda f: (-int(f.get("val_true", 0)), f["code"]))

    sub_rows = 0
    sub_dist: dict[str, int] = {}
    sub_dept: dict[str, int] = {}
    if SUBMISSION_PATH.exists():
        import pandas as pd

        sub = pd.read_csv(SUBMISSION_PATH, dtype=str, keep_default_na=False)
        sub_rows = len(sub)
        sub_dist = {str(k): int(v) for k, v in sub["triage_level"].value_counts().sort_index().items()}
        sub_dept = {str(k): int(v) for k, v in sub["department"].replace("", "(ABSTAIN)").value_counts().head(13).items()}

    return {
        "official": {
            "primary_score": off["primary_score"],
            "emergency_recall": off["emergency_recall"],
            "safety_score": off["normalised_safety_score"],
            "department_accuracy": off["department_accuracy"],
            "red_flag_micro_f1": off["red_flag_micro_f1"],
            "red_flag_precision": off["red_flag_precision"],
            "red_flag_recall": off["red_flag_recall"],
            "abstention_rate": round(off["n_abstain"] / off["n_scored"], 4) if off["n_scored"] else 0.0,
            "exact_level_accuracy": off["exact_level_accuracy_non_abstained"],
            "n_scored": off["n_scored"],
            "n_true_emergencies": off["n_true_emergencies"],
            "n_missed_emergencies": off["n_missed_emergencies"],
            "n_abstain": off["n_abstain"],
            "n_abstain_on_unassessable": off["n_abstain_on_unassessable"],
            "n_unassessable_in_truth": off["n_unassessable_in_truth"],
            "team_cost": off["team_cost"],
            "reference_cost_all_level4": off["reference_cost_all_level4"],
            "mean_cost_per_case": off["mean_cost_per_case"],
            "cost_breakdown": off["cost_breakdown"],
            "confusion_true_by_pred": off["confusion_true_by_pred"],
            "primary_score_range": off["primary_score_range"],
        },
        "validation": metrics["validation"],
        "decision": metrics["decision"],
        "tuning_history": metrics.get("tuning_history", []),
        "flag_metrics": flag_rows,
        "models": metrics.get("models", {}),
        "feature_count": metrics.get("feature_count"),
        "model_version": metrics.get("model_version"),
        "generated_at": metrics.get("generated_at"),
        "nurse_activity": {
            "reviewed": len(reviewed), "confirmed": len(confirmed), "overridden": len(overridden),
            "escalated": len(escalated), "nurse_override_rate": nurse_override_rate,
            "nurse_override_rate_basis": "overrides / (confirmed + overridden + escalated) in this prototype database",
            "total_assessments": len(all_assessments),
        },
        "submission": {
            "path": "submission/H1_predictions.csv", "exists": SUBMISSION_PATH.exists(), "rows": sub_rows,
            "level_distribution": sub_dist, "department_distribution": sub_dept,
        },
        "notice": "Performance figures come from the official evaluate.py on a time-based validation split of the labelled synthetic training data. No hidden test labels were used. The hackathon rubric is simplified and is not for clinical use.",
    }


def get_safety_evaluation() -> dict[str, Any]:
    safety_path = ARTIFACT_DIR / "emergency_safety_eval.json"
    if safety_path.exists():
        return json.loads(safety_path.read_text(encoding="utf-8"))
    from triage_ml.safety_eval import evaluate_emergency_safety

    preds_path = ARTIFACT_DIR / "validation_predictions.csv"
    metrics_path = ARTIFACT_DIR / "validation_metrics.json"
    if not preds_path.exists():
        raise HTTPException(status_code=503, detail="Validation predictions are not available. Run training first.")
    report = evaluate_emergency_safety(preds_path, metrics_path, DATA_DIR)
    safety_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def get_history(db: Session, visit_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
    stmt = select(Assessment).order_by(Assessment.created_at.desc(), Assessment.id.desc()).limit(max(1, min(limit, 200)))
    if visit_id:
        stmt = select(Assessment).where(Assessment.visit_id == visit_id.strip().upper()).order_by(Assessment.id.desc()).limit(max(1, min(limit, 200)))
    rows = list(db.scalars(stmt).all())
    out = []
    for a in rows:
        p = db.get(Patient, a.patient_id)
        out.append({
            "assessment": assessment_to_dict(a),
            "patient": patient_to_dict(p) if p else None,
            "audit": [],
        })
    return out


def get_audit(db: Session, visit_id: str) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(AuditLog).where(AuditLog.visit_id == visit_id.upper()).order_by(AuditLog.id.desc())).all())
    return [{
        "id": r.id, "visit_id": r.visit_id, "assessment_id": r.assessment_id, "action": r.action,
        "actor": r.actor, "details": r.details or {}, "created_at": r.created_at.isoformat(),
    } for r in rows]


def get_monitoring(db: Session, visit_id: str) -> dict[str, Any]:
    p = get_patient(db, visit_id)
    now = now_local()
    a = _latest(p)
    last_assessed_at = a.created_at.isoformat() if a else None
    if a and a.vitals:
        baseline_vitals = {**a.vitals, "recorded_at": a.created_at.isoformat()}
    else:
        cv = clean_vitals(p.to_record())
        baseline_vitals = {
            "sbp": cv["sbp"], "dbp": cv["dbp"], "hr": cv["hr"], "temp": cv["temp"], "spo2": cv["spo2"],
            "usable_vitals": cv["usable_vitals"], "recorded_at": p.arrival_ts.isoformat(),
        }
    readings = [vital_reading_to_dict(r, last_assessed_at) for r in reversed(p.vital_readings)]
    alert = _unreassessed_deterioration(p)
    effective_level = (a.nurse_level if a is not None and a.nurse_level is not None else (a.final_level if a else None))
    return {
        "visit_id": p.visit_id,
        "last_assessment_at": last_assessed_at,
        "current_triage_level": a.triage_level if a else "Pending",
        "current_effective_level": effective_level,
        "current_level_name": a.level_name if a else "Not yet assessed",
        "current_status": a.status if a else "pending_assessment",
        "baseline_vitals": baseline_vitals,
        "latest_comparison": readings[0] if readings else None,
        "readings": readings,
        "deterioration_active": alert is not None,
        "queue_item": queue_item(p, a, now),
    }


def record_vital_reading(
    db: Session, visit_id: str, payload: VitalUpdateRequest, user: dict[str, Any],
) -> dict[str, Any]:
    p = get_patient(db, visit_id)
    now = now_local()
    a = _latest(p)
    prev_r = _latest_reading(p)
    if prev_r is not None:
        prev_cleaned = prev_r.cleaned_vitals or {}
        prev_ts = prev_r.recorded_at
    elif a is not None and a.vitals:
        prev_cleaned = a.vitals
        prev_ts = a.created_at
    else:
        prev_cleaned = clean_vitals(p.to_record())
        prev_ts = p.arrival_ts

    current_effective_level = (
        a.nurse_level if a is not None and a.nurse_level is not None else (a.final_level if a else None)
    )
    new_raw = {
        "bp_systolic": payload.bp_systolic,
        "bp_diastolic": payload.bp_diastolic,
        "pulse_bpm": payload.pulse_bpm,
        "temp_c": payload.temp_c,
        "spo2_pct": payload.spo2_pct,
    }
    updated_record = {**p.to_record(), **new_raw}
    predicted_result = get_engine().predict_patient(updated_record)
    comparison = compare_vital_readings(
        patient_record=p.to_record(),
        prev_cleaned=prev_cleaned,
        prev_recorded_at=prev_ts,
        new_raw=new_raw,
        now=now,
        current_effective_level=current_effective_level,
        predicted_result=predicted_result,
    )

    reading = VitalReading(
        patient_id=p.id,
        visit_id=p.visit_id,
        recorded_at=now,
        recorded_by=f"{user['name']} ({user['role']})",
        bp_systolic=payload.bp_systolic,
        bp_diastolic=payload.bp_diastolic,
        pulse_bpm=payload.pulse_bpm,
        temp_c=payload.temp_c,
        spo2_pct=payload.spo2_pct,
        cleaned_vitals=comparison["current_vitals"],
        vital_warnings=comparison["vital_warnings"],
        notes=payload.notes,
        previous_vitals=comparison["previous_vitals"],
        deltas=comparison["deltas"],
        deterioration_detected=comparison["deterioration_detected"],
        severity=comparison["severity"],
        escalation_reasons=comparison["escalation_reasons"],
        recommended_level=comparison["recommended_level"],
        reassessment_recommended=comparison["reassessment_recommended"],
    )
    db.add(reading)

    # Keep latest vitals on Patient synced for reassessment and queue snapshots.
    p.bp_systolic = payload.bp_systolic
    p.bp_diastolic = payload.bp_diastolic
    p.pulse_bpm = payload.pulse_bpm
    p.temp_c = payload.temp_c
    p.spo2_pct = payload.spo2_pct
    db.flush()

    db.add(AuditLog(
        visit_id=p.visit_id,
        assessment_id=a.id if a else None,
        action="vital_deterioration_detected" if reading.deterioration_detected else "vital_reading_recorded",
        actor=user["email"],
        details={
            "reading_id": reading.id,
            "severity": reading.severity,
            "escalation_reasons": reading.escalation_reasons,
            "recommended_level": reading.recommended_level,
            "deltas": reading.deltas,
        },
    ))
    db.commit()
    db.refresh(reading)
    db.expire(p)

    new_assessment = None
    if payload.auto_reassess:
        reassessed = reassess_patient(
            db, p.visit_id,
            ReassessRequest(reason="; ".join(reading.escalation_reasons) or "Auto-reassessment after vital update", escalate=False),
            user,
        )
        new_assessment = reassessed["assessment"]
        db.refresh(reading)
        db.expire(p)

    p = get_patient(db, p.visit_id)
    latest_a = _latest(p)
    last_assessed_at = latest_a.created_at.isoformat() if latest_a else None
    return {
        "reading": vital_reading_to_dict(reading, last_assessed_at),
        "patient": patient_to_dict(p),
        "assessment": new_assessment,
        "queue_item": queue_item(p, latest_a, now_local()),
        "monitoring": get_monitoring(db, p.visit_id),
    }


def reassess_patient(
    db: Session, visit_id: str, req: ReassessRequest, user: dict[str, Any],
) -> dict[str, Any]:
    p = get_patient(db, visit_id)
    prev_a = _latest(p)
    prev_level = (
        prev_a.nurse_level if prev_a is not None and prev_a.nurse_level is not None else (prev_a.final_level if prev_a else None)
    )
    new_a = analyze_patient(db, p.visit_id, actor=user["email"])
    # Mark all prior vital readings as linked to this reassessment.
    db.expire(p)
    p = get_patient(db, p.visit_id)
    for r in p.vital_readings:
        if r.reassessed_assessment_id is None:
            r.reassessed_assessment_id = new_a.id
    if req.escalate:
        new_a.nurse_level = 1 if new_a.final_level == 1 else 2
        new_a.nurse_department = "Emergency/Casualty"
        new_a.status = "escalated"
        new_a.override_reason = (req.reason or "").strip() or "Escalated to Emergency during continuous vital reassessment."
        _review_meta(new_a, user)
    db.add(AuditLog(
        visit_id=p.visit_id,
        assessment_id=new_a.id,
        action="patient_reassessed",
        actor=user["email"],
        details={
            "previous_level": prev_level,
            "new_level": new_a.triage_level,
            "reason": (req.reason or "").strip() or "Updated vital signs reassessment",
            "escalated": bool(req.escalate),
        },
    ))
    db.commit()
    db.expire(p)
    p = get_patient(db, p.visit_id)
    return {
        "patient": patient_to_dict(p),
        "assessment": assessment_to_dict(new_a),
        "queue_item": queue_item(p, new_a, now_local()),
        "monitoring": get_monitoring(db, p.visit_id),
    }


def patient_detail(db: Session, visit_id: str) -> dict[str, Any]:
    p = get_patient(db, visit_id)
    now = now_local()
    a = _latest(p)
    return {
        "patient": patient_to_dict(p),
        "latest_assessment": assessment_to_dict(a),
        "assessments": [assessment_to_dict(x) for x in reversed(p.assessments)],
        "queue_item": queue_item(p, a, now),
        "monitoring": get_monitoring(db, p.visit_id),
        "audit": get_audit(db, p.visit_id),
    }


# ---------------------------------------------------------------------------
# Demo scenarios and seeding
# ---------------------------------------------------------------------------
def list_demo_scenarios() -> list[dict[str, Any]]:
    return [
        {"id": s["id"], "title": s["title"], "subtitle": s["subtitle"], "expected": s["expected"],
         "teaching_point": s["teaching_point"], "patient": s["patient"]}
        for s in DEMO_SCENARIOS
    ]


def run_demo_scenario(scenario_id: str) -> dict[str, Any]:
    scenario = next((s for s in DEMO_SCENARIOS if s["id"] == scenario_id), None)
    if scenario is None:
        raise HTTPException(status_code=404, detail=f"Demo scenario '{scenario_id}' was not found.")
    engine = get_engine()
    record = dict(scenario["patient"])
    started = time.perf_counter()
    result = engine.predict_patient(record)
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    vitals = clean_vitals(record)
    assess = assessability(record, vitals)
    override = vital_rule_override(record, vitals)
    return {
        "scenario": {k: scenario[k] for k in ["id", "title", "subtitle", "expected", "teaching_point"]},
        "patient": record,
        "result": result,
        "processing": {
            "elapsed_ms": elapsed_ms,
            "normalized_complaint": result.get("normalized_complaint", ""),
            "cleaned_vitals": {k: vitals[k] for k in ["sbp", "dbp", "hr", "temp", "spo2", "usable_vitals"]},
            "vital_warnings": vitals["warnings"],
            "assessability": assess,
            "rule_flags": rule_red_flags(record, vitals),
            "rule_triggers": override["triggers"],
            "override_level": override["override_level"],
            "steps": [
                {"key": "validate", "label": "Validate inputs", "detail": f"{len(vitals['warnings'])} vital-sign warning(s) found"},
                {"key": "normalize", "label": "Normalize complaint", "detail": result.get("normalized_complaint", "")[:90]},
                {"key": "rules", "label": "Apply critical rules", "detail": f"{len(override['triggers'])} vital rule(s), {len(rule_red_flags(record, vitals))} complaint red-flag rule(s)"},
                {"key": "ml", "label": "Run XGBoost models", "detail": f"Level {result.get('ml_level')} · {result.get('ml_department') or 'no department'} · {len(result.get('ml_flags', []))} model flag(s)"},
                {"key": "confidence", "label": "Evaluate confidence", "detail": f"Confidence {result.get('confidence', 0):.2f} · emergency probability {result.get('emergency_probability', 0):.2f}"},
                {"key": "abstain", "label": "Apply abstention logic", "detail": "ABSTAIN" if result.get("abstain") else "Input is assessable"},
                {"key": "final", "label": "Produce recommendation", "detail": result.get("triage_level") if not result.get("abstain") else "CANNOT ASSESS"},
                {"key": "nurse", "label": "Send to nurse", "detail": "Awaiting clinician confirmation"},
            ],
        },
        "notice": "Synthetic demo case. Not a real patient. Clinician review is required.",
    }


def seed_database(db: Session) -> int:
    """Populate a fresh database with real AI assessments for a lively demo."""
    existing_count = len(db.scalars(select(Patient.id)).all())
    if existing_count > 0:
        return 0
    engine = get_engine()
    now = now_local()
    midnight = datetime.combine(now.date(), dtime.min)
    window_start = max(midnight + timedelta(seconds=30), now - timedelta(hours=4))
    window_end = max(window_start, now - timedelta(minutes=1))
    n = len(SEED_CASES)
    created = 0
    for idx, case in enumerate(SEED_CASES):
        frac = idx / max(1, n - 1)
        arrival = window_start + (window_end - window_start) * frac
        payload = PatientCreate(
            visit_id=case["visit_id"], age_years=case["age_years"], age_months=case.get("age_months"),
            sex=case["sex"], pregnant=case.get("pregnant"), arrival_mode=case["arrival_mode"],
            bp_systolic=case.get("bp_systolic"), bp_diastolic=case.get("bp_diastolic"),
            pulse_bpm=case.get("pulse_bpm"), temp_c=case.get("temp_c"), spo2_pct=case.get("spo2_pct"),
            chief_complaint=case["chief_complaint"], known_conditions=case.get("known_conditions", ""),
            current_medications=case.get("current_medications", ""),
        )
        patient = register_patient(db, payload, source="demo_seed", arrival_ts=arrival)
        # Backdate assessment time to match arrival, while keeping the real measured inference time.
        started = time.perf_counter()
        result = engine.predict_patient(patient.to_record())
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        a = Assessment(
            patient_id=patient.id, visit_id=patient.visit_id, created_at=arrival,
            ml_level=result.get("ml_level"), ml_department=result.get("ml_department"),
            final_level=result.get("final_level"), triage_level=str(result["triage_level"]),
            level_name=result["level_name"], department=result["department"] or "",
            red_flags=result.get("red_flags", []), red_flag_details=result.get("red_flag_details", []),
            confidence=float(result.get("confidence", 0.0)), explanation=result.get("explanation", ""),
            probabilities=result.get("level_probabilities", {}),
            emergency_probability=float(result.get("emergency_probability", 0.0)),
            abstain=bool(result.get("abstain")), abstain_reason=result.get("abstain_reason", ""),
            override_applied=bool(result.get("override_applied")),
            override_level=result.get("override", {}).get("override_level"),
            override_status=result.get("rule_override_status", ""),
            rule_triggers=result.get("override", {}).get("triggers", []),
            vital_warnings=result.get("vital_warnings", []), vitals=result.get("vitals", {}),
            vitals_summary=result.get("vitals_summary", ""), level_reasons=result.get("level_reasons", []),
            assessment_ms=elapsed_ms, model_version=result.get("model_version", ""), status="pending_confirmation",
        )
        db.add(a)
        db.flush()
        db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="assessment_created", actor="seed", details={
            "triage_level": a.triage_level, "department": a.department, "ml_level": a.ml_level,
            "override_applied": a.override_applied, "abstain": a.abstain, "seeded": True,
        }))
        post = case.get("post")
        if post:
            actor = {"email": "nurse@triageai.demo", "name": "Ananya Sharma", "role": "Triage Nurse"}
            review_time = arrival + timedelta(minutes=4)
            a.reviewed_by = f"{actor['name']} ({actor['role']})"
            a.reviewed_at = review_time
            if post["action"] == "confirm":
                assigned = a.final_level if a.final_level is not None else 4
                a.nurse_level = assigned
                a.nurse_department = "Emergency/Casualty" if assigned <= 2 else (a.department or "General Medicine")
                a.status = "confirmed"
                a.review_note = post.get("note")
                db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="triage_confirmed", actor=actor["email"], details={
                    "level": a.nurse_level, "department": a.nurse_department, "note": a.review_note, "seeded": True,
                }))
            elif post["action"] == "override":
                a.nurse_level = post["level"]
                a.nurse_department = "Emergency/Casualty" if post["level"] <= 2 else post["department"]
                a.status = "overridden"
                a.override_reason = post["reason"]
                db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="triage_overridden", actor=actor["email"], details={
                    "from_level": a.triage_level, "to_level": a.nurse_level, "to_department": a.nurse_department,
                    "reason": a.override_reason, "seeded": True,
                }))
            elif post["action"] == "escalate":
                a.status = "escalated"
                a.override_reason = post["reason"]
                db.add(AuditLog(visit_id=patient.visit_id, assessment_id=a.id, action="escalated_to_nurse", actor=actor["email"], details={
                    "reason": a.override_reason, "seeded": True,
                }))
            db.commit()
        created += 1
    return created

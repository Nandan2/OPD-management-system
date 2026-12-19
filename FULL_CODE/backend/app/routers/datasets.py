"""Read-only API routes backed by the imported SQLite dataset & reference tables."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import (
    ArrivalLogEntry,
    DatasetImport,
    Department,
    IntakeTestRecord,
    IntakeTrainRecord,
    Patient,
    RedFlagCode,
    ReferenceDoc,
    TrainLabel,
)

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


@router.get("/summary")
def datasets_summary(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    imports = db.scalars(select(DatasetImport).order_by(DatasetImport.dataset_key)).all()
    table_counts = {
        "departments": int(db.scalar(select(func.count()).select_from(Department)) or 0),
        "red_flag_codes": int(db.scalar(select(func.count()).select_from(RedFlagCode)) or 0),
        "reference_docs": int(db.scalar(select(func.count()).select_from(ReferenceDoc)) or 0),
        "arrival_log": int(db.scalar(select(func.count()).select_from(ArrivalLogEntry)) or 0),
        "intake_train": int(db.scalar(select(func.count()).select_from(IntakeTrainRecord)) or 0),
        "train_labels": int(db.scalar(select(func.count()).select_from(TrainLabel)) or 0),
        "intake_test": int(db.scalar(select(func.count()).select_from(IntakeTestRecord)) or 0),
        "dataset_imports": len(imports),
    }
    live_queue_patients = int(db.scalar(select(func.count()).select_from(Patient)) or 0)

    level_rows = db.execute(
        select(TrainLabel.triage_level, func.count()).group_by(TrainLabel.triage_level).order_by(TrainLabel.triage_level)
    ).all()
    dept_rows = db.execute(
        select(TrainLabel.department, func.count()).group_by(TrainLabel.department).order_by(func.count().desc())
    ).all()
    emergency_count = int(
        db.scalar(select(func.count()).select_from(TrainLabel).where(TrainLabel.true_emergency == 1)) or 0
    )
    unassessable_count = int(
        db.scalar(select(func.count()).select_from(TrainLabel).where(TrainLabel.assessable == 0)) or 0
    )
    min_date, max_date = db.execute(
        select(func.min(ArrivalLogEntry.opd_date), func.max(ArrivalLogEntry.opd_date))
    ).one()

    return {
        "table_counts": table_counts,
        "live_queue_patients": live_queue_patients,
        "imports": [
            {
                "dataset_key": row.dataset_key,
                "filename": row.filename,
                "sha256": row.sha256,
                "row_count": row.row_count,
                "byte_size": row.byte_size,
                "imported_at": row.imported_at.isoformat(),
            }
            for row in imports
        ],
        "label_distribution": {str(level): int(count) for level, count in level_rows},
        "department_distribution": {dept: int(count) for dept, count in dept_rows},
        "emergency_count": emergency_count,
        "unassessable_count": unassessable_count,
        "arrival_log_date_range": {"min_date": min_date, "max_date": max_date},
    }


@router.get("/departments")
def list_departments(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    rows = db.scalars(select(Department).order_by(Department.department)).all()
    return {
        "total": len(rows),
        "items": [{"department": r.department, "typical_complaints": r.typical_complaints} for r in rows],
    }


@router.get("/red-flags")
def list_red_flags(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    rows = db.scalars(select(RedFlagCode).order_by(RedFlagCode.code)).all()
    return {
        "total": len(rows),
        "items": [{"code": r.code, "definition": r.definition} for r in rows],
    }


@router.get("/primer")
def get_primer(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    doc = db.get(ReferenceDoc, "triage_primer")
    if doc is None:
        raise HTTPException(status_code=404, detail="Triage primer has not been imported into the database.")
    return {
        "doc_key": doc.doc_key,
        "filename": doc.filename,
        "title": doc.title,
        "content": doc.content,
        "sha256": doc.sha256,
        "byte_size": doc.byte_size,
        "updated_at": doc.updated_at.isoformat(),
    }


def _serialize_intake(row: IntakeTrainRecord | IntakeTestRecord) -> dict:
    return {
        "visit_id": row.visit_id,
        "arrival_ts": row.arrival_ts,
        "age_years": row.age_years,
        "age_months": row.age_months,
        "sex": row.sex,
        "pregnant": row.pregnant,
        "arrival_mode": row.arrival_mode,
        "bp_systolic": row.bp_systolic,
        "bp_diastolic": row.bp_diastolic,
        "pulse_bpm": row.pulse_bpm,
        "temp_c": row.temp_c,
        "spo2_pct": row.spo2_pct,
        "chief_complaint": row.chief_complaint,
        "known_conditions": row.known_conditions,
        "current_medications": row.current_medications,
    }


@router.get("/records")
def list_records(
    split: Literal["train", "test", "arrival_log"] = Query("train"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    q: str | None = Query(None),
    triage_level: int | None = Query(None, ge=1, le=5),
    department: str | None = Query(None),
    emergency_only: bool = Query(False),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> dict:
    term = q.strip() if q else ""

    if split == "arrival_log":
        stmt = select(ArrivalLogEntry)
        if term:
            pattern = f"%{term}%"
            stmt = stmt.where(or_(ArrivalLogEntry.visit_id.ilike(pattern), ArrivalLogEntry.opd_date.ilike(pattern)))
        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.scalars(stmt.order_by(ArrivalLogEntry.arrival_ts, ArrivalLogEntry.visit_id).offset(offset).limit(limit)).all()
        return {
            "split": split,
            "total": total,
            "limit": limit,
            "offset": offset,
            "items": [
                {
                    "visit_id": r.visit_id,
                    "opd_date": r.opd_date,
                    "token_no": r.token_no,
                    "arrival_ts": r.arrival_ts,
                    "consult_minutes": r.consult_minutes,
                    "fcfs_consult_start_ts": r.fcfs_consult_start_ts,
                }
                for r in rows
            ],
        }

    if split == "test":
        stmt = select(IntakeTestRecord)
        if term:
            pattern = f"%{term}%"
            stmt = stmt.where(
                or_(
                    IntakeTestRecord.visit_id.ilike(pattern),
                    IntakeTestRecord.chief_complaint.ilike(pattern),
                    IntakeTestRecord.known_conditions.ilike(pattern),
                    IntakeTestRecord.current_medications.ilike(pattern),
                )
            )
        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.scalars(stmt.order_by(IntakeTestRecord.arrival_ts, IntakeTestRecord.visit_id).offset(offset).limit(limit)).all()
        return {
            "split": split,
            "total": total,
            "limit": limit,
            "offset": offset,
            "items": [_serialize_intake(r) for r in rows],
        }

    # split == "train" joined with train_labels
    stmt = select(IntakeTrainRecord, TrainLabel).outerjoin(TrainLabel, IntakeTrainRecord.visit_id == TrainLabel.visit_id)
    if term:
        pattern = f"%{term}%"
        stmt = stmt.where(
            or_(
                IntakeTrainRecord.visit_id.ilike(pattern),
                IntakeTrainRecord.chief_complaint.ilike(pattern),
                IntakeTrainRecord.known_conditions.ilike(pattern),
                IntakeTrainRecord.current_medications.ilike(pattern),
            )
        )
    if triage_level is not None:
        stmt = stmt.where(TrainLabel.triage_level == triage_level)
    if department:
        stmt = stmt.where(TrainLabel.department == department)
    if emergency_only:
        stmt = stmt.where(TrainLabel.true_emergency == 1)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.execute(
        stmt.order_by(IntakeTrainRecord.arrival_ts, IntakeTrainRecord.visit_id).offset(offset).limit(limit)
    ).all()
    items = []
    for intake, label in rows:
        item = _serialize_intake(intake)
        item["label"] = (
            {
                "triage_level": label.triage_level,
                "department": label.department,
                "true_emergency": label.true_emergency,
                "red_flags": label.red_flags,
                "assessable": label.assessable,
            }
            if label is not None
            else None
        )
        items.append(item)

    return {
        "split": split,
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": items,
    }

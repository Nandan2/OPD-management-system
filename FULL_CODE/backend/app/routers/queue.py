from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..schemas import ConfirmRequest, EscalateRequest, OverrideRequest
from ..services import (
    confirm_assessment, escalate_assessment, get_history, get_queue, override_assessment,
)

router = APIRouter(prefix="/api", tags=["queue & nurse workflow"])


@router.get("/queue")
def queue(
    date: str = Query("today", pattern="^(today|all)$"),
    level: str | None = None, department: str | None = None, status: str | None = None, search: str | None = None,
    db: Session = Depends(get_db), user: dict = Depends(get_current_user),
) -> dict:
    return get_queue(db, date_filter=date, level=level, department=department, status=status, search=search)


@router.get("/triage/history")
def triage_history(visit_id: str | None = None, limit: int = 50, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return {"items": get_history(db, visit_id=visit_id, limit=limit)}


@router.post("/assessments/{assessment_id}/confirm")
def confirm(assessment_id: int, payload: ConfirmRequest, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return confirm_assessment(db, assessment_id, payload, user)


@router.post("/assessments/{assessment_id}/override")
def override(assessment_id: int, payload: OverrideRequest, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return override_assessment(db, assessment_id, payload, user)


@router.post("/assessments/{assessment_id}/escalate")
def escalate(assessment_id: int, payload: EscalateRequest, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return escalate_assessment(db, assessment_id, payload, user)

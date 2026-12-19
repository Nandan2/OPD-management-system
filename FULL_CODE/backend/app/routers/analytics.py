from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from triage_ml.simulate import load_simulation

from ..auth import get_current_user
from ..database import get_db
from ..services import get_overview, get_performance, get_safety_evaluation

router = APIRouter(prefix="/api/analytics", tags=["analytics & simulation"])


@router.get("/overview")
def overview(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return get_overview(db)


@router.get("/performance")
def performance(db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return get_performance(db)


@router.get("/safety-evaluation")
def safety_evaluation(user: dict = Depends(get_current_user)) -> dict:
    return get_safety_evaluation()


@router.get("/simulation")
def simulation(user: dict = Depends(get_current_user)) -> dict:
    return load_simulation()

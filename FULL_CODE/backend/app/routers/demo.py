from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import now_local
from ..schemas import PatientCreate
from ..services import (
    _latest, analyze_patient, assessment_to_dict, list_demo_scenarios, queue_item,
    register_patient, run_demo_scenario,
)
from .patients import _processing_bundle
from ..seed_data import DEMO_SCENARIOS

router = APIRouter(prefix="/api/demo", tags=["demo scenarios"])


@router.get("/scenarios")
def scenarios(user: dict = Depends(get_current_user)) -> dict:
    return {
        "scenarios": list_demo_scenarios(),
        "notice": "All four cases are synthetic. They are for judging and demonstration only.",
    }


@router.post("/scenarios/{scenario_id}/run")
def run_scenario(scenario_id: str, user: dict = Depends(get_current_user)) -> dict:
    return run_demo_scenario(scenario_id)


@router.post("/scenarios/{scenario_id}/send-to-queue")
def send_scenario_to_queue(scenario_id: str, db: Session = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    """Register a fresh copy of a demo scenario and run the real saved triage workflow."""
    scenario = next((s for s in DEMO_SCENARIOS if s["id"] == scenario_id), None)
    if scenario is None:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Demo scenario '{scenario_id}' was not found.")
    data = dict(scenario["patient"])
    data["visit_id"] = None
    payload = PatientCreate(**data)
    patient = register_patient(db, payload, source="demo_scenario")
    assessment = analyze_patient(db, patient.visit_id, actor=user["email"], source="demo_scenario")
    return {
        "patient": {"visit_id": patient.visit_id, "arrival_ts": patient.arrival_ts.isoformat()},
        "assessment": assessment_to_dict(assessment),
        "queue_item": queue_item(patient, _latest(patient), now_local()),
        "message": f"{scenario['title']} added to the live queue as {patient.visit_id}.",
    }

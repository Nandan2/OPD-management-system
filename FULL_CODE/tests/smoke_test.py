#!/usr/bin/env python3
"""End-to-end smoke test for the running TRIAGE AI prototype.

    python tests/smoke_test.py

Requires the backend at http://127.0.0.1:8000. Uses synthetic records only.
"""
from __future__ import annotations

import sys
import uuid

import requests

BASE = "http://127.0.0.1:8000"
S = requests.Session()
FAILS: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    print(("PASS  " if condition else "FAIL  ") + name + (f"  [{detail}]" if detail else ""))
    if not condition:
        FAILS.append(name)


def main() -> int:
    r = S.post(f"{BASE}/api/auth/login", json={"email": "nurse@triageai.demo", "password": "TriageAI@2026"}, timeout=20)
    check("login", r.status_code == 200, str(r.status_code))
    token = r.json()["access_token"]
    S.headers.update({"Authorization": f"Bearer {token}"})

    r = S.get(f"{BASE}/api/health", timeout=20)
    check("health", r.status_code == 200 and r.json()["status"] == "ok")
    r = S.get(f"{BASE}/api/meta", timeout=20)
    check("meta has 13 departments and 30 flags", r.status_code == 200 and len(r.json()["departments"]) == 13 and len(r.json()["red_flag_codes"]) == 30)

    r = S.get(f"{BASE}/api/analytics/overview", timeout=30)
    check("dashboard overview", r.status_code == 200 and r.json()["total_patients_today"] >= 1, str(r.status_code))
    overview = r.json()
    check("overview has triage distribution", len(overview["triage_distribution"]) == 7)

    r = S.get(f"{BASE}/api/queue", timeout=30)
    check("queue loads", r.status_code == 200 and r.json()["total"] >= 1)
    items = r.json()["items"]
    ranks = [i["priority_rank"] for i in items]
    check("queue is urgency-sorted", ranks == sorted(ranks), str(ranks[:8]))

    r = S.get(f"{BASE}/api/analytics/performance", timeout=30)
    check("performance loads", r.status_code == 200)
    perf = r.json()
    check("official primary score is real and above baseline", perf["official"]["primary_score"] > 0.46, str(perf["official"]["primary_score"]))
    check("emergency recall is reported", 0 <= perf["official"]["emergency_recall"] <= 1, str(perf["official"]["emergency_recall"]))
    check("submission has 8872 rows", perf["submission"]["rows"] == 8872, str(perf["submission"]["rows"]))

    r = S.get(f"{BASE}/api/analytics/simulation", timeout=60)
    check("simulation loads", r.status_code == 200 and r.json()["simulated"] is True)
    sim = r.json()
    check("simulation compares emergency waits", sim["emergency"]["n_true_emergencies"] > 0 and sim["emergency"]["reduction_mean_minutes"] >= 0)

    r = S.get(f"{BASE}/api/demo/scenarios", timeout=20)
    check("four demo scenarios", r.status_code == 200 and len(r.json()["scenarios"]) == 4)
    scenarios = {s["id"]: s for s in r.json()["scenarios"]}

    expected = {
        "chest-pain-emergency": lambda x: x["result"]["final_level"] in (1, 2) and x["result"]["department"] == "Emergency/Casualty" and "RF_CHEST_PAIN_CARDIAC" in x["result"]["red_flags"],
        "mild-fever": lambda x: x["result"]["final_level"] in (3, 4, 5) and not x["result"]["abstain"],
        "missing-impossible-vitals": lambda x: x["result"]["final_level"] in (1, 2) and x["result"]["override"]["emergency_override"] and any("0/0" in w["message"] for w in x["result"]["vital_warnings"]) and any("999" in w["message"] for w in x["result"]["vital_warnings"]),
        "uncertain-abstain": lambda x: x["result"]["abstain"] is True and str(x["result"]["triage_level"]) == "ABSTAIN",
    }
    for sid in expected:
        r = S.post(f"{BASE}/api/demo/scenarios/{sid}/run", timeout=30)
        ok = r.status_code == 200 and expected[sid](r.json())
        check(f"demo scenario: {sid}", ok, r.text[:180] if not ok else "")

    # Full registration -> analysis -> confirm workflow.
    vid = "SMOKE-" + uuid.uuid4().hex[:6].upper()
    payload = {
        "visit_id": vid, "age_years": 58, "sex": "M", "arrival_mode": "ambulance-referred",
        "bp_systolic": 152, "bp_diastolic": 96, "pulse_bpm": 106, "temp_c": 36.9, "spo2_pct": 94,
        "chief_complaint": "severe chest pain for 45 minutes, spreading to left arm, sweating",
        "known_conditions": "diabetes; BP", "current_medications": "metformin; Amlochand 5",
    }
    r = S.post(f"{BASE}/api/patients", json=payload, timeout=20)
    check("register patient", r.status_code == 201, r.text[:180])
    r = S.post(f"{BASE}/api/patients/{vid}/analyze", timeout=30)
    check("analyze patient", r.status_code == 200, r.text[:180])
    assessment = r.json()["assessment"]
    check("chest pain is emergency", assessment["final_level"] in (1, 2), str(assessment["final_level"]))
    check("chest pain red flag", "RF_CHEST_PAIN_CARDIAC" in assessment["red_flags"])
    r = S.post(f"{BASE}/api/assessments/{assessment['id']}/confirm", json={"note": "Smoke test confirmation."}, timeout=20)
    check("confirm triage", r.status_code == 200 and r.json()["assessment"]["status"] == "confirmed", r.text[:180])

    # Override workflow with a reason.
    vid2 = "SMOKE-" + uuid.uuid4().hex[:6].upper()
    payload2 = {**payload, "visit_id": vid2, "age_years": 30, "sex": "F", "pregnant": "N",
                "bp_systolic": 118, "bp_diastolic": 76, "pulse_bpm": 80, "temp_c": 37.0, "spo2_pct": 99,
                "chief_complaint": "mild itching on hands for 3 days", "known_conditions": "", "current_medications": ""}
    r = S.post(f"{BASE}/api/patients", json=payload2, timeout=20)
    check("register second patient", r.status_code == 201, r.text[:180])
    r = S.post(f"{BASE}/api/patients/{vid2}/analyze", timeout=30)
    a2 = r.json()["assessment"]
    r = S.post(f"{BASE}/api/assessments/{a2['id']}/override", json={"triage_level": 3, "department": "Dermatology", "reason": "Nurse review found spreading urticaria with systemic symptoms."}, timeout=20)
    check("override with reason", r.status_code == 200 and r.json()["assessment"]["status"] == "overridden", r.text[:180])
    check("override changes effective level", r.json()["assessment"]["effective_level"] == 3)

    # Escalation workflow.
    vid3 = "SMOKE-" + uuid.uuid4().hex[:6].upper()
    payload3 = {**payload, "visit_id": vid3, "age_years": 45, "sex": "M", "bp_systolic": None, "bp_diastolic": None,
                "pulse_bpm": None, "temp_c": None, "spo2_pct": None, "chief_complaint": "patient not able to explain",
                "known_conditions": "", "current_medications": ""}
    r = S.post(f"{BASE}/api/patients", json=payload3, timeout=20)
    check("register abstain patient", r.status_code == 201, r.text[:180])
    r = S.post(f"{BASE}/api/patients/{vid3}/analyze", timeout=30)
    a3 = r.json()["assessment"]
    check("abstain workflow", a3["abstain"] is True and a3["triage_level"] == "ABSTAIN")
    r = S.post(f"{BASE}/api/assessments/{a3['id']}/confirm", json={}, timeout=20)
    check("abstain cannot be confirmed", r.status_code == 400, str(r.status_code))
    r = S.post(f"{BASE}/api/assessments/{a3['id']}/escalate", json={"reason": "Smoke test escalation."}, timeout=20)
    check("escalate to nurse", r.status_code == 200 and r.json()["assessment"]["status"] == "escalated", r.text[:180])

    # Detail + history + audit.
    r = S.get(f"{BASE}/api/patients/{vid}", timeout=20)
    check("patient detail", r.status_code == 200 and r.json()["latest_assessment"]["status"] == "confirmed")
    r = S.get(f"{BASE}/api/triage/history?visit_id={vid}", timeout=20)
    check("triage history", r.status_code == 200 and len(r.json()["items"]) >= 1)
    r = S.get(f"{BASE}/api/patients/{vid}/audit", timeout=20)
    check("audit trail", r.status_code == 200 and len(r.json()["events"]) >= 2)

    # Dedicated red-flag and department endpoints.
    r = S.post(f"{BASE}/api/triage/red-flags", json={**payload, "visit_id": None}, timeout=30)
    check("red-flag endpoint", r.status_code == 200 and "RF_CHEST_PAIN_CARDIAC" in r.json()["red_flags"])
    r = S.post(f"{BASE}/api/triage/department", json={**payload, "visit_id": None}, timeout=30)
    check("department endpoint", r.status_code == 200 and r.json()["recommended_department"] == "Emergency/Casualty")

    print("\n" + ("ALL SMOKE TESTS PASSED" if not FAILS else f"{len(FAILS)} FAILURE(S): {FAILS}"))
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())

"""Fast unit tests for TRIAGE AI safety rules, intake extraction, monitoring & schemas.

Run from FULL_CODE:
    python -m unittest tests/test_core.py -v
"""
from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

FULL_CODE_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = FULL_CODE_DIR / "backend"
for p in (str(FULL_CODE_DIR), str(BACKEND_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from app.intake_extractor import extract_intake  # noqa: E402
from app.monitoring import compare_vital_readings  # noqa: E402
from app.schemas import OverrideRequest, PatientCreate  # noqa: E402
from triage_ml.rules import (  # noqa: E402
    assessability,
    clean_vitals,
    rule_red_flags,
    vital_rule_override,
)


class TestSafetyRules(unittest.TestCase):
    def test_incomplete_bp_does_not_treat_diastolic_as_systolic(self) -> None:
        for dbp in (80, 220):
            rec = {
                "age_years": 40, "sex": "M", "bp_systolic": None, "bp_diastolic": dbp,
                "pulse_bpm": 78, "temp_c": 37.0, "spo2_pct": 98,
            }
            cv = clean_vitals(rec)
            self.assertIsNone(cv["sbp"], f"Diastolic {dbp} must never become systolic")
            self.assertTrue(any("incomplete" in w["message"].lower() for w in cv["warnings"]))
            ov = vital_rule_override(rec, cv)
            self.assertFalse(ov["emergency_override"])

    def test_impossible_vitals_cleaned_and_flagged(self) -> None:
        rec = {
            "age_years": 65, "sex": "M", "bp_systolic": 0, "bp_diastolic": 0,
            "pulse_bpm": 88, "temp_c": 102.0, "spo2_pct": 999,
        }
        cv = clean_vitals(rec)
        self.assertIsNone(cv["sbp"])
        self.assertIsNone(cv["spo2"])
        self.assertAlmostEqual(cv["temp"], 38.9, delta=0.2)
        joined = " ".join(w["message"] for w in cv["warnings"]).lower()
        self.assertIn("0/0", joined)
        self.assertIn("999", joined)

    def test_severe_hypoxia_triggers_emergency_override(self) -> None:
        rec = {
            "age_years": 58, "sex": "M", "bp_systolic": 140, "bp_diastolic": 90,
            "pulse_bpm": 118, "temp_c": 37.0, "spo2_pct": 85, "chief_complaint": "short of breath",
        }
        cv = clean_vitals(rec)
        ov = vital_rule_override(rec, cv)
        self.assertTrue(ov["emergency_override"])
        self.assertIn(ov["override_level"], (1, 2))

    def test_abstain_gate_on_vague_missing_vitals(self) -> None:
        rec = {
            "age_years": 42, "sex": "M", "bp_systolic": None, "bp_diastolic": None,
            "pulse_bpm": None, "temp_c": None, "spo2_pct": None, "chief_complaint": "patient not able to explain",
        }
        cv = clean_vitals(rec)
        res = assessability(rec, cv)
        self.assertTrue(res["abstain"])

    def test_cardiac_chest_pain_rule_flag(self) -> None:
        rec = {
            "age_years": 55, "sex": "M", "bp_systolic": 150, "bp_diastolic": 95,
            "pulse_bpm": 105, "temp_c": 36.9, "spo2_pct": 95,
            "chief_complaint": "severe chest pain spreading to left arm with sweating",
        }
        cv = clean_vitals(rec)
        flags = rule_red_flags(rec, cv)
        self.assertIn("RF_CHEST_PAIN_CARDIAC", flags)


class TestVoiceIntakeExtractor(unittest.TestCase):
    def test_hinglish_extraction_and_fahrenheit_conversion(self) -> None:
        res = extract_intake(
            "52 male patient, BP 140 by 90, oxygen 88 hai, pulse 110, bukhar 102 degree, chhati mein dard, sugar hai",
            language="hinglish",
        )
        f = res["fields"]
        self.assertEqual(f["age_years"], 52)
        self.assertEqual(f["bp_systolic"], 140)
        self.assertEqual(f["bp_diastolic"], 90)
        self.assertEqual(f["spo2_pct"], 88)
        self.assertEqual(f["pulse_bpm"], 110)
        self.assertIsNotNone(f["temp_c"])
        self.assertAlmostEqual(float(f["temp_c"]), 38.9, delta=0.2)
        self.assertIn("sugar", (f["known_conditions"] or "").lower())
        self.assertTrue(res["safety"]["critical_override"])
        self.assertTrue(bool(res["safety"]["rule_flags"]) or bool(res["safety"]["triggers"]))

    def test_empty_transcript_abstains_safely(self) -> None:
        res = extract_intake("", language="auto")
        self.assertTrue(res["safety"]["abstain"])


class TestContinuousMonitoring(unittest.TestCase):
    def test_deterioration_triggers_critical_alert(self) -> None:
        now = datetime(2026, 12, 19, 10, 30)
        prev_time = now - timedelta(minutes=20)
        patient = {
            "age_years": 48, "sex": "M", "arrival_mode": "walk-in",
            "chief_complaint": "cough and fever for 2 days",
            "bp_systolic": 120, "bp_diastolic": 80, "pulse_bpm": 88, "temp_c": 37.8, "spo2_pct": 97,
        }
        prev_clean = clean_vitals(patient)
        out = compare_vital_readings(
            patient_record=patient,
            prev_cleaned=prev_clean,
            prev_recorded_at=prev_time,
            new_raw={"bp_systolic": 88, "bp_diastolic": 56, "pulse_bpm": 126, "temp_c": 39.2, "spo2_pct": 89},
            now=now,
            current_effective_level=3,
        )
        self.assertTrue(out["deterioration_detected"])
        self.assertEqual(out["severity"], "critical")
        self.assertTrue(out["reassessment_recommended"])
        self.assertTrue(len(out["escalation_reasons"]) >= 1)

    def test_stable_vitals_no_alert(self) -> None:
        now = datetime(2026, 12, 19, 10, 30)
        patient = {
            "age_years": 30, "sex": "F", "arrival_mode": "walk-in",
            "chief_complaint": "mild headache",
            "bp_systolic": 118, "bp_diastolic": 76, "pulse_bpm": 78, "temp_c": 36.8, "spo2_pct": 99,
        }
        prev_clean = clean_vitals(patient)
        out = compare_vital_readings(
            patient_record=patient,
            prev_cleaned=prev_clean,
            prev_recorded_at=now - timedelta(minutes=15),
            new_raw={"bp_systolic": 116, "bp_diastolic": 76, "pulse_bpm": 79, "temp_c": 36.8, "spo2_pct": 99},
            now=now,
            current_effective_level=4,
        )
        self.assertFalse(out["deterioration_detected"])
        self.assertEqual(out["severity"], "none")


class TestSchemas(unittest.TestCase):
    def test_pregnancy_cleared_for_male(self) -> None:
        p = PatientCreate(age_years=35, sex="M", pregnant="Y", arrival_mode="walk-in", chief_complaint="fever")
        self.assertIsNone(p.pregnant)

    def test_override_requires_reason(self) -> None:
        with self.assertRaises(Exception):
            OverrideRequest(triage_level=2, department="Emergency/Casualty", reason="  ")


if __name__ == "__main__":
    unittest.main()

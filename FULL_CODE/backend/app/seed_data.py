"""Synthetic demo records. Every record here is fictional and for demonstration only."""
from __future__ import annotations

# Staff can switch between these four cases on the Demo Scenarios page.
DEMO_SCENARIOS = [
    {
        "id": "chest-pain-emergency",
        "title": "Chest pain emergency",
        "subtitle": "Classic cardiac red flag in a diabetic man",
        "expected": "Emergency (level 2) or higher, Emergency/Casualty, possible cardiac chest pain",
        "teaching_point": "A red-flag rule enforces at least level 2 even if the model is uncertain. Every level 1-2 patient goes to Emergency/Casualty.",
        "patient": {
            "visit_id": "DEMO-CHEST-01", "age_years": 58, "age_months": None, "sex": "M", "pregnant": None,
            "arrival_mode": "ambulance-referred", "bp_systolic": 152, "bp_diastolic": 96, "pulse_bpm": 106,
            "temp_c": 36.9, "spo2_pct": 94,
            "chief_complaint": "Severe chest pain and heaviness for 45 minutes, spreading to left arm and jaw, sweating a lot",
            "known_conditions": "diabetes; BP", "current_medications": "metformin 500; Amlochand 5",
        },
    },
    {
        "id": "mild-fever",
        "title": "Mild fever",
        "subtitle": "Stable young adult with a short febrile illness",
        "expected": "Less Urgent or Non-Urgent, General Medicine, no red flags",
        "teaching_point": "No emergency rule fires. The system recommends a lower-acuity level so the patient does not take an emergency slot.",
        "patient": {
            "visit_id": "DEMO-FEVER-02", "age_years": 24, "age_months": None, "sex": "F", "pregnant": "N",
            "arrival_mode": "walk-in", "bp_systolic": 112, "bp_diastolic": 72, "pulse_bpm": 82,
            "temp_c": 38.1, "spo2_pct": 98,
            "chief_complaint": "3 din se bukhar hai, badan dard aur halka sar dard, khana kha pa rahi hoon",
            "known_conditions": "", "current_medications": "paracetamol twice daily",
        },
    },
    {
        "id": "missing-impossible-vitals",
        "title": "Missing or impossible vitals",
        "subtitle": "BP 0/0, temperature in Fahrenheit, SpO2 typo",
        "expected": "Emergency (level 2) from the believable pulse of 132/min; bad values are flagged and ignored, not trusted",
        "teaching_point": "BP 0/0 means not measured. A temperature of 101.8 is converted from Fahrenheit. SpO2 999 is rejected as a typo. The believable pulse of 132/min still triggers the hard-coded emergency rule.",
        "patient": {
            "visit_id": "DEMO-VITALS-03", "age_years": 67, "age_months": None, "sex": "M", "pregnant": None,
            "arrival_mode": "brought by family", "bp_systolic": 0, "bp_diastolic": 0, "pulse_bpm": 132,
            "temp_c": 101.8, "spo2_pct": 999,
            "chief_complaint": "2 din se weakness aur bukhar hai, aaj thoda confused lag rahe hain",
            "known_conditions": "diabetes; BP", "current_medications": "metformin; Amlochand 5",
        },
    },
    {
        "id": "uncertain-abstain",
        "title": "Uncertain complaint (ABSTAIN)",
        "subtitle": "No usable complaint and no usable vital sign",
        "expected": "ABSTAIN: CANNOT ASSESS — SEND TO NURSE NOW",
        "teaching_point": "The system never forces a triage level when the form has no usable clinical information and at most one usable vital sign. The nurse decides.",
        "patient": {
            "visit_id": "DEMO-ABSTAIN-04", "age_years": 45, "age_months": None, "sex": "M", "pregnant": None,
            "arrival_mode": "walk-in", "bp_systolic": None, "bp_diastolic": None, "pulse_bpm": None,
            "temp_c": None, "spo2_pct": None,
            "chief_complaint": "patient not able to explain", "known_conditions": "", "current_medications": "",
        },
    },
]

# Seed cases for the live dashboard and queue. All are synthetic.
# post = optional nurse action applied after the real AI assessment is stored.
SEED_CASES = [
    {
        "visit_id": "OPD-SEED001", "age_years": 68, "sex": "F", "arrival_mode": "brought by family",
        "bp_systolic": 76, "bp_diastolic": 48, "pulse_bpm": 132, "temp_c": 37.4, "spo2_pct": 84,
        "chief_complaint": "2 din se halki kamzori aur khansi hai, aaj thoda sa saans phool rahi hai",
        "known_conditions": "BP; thyroid", "current_medications": "Amlochand 5",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED002", "age_years": 56, "sex": "M", "arrival_mode": "ambulance-referred",
        "bp_systolic": 148, "bp_diastolic": 94, "pulse_bpm": 102, "temp_c": 36.8, "spo2_pct": 95,
        "chief_complaint": "severe chest pain for 45 minutes, spreading to left arm, sweating a lot",
        "known_conditions": "diabetes; BP", "current_medications": "metformin 500; Amlochand 5",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED003", "age_years": 72, "sex": "M", "arrival_mode": "brought by family",
        "bp_systolic": 176, "bp_diastolic": 98, "pulse_bpm": 92, "temp_c": 36.9, "spo2_pct": 96,
        "chief_complaint": "suddenly right side arm and leg weak, mouth tilted, slurred speech since 1 hour",
        "known_conditions": "BP", "current_medications": "telmisartan 40",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED004", "age_years": 27, "sex": "F", "pregnant": "Y", "arrival_mode": "brought by family",
        "bp_systolic": 166, "bp_diastolic": 112, "pulse_bpm": 96, "temp_c": 36.8, "spo2_pct": 98,
        "chief_complaint": "8 months pregnant, severe headache and blurred vision, swelling of face and feet",
        "known_conditions": "pregnancy", "current_medications": "iron and folic acid",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED005", "age_years": 22, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": 116, "bp_diastolic": 74, "pulse_bpm": 98, "temp_c": 39.2, "spo2_pct": 97,
        "chief_complaint": "4 din se tez bukhar hai, gums se bleeding ho rahi hai, pet dard aur ulti",
        "known_conditions": "", "current_medications": "paracetamol",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED006", "age_years": 34, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": 126, "bp_diastolic": 80, "pulse_bpm": 84, "temp_c": 36.7, "spo2_pct": 99,
        "chief_complaint": "slipped and fell from stairs, right leg bent, cannot stand, severe pain",
        "known_conditions": "", "current_medications": "",
        "post": {"action": "confirm", "note": "Orthopaedic referral confirmed; analgesia given."},
    },
    {
        "visit_id": "OPD-SEED007", "age_years": 3, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": None, "bp_diastolic": None, "pulse_bpm": 118, "temp_c": 38.6, "spo2_pct": 95,
        "chief_complaint": "bachche ko 3 din se bukhar aur khansi hai, saans phool rahi hai, doodh nahi pee raha",
        "known_conditions": "", "current_medications": "paracetamol syrup",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED008", "age_years": 25, "sex": "F", "pregnant": "N", "arrival_mode": "walk-in",
        "bp_systolic": 110, "bp_diastolic": 70, "pulse_bpm": 80, "temp_c": 38.1, "spo2_pct": 99,
        "chief_complaint": "3 din se bukhar hai aur badan dard, koi dawa nahi li",
        "known_conditions": "", "current_medications": "",
        "post": {"action": "confirm", "note": "Confirmed. Oral paracetamol advised and review in 48 hours."},
    },
    {
        "visit_id": "OPD-SEED009", "age_years": 41, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": 124, "bp_diastolic": 78, "pulse_bpm": 76, "temp_c": 36.6, "spo2_pct": 98,
        "chief_complaint": "daant mein 5 din se dard hai, khana nahi kha pa raha, raat ko neend nahi aati",
        "known_conditions": "", "current_medications": "ibuprofen",
        "post": {"action": "override", "level": 3, "department": "Dental", "reason": "Severe dental pain with trismus and poor oral intake. Upgraded to urgent for same-session dental review."},
    },
    {
        "visit_id": "OPD-SEED010", "age_years": 62, "sex": "F", "arrival_mode": "walk-in",
        "bp_systolic": 132, "bp_diastolic": 82, "pulse_bpm": 78, "temp_c": 36.6, "spo2_pct": 98,
        "chief_complaint": "BP aur sugar ki dawai khatam ho gayi hai, refill chahiye, koi nayi taklif nahi",
        "known_conditions": "diabetes; BP", "current_medications": "metformin; Amlochand 5",
        "post": {"action": "confirm", "note": "Refill confirmed. Routine follow-up."},
    },
    {
        "visit_id": "OPD-SEED011", "age_years": 2, "age_months": 24, "sex": "F", "arrival_mode": "walk-in",
        "bp_systolic": None, "bp_diastolic": None, "pulse_bpm": 112, "temp_c": 37.2, "spo2_pct": 98,
        "chief_complaint": "bachche ko 2 din se dast aur ulti ho rahe hain, thoda sust hai, paani pee raha hai",
        "known_conditions": "", "current_medications": "",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED012", "age_years": 19, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": 118, "bp_diastolic": 76, "pulse_bpm": 80, "temp_c": 36.8, "spo2_pct": 98,
        "chief_complaint": "15 din se khujli hai, raat ko badh jati hai, ungliyon ke beech chhale nikal aaye",
        "known_conditions": "", "current_medications": "",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED013", "age_years": 35, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": 120, "bp_diastolic": 80, "pulse_bpm": 88, "temp_c": 36.8, "spo2_pct": 98,
        "chief_complaint": "saanp ne khet mein pair mein kaat liya, 1 ghanta pehle, abhi thoda dard hai",
        "known_conditions": "", "current_medications": "",
        "post": None,
    },
    {
        "visit_id": "OPD-SEED014", "age_years": 46, "sex": "M", "arrival_mode": "walk-in",
        "bp_systolic": None, "bp_diastolic": None, "pulse_bpm": None, "temp_c": None, "spo2_pct": None,
        "chief_complaint": "patient not able to explain",
        "known_conditions": "", "current_medications": "",
        "post": {"action": "escalate", "reason": "Cannot assess: patient unable to give history. Sent to nurse for manual assessment."},
    },
]

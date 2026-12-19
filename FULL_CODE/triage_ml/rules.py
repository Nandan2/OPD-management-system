"""Deterministic, hard-coded safety rules for TRIAGE AI.

These rules implement the recorded-vital escalation layer from the hackathon
triage primer (sections 7 and 8). They are deliberately separate from the ML
models. A hard-coded emergency rule can raise urgency, but it can never lower it.

SIMPLIFIED FOR THE HACKATHON. NOT FOR CLINICAL USE.
"""
from __future__ import annotations

import math
import re
from typing import Any

import pandas as pd

TRIAGE_LEVEL_NAMES = {
    1: "Resuscitation",
    2: "Emergency",
    3: "Urgent",
    4: "Less Urgent",
    5: "Non-Urgent",
}
TRIAGE_LEVEL_TARGETS = {
    1: "Immediately",
    2: "Within 10-15 minutes",
    3: "Within 30-60 minutes",
    4: "Within 2 hours",
    5: "Routine queue",
}

DEPARTMENTS = [
    "General Medicine", "Paediatrics", "Obstetrics & Gynaecology", "General Surgery",
    "Orthopaedics", "ENT", "Ophthalmology", "Dermatology", "Psychiatry", "Dental",
    "Cardiology", "Pulmonology/Chest & TB", "Emergency/Casualty",
]

RED_FLAG_CODES = [
    "RF_CHEST_PAIN_CARDIAC", "RF_STROKE_SIGNS", "RF_RESP_DISTRESS", "RF_ALTERED_SENSORIUM",
    "RF_SEIZURE", "RF_SEVERE_BLEEDING", "RF_PREGNANCY_BLEEDING", "RF_ECLAMPSIA_SIGNS",
    "RF_REDUCED_FETAL_MOVEMENT", "RF_POISONING", "RF_SNAKEBITE", "RF_SCORPION_STING",
    "RF_SEVERE_DEHYDRATION", "RF_HIGH_FEVER_INFANT", "RF_CHILD_DANGER_SIGNS", "RF_SEPSIS_SIGNS",
    "RF_MENINGITIS_SIGNS", "RF_DENGUE_WARNING", "RF_SUICIDAL", "RF_ACUTE_PSYCHOSIS_AGITATION",
    "RF_TRAUMA_MAJOR", "RF_ANAPHYLAXIS", "RF_DKA_SIGNS", "RF_HYPOGLYCAEMIA", "RF_HEAT_STROKE",
    "RF_ACUTE_ABDOMEN", "RF_THUNDERCLAP_HEADACHE", "RF_TESTICULAR_TORSION", "RF_EYE_EMERGENCY",
    "RF_BURNS_MAJOR",
]

RED_FLAG_LABELS = {
    "RF_CHEST_PAIN_CARDIAC": "Possible cardiac chest pain",
    "RF_STROKE_SIGNS": "Stroke signs (FAST)",
    "RF_RESP_DISTRESS": "Severe respiratory distress",
    "RF_ALTERED_SENSORIUM": "Altered sensorium",
    "RF_SEIZURE": "Active or recent seizure",
    "RF_SEVERE_BLEEDING": "Severe bleeding",
    "RF_PREGNANCY_BLEEDING": "Bleeding in pregnancy / after delivery",
    "RF_ECLAMPSIA_SIGNS": "Eclampsia warning signs",
    "RF_REDUCED_FETAL_MOVEMENT": "Reduced fetal movement",
    "RF_POISONING": "Poisoning / overdose",
    "RF_SNAKEBITE": "Snakebite",
    "RF_SCORPION_STING": "Scorpion sting",
    "RF_SEVERE_DEHYDRATION": "Severe dehydration",
    "RF_HIGH_FEVER_INFANT": "Fever in infant under 3 months",
    "RF_CHILD_DANGER_SIGNS": "Child danger signs",
    "RF_SEPSIS_SIGNS": "Possible sepsis",
    "RF_MENINGITIS_SIGNS": "Possible meningitis / encephalitis",
    "RF_DENGUE_WARNING": "Dengue warning signs",
    "RF_SUICIDAL": "Suicidal thoughts / self-harm",
    "RF_ACUTE_PSYCHOSIS_AGITATION": "Acute psychosis / agitation",
    "RF_TRAUMA_MAJOR": "Major trauma",
    "RF_ANAPHYLAXIS": "Anaphylaxis / severe allergy",
    "RF_DKA_SIGNS": "Possible diabetic ketoacidosis",
    "RF_HYPOGLYCAEMIA": "Possible hypoglycaemia",
    "RF_HEAT_STROKE": "Possible heat stroke",
    "RF_ACUTE_ABDOMEN": "Acute abdomen",
    "RF_THUNDERCLAP_HEADACHE": "Thunderclap headache",
    "RF_TESTICULAR_TORSION": "Possible testicular torsion",
    "RF_EYE_EMERGENCY": "Eye emergency",
    "RF_BURNS_MAJOR": "Major burns",
}

# Complaints that carry no usable clinical information (primer section 7).
UNINFORMATIVE_COMPLAINTS = {
    "", "-", "--", "---", ".", "..", "...", "....", "?", "??", "???", "na", "nan", "n/a",
    "opd", "opd ticket", "same", "check", "xx", "xxx", "asdf", "dikhana hai",
    "dr ko dikhana hai", "doctor ko dikhana hai", "doctor se milna hai",
    "pt lang not understood", "patient not able to explain", "language not understood",
}
_PUNCT_ONLY = re.compile(r"^[\W_]+$", re.UNICODE)
_MISSING = {"", "nan", "none", "null", "<na>"}


def _num(value: Any) -> float | None:
    """Convert a value to float; return None for missing, non-numeric or non-finite input."""
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(value, str):
        s = value.strip().lower()
        if s in _MISSING:
            return None
        try:
            value = float(s)
        except ValueError:
            return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def normalize_complaint(text: Any) -> str:
    """Lower-case, collapse whitespace and normalise unicode complaint text."""
    if text is None:
        return ""
    try:
        if pd.isna(text):
            return ""
    except (TypeError, ValueError):
        pass
    s = str(text).replace("\u200b", " ").replace("\ufeff", " ")
    s = re.sub(r"\s+", " ", s).strip().lower()
    return s


def is_uninformative_complaint(text: Any) -> bool:
    low = normalize_complaint(text)
    if low in UNINFORMATIVE_COMPLAINTS:
        return True
    return bool(low) and bool(_PUNCT_ONLY.match(low))


def get_age_years(row: Any) -> float:
    """Age in years, using age_months for children where present."""
    get = row.get if hasattr(row, "get") else lambda k, d=None: d
    months = _num(get("age_months"))
    if months is not None and months >= 0:
        return months / 12.0
    years = _num(get("age_years"))
    return max(0.0, years) if years is not None else 30.0


def get_age_months(row: Any) -> float:
    return get_age_years(row) * 12.0


def clean_vitals(record: Any) -> dict[str, Any]:
    """Decide which recorded vitals are believable. Never invent a value.

    Returns cleaned values (None when missing or implausible), warnings, and the
    number of usable vital-sign groups. This is the same logic for the batch
    pipeline and the live API.
    """
    get = record.get if hasattr(record, "get") else lambda k, d=None: d
    warnings: list[dict[str, str]] = []

    s_raw = _num(get("bp_systolic"))
    d_raw = _num(get("bp_diastolic"))
    sbp = dbp = None
    if s_raw is None and d_raw is None:
        warnings.append({"field": "bp", "message": "Blood pressure not recorded."})
    elif s_raw is None or d_raw is None:
        warnings.append({"field": "bp", "message": "Incomplete blood pressure: both values are needed."})
        # A lone systolic or diastolic value can still inform single-sided safety rules without conflating the two.
        if s_raw is not None:
            if 50 <= s_raw <= 260:
                sbp = s_raw
            elif s_raw != 0:
                warnings.append({"field": "bp_systolic", "message": f"Systolic BP {s_raw:g} is not believable; ignored."})
        elif d_raw is not None:
            if 20 <= d_raw <= 160:
                dbp = d_raw
            elif d_raw != 0:
                warnings.append({"field": "bp_diastolic", "message": f"Diastolic BP {d_raw:g} is not believable; ignored."})
    else:
        # 0/0 means not measured, not cardiac arrest in this dataset.
        if s_raw == 0 and d_raw == 0:
            warnings.append({"field": "bp", "message": "BP 0/0 means not measured; ignored."})
        else:
            s, d = s_raw, d_raw
            if s < d:
                s, d = d, s
                warnings.append({"field": "bp", "message": "Systolic and diastolic values were swapped."})
            if 50 <= s <= 260:
                sbp = s
            else:
                warnings.append({"field": "bp_systolic", "message": f"Systolic BP {s_raw:g} is not believable; ignored."})
            if 20 <= d <= 160:
                dbp = d
            else:
                warnings.append({"field": "bp_diastolic", "message": f"Diastolic BP {d_raw:g} is not believable; ignored."})

    hr_raw = _num(get("pulse_bpm"))
    hr = None
    if hr_raw is None:
        warnings.append({"field": "pulse_bpm", "message": "Pulse not recorded."})
    elif 25 <= hr_raw <= 250:
        hr = hr_raw
    else:
        warnings.append({"field": "pulse_bpm", "message": f"Pulse {hr_raw:g}/min is outside the possible range (25-250); ignored."})

    temp_raw = _num(get("temp_c"))
    temp = None
    if temp_raw is None:
        warnings.append({"field": "temp_c", "message": "Temperature not recorded."})
    elif 86 <= temp_raw <= 113:
        temp = (temp_raw - 32.0) * 5.0 / 9.0
        warnings.append({"field": "temp_c", "message": f"Temperature {temp_raw:g} looks like Fahrenheit; converted to {temp:.1f} C."})
    elif 30 <= temp_raw <= 45:
        temp = temp_raw
    else:
        warnings.append({"field": "temp_c", "message": f"Temperature {temp_raw:g} C is not believable; ignored."})

    spo2_raw = _num(get("spo2_pct"))
    spo2 = None
    if spo2_raw is None:
        warnings.append({"field": "spo2_pct", "message": "SpO2 not recorded."})
    elif 50 <= spo2_raw <= 100:
        spo2 = spo2_raw
    else:
        warnings.append({"field": "spo2_pct", "message": f"SpO2 {spo2_raw:g}% is outside the possible range (50-100); ignored."})

    usable_bp = 1 if (sbp is not None and dbp is not None) else 0
    usable = usable_bp + int(hr is not None) + int(temp is not None) + int(spo2 is not None)
    return {
        "sbp": sbp, "dbp": dbp, "hr": hr, "temp": temp, "spo2": spo2,
        "raw_sbp": s_raw, "raw_dbp": d_raw, "raw_hr": hr_raw, "raw_temp": temp_raw, "raw_spo2": spo2_raw,
        "usable_vitals": usable,
        "warnings": warnings,
    }


def assessability(record: Any, vitals: dict[str, Any] | None = None) -> dict[str, Any]:
    """Primer section 7: uninformative complaint AND at most one usable vital -> ABSTAIN."""
    v = vitals or clean_vitals(record)
    complaint = normalize_complaint(record.get("chief_complaint") if hasattr(record, "get") else "")
    uninformative = is_uninformative_complaint(complaint)
    abstain = uninformative and v["usable_vitals"] <= 1
    reason = ""
    if abstain:
        reason = (
            "Complaint has no usable clinical information and "
            f"{v['usable_vitals']} usable vital-sign group(s) were recorded (primer section 7)."
        )
    return {"assessable": not abstain, "abstain": abstain, "uninformative_complaint": uninformative, "reason": reason}


# Severe breathing difficulty phrases (used only for the SpO2 < 90 + distress rule).
_SEVERE_RESP_RE = re.compile(
    r"(saans\s+(bilkul\s+)?(nahi|nai|nahin)|saans\s+lene\s+mein\s+bahut|bol\s+nahi\s+pa|"
    r"cannot\s+(breathe|speak)|not\s+breathing|gasping|chest\s+indrawing|pasli\s+chal|"
    r"saans\s+phool\s+rahi\s+hai.*(hont|blue|neel)|hont\s+(neele|blue)|blue\s+lips|"
    r"moochu\s+thinaral|shash\s+nite\s+khub|saans\s+ukhad|respiratory\s+distress)",
    re.IGNORECASE,
)


def _hr_danger(hr: float, age: float) -> tuple[bool, str]:
    if age < 0.25:
        return hr > 180, "Heart rate > 180/min in an infant under 3 months"
    if age < 3:
        return hr > 160, "Heart rate > 160/min in a child aged 3 months to under 3 years"
    if age < 8:
        return hr > 140, "Heart rate > 140/min in a child aged 3 to under 8 years"
    if age < 16:
        return (hr > 120 or hr <= 40), "Heart rate > 120/min or <= 40/min at age 8 to under 16 years"
    return (hr >= 131 or hr <= 40), "Heart rate >= 131/min or <= 40/min at age 16 years or older"


def vital_rule_override(record: Any, vitals: dict[str, Any] | None = None) -> dict[str, Any]:
    """Apply the mandatory recorded-vital escalation layer.

    Returns the override level (1, 2, 3, 4 or None), with each trigger explained.
    Level 1 and Level 2 are emergency overrides. Level 3 (amber) and Level 4
    (infant floor) can also raise a lower-acuity ML prediction.
    """
    v = vitals or clean_vitals(record)
    age = get_age_years(record)
    age_months = get_age_months(record)
    sbp, dbp, hr, temp, spo2 = v["sbp"], v["dbp"], v["hr"], v["temp"], v["spo2"]
    get = record.get if hasattr(record, "get") else lambda k, d=None: d
    pregnant = str(get("pregnant") or "").strip().upper() == "Y"
    complaint = normalize_complaint(get("chief_complaint"))
    triggers: list[dict[str, Any]] = []

    def add(level: int, code: str, rule: str, value: str) -> None:
        triggers.append({"level": level, "code": code, "rule": rule, "value": value, "source": "vital_rule"})

    # ----- Level 1: resuscitation / immediate life-saving intervention -----
    if spo2 is not None and spo2 < 85:
        add(1, "VITAL_SPO2_LT_85", "SpO2 below 85% at any age", f"SpO2 {spo2:g}%")
    if sbp is not None:
        if age >= 10:
            if sbp < 80:
                add(1, "VITAL_SBP_SHOCK_ADULT", "Systolic BP below 80 mmHg at age 10 years or older", f"Systolic BP {sbp:g} mmHg")
        else:
            if age_months < 1:
                pals = 60
            elif age_months < 12:
                pals = 70
            else:
                pals = 70 + 2 * age
            if sbp < pals:
                add(1, "VITAL_SBP_SHOCK_CHILD", "Systolic BP below the PALS hypotension limit for a child under 10", f"Systolic BP {sbp:g} mmHg (limit {pals:g})")
    if hr is not None and age < 8 and hr < 60:
        add(1, "VITAL_BRADY_CHILD", "Heart rate below 60/min in a child under 8 years", f"Heart rate {hr:g}/min")
    if spo2 is not None and spo2 < 90 and _SEVERE_RESP_RE.search(complaint):
        add(1, "VITAL_SPO2_LT_90_DISTRESS", "SpO2 below 90% together with severe respiratory distress", f"SpO2 {spo2:g}% with distress complaint")

    # ----- Level 2: danger-zone vital signs -----
    if spo2 is not None and spo2 < 92:
        add(2, "VITAL_SPO2_LT_92", "SpO2 below 92% at any age", f"SpO2 {spo2:g}%")
    if temp is not None and temp <= 35.0:
        add(2, "VITAL_HYPOTHERMIA", "Temperature 35.0 C or lower at any age", f"Temperature {temp:.1f} C")
    if hr is not None:
        danger, rule = _hr_danger(hr, age)
        if danger:
            add(2, "VITAL_HR_DANGER", rule, f"Heart rate {hr:g}/min at age {age:g} years")
    if sbp is not None:
        if age >= 10 and sbp <= 90:
            add(2, "VITAL_SBP_LOW", "Systolic BP 90 mmHg or lower at age 10 years or older", f"Systolic BP {sbp:g} mmHg")
        if age >= 16 and sbp >= 220:
            add(2, "VITAL_SBP_CRISIS", "Systolic BP 220 mmHg or higher at age 16 years or older", f"Systolic BP {sbp:g} mmHg")
    if pregnant:
        if sbp is not None and sbp >= 160:
            add(2, "VITAL_PREG_SBP_CRITICAL", "Pregnant with systolic BP 160 mmHg or higher", f"Systolic BP {sbp:g} mmHg")
        if dbp is not None and dbp >= 110:
            add(2, "VITAL_PREG_DBP_CRITICAL", "Pregnant with diastolic BP 110 mmHg or higher", f"Diastolic BP {dbp:g} mmHg")
    if age_months < 3 and temp is not None:
        if temp >= 38.0:
            add(2, "VITAL_INFANT_FEVER", "Infant under 3 months with temperature 38.0 C or higher", f"Temperature {temp:.1f} C")
        if temp < 36.0:
            add(2, "VITAL_INFANT_HYPOTHERMIA", "Infant under 3 months with temperature below 36.0 C", f"Temperature {temp:.1f} C")

    # ----- Level 3: amber vital signs -----
    if spo2 is not None and 92 <= spo2 <= 93:
        add(3, "VITAL_SPO2_AMBER", "SpO2 92-93%", f"SpO2 {spo2:g}%")
    if temp is not None and age_months >= 3 and temp >= 39.1:
        add(3, "VITAL_FEVER_AMBER", "Temperature 39.1 C or higher at age 3 months or older", f"Temperature {temp:.1f} C")
    if hr is not None and age >= 16 and 111 <= hr <= 130:
        add(3, "VITAL_HR_AMBER", "Heart rate 111-130/min at age 16 years or older", f"Heart rate {hr:g}/min")
    if pregnant:
        if sbp is not None and 140 <= sbp <= 159:
            add(3, "VITAL_PREG_SBP_AMBER", "Pregnant with systolic BP 140-159 mmHg", f"Systolic BP {sbp:g} mmHg")
        if dbp is not None and 90 <= dbp <= 109:
            add(3, "VITAL_PREG_DBP_AMBER", "Pregnant with diastolic BP 90-109 mmHg", f"Diastolic BP {dbp:g} mmHg")
    if age_months < 3:
        # Infants under 3 months are never level 5, even with a minor illness.
        add(4, "VITAL_INFANT_FLOOR", "Infants under 3 months are never level 5", f"Age {age_months:.1f} months")

    override_level = min((t["level"] for t in triggers), default=None)
    emergency = override_level is not None and override_level <= 2
    return {
        "override_level": override_level,
        "override_active": override_level is not None,
        "emergency_override": emergency,
        "triggers": sorted(triggers, key=lambda t: (t["level"], t["code"])),
        "override_label": TRIAGE_LEVEL_NAMES.get(override_level) if override_level else None,
    }


# ---------------------------------------------------------------------------
# Complaint-based red-flag safety rules. These are high-precision phrases that
# must escalate even if the ML model is uncertain. They are combined with the
# ML red-flag predictions by union.
# ---------------------------------------------------------------------------
_RF_RULES: dict[str, list[str]] = {
    "RF_CHEST_PAIN_CARDIAC": [
        r"\bchest\s*(pain|pressure|heaviness|tightness|discomfort)\b",
        r"\b(seene|seena|chhati|chati|chaati|nenju|nenjil|buke)\s*(mein|me|mein|noppi|vali|byatha|dard|jakdan)",
        r"\b(heart\s*attack|angina|cardiac\s*chest)\b",
        r"सीने\s*में\s*(दर्द|जकड़न|भारीपन)",
    ],
    "RF_STROKE_SIGNS": [
        r"\b(face\s*droop|mouth\s*(tilted|deviated)|slurred\s*speech|can(not|'t)\s*speak|one\s*side\s*(weak|numb|paralys)|"
        r"ek\s*(side|taraf).*(haath|pair|kamzor)|(haath|pair).*(kaam\s*nahi|jaan\s*nahi)|lakwa|paralysis)\b",
        r"(मुँह|मुंह)\s*टेढ़ा|बोल\s*नहीं\s*पा",
    ],
    "RF_RESP_DISTRESS": [
        r"(saans\s*(bahut\s*)?(phool|fail|ukhad)|saans\s+(nahi|nai|nahin)\s*(le|aa)|bol\s+nahi\s+pa|"
        r"cannot\s+(breathe|speak)|not\s+breathing|gasping|seeti\s+ki\s+awaaz|pasli\s+chal|chest\s+indrawing|"
        r"hont\s+(neele|blue)|blue\s+lips|moochu\s+thinaral|shash\s+nite\s+khub|saans\s+lene\s+mein\s+(bahut\s+)?taklif.*(hont|neel|bol|khade|let)|"
        r"(choking|choked)\s+on)",
    ],
    "RF_ALTERED_SENSORIUM": [
        r"\b(unconscious|unresponsive|not\s+responding|behosh|hosh\s*(nahi|mein\s+nahi)|not\s+recogni[sz]ing|"
        r"pehchaan\s+nahi|kisi\s+ko\s+pehchaan|confused|disoriented|drowsy|sleepy\s+after\s+(a\s+)?fit|"
        r"ajeeb\s+baatein|ulta\s+seedha\s+bol|bakwas|bakbak)\b",
        r"(बेहोश|होश\s*नहीं|बहकी)",
    ],
    "RF_SEIZURE": [
        r"\b(fits?|seizure|convuls\w*|jhatke|daura|mirgi|febrile\s+seizure)\b",
        r"(झटके|दौरा|मिर्गी)",
    ],
    "RF_SEVERE_BLEEDING": [
        r"\b(vomiting\s+blood|blood\s+in\s+vomit|khoon\s+ki\s+ulti|khoon\s+aa\s+raha|khoon\s+ruk\s+nahi|"
        r"black\s*(tarry\s*)?stool|kaali\s+tatti|bleeding\s+not\s+stop|coughing\s+(up\s+)?(a\s+lot\s+of\s+)?blood|"
        r"bohot\s+khoon|bahut\s+khoon|nraya\s+ratham|blood\s+won'?t\s+stop)\b",
        r"बहुत\s*खून|खून\s*रुक\s*नहीं",
    ],
    "RF_PREGNANCY_BLEEDING": [
        r"((pregnan|garbh|pet\s+se|maasam|mahine\s+ki\s+pregnancy).*(bleed|khoon|blood)|"
        r"(bleed|khoon|blood).*(pregnan|garbh|pet\s+se|pregnancy|delivery|prasav))",
    ],
    "RF_ECLAMPSIA_SIGNS": [
        r"((pregnan|garbh|delivery|prasav|mahine\s+ki|pet\s+se).*(headache|sar\s+(dard|bhaari|phat)|blurr|dhundhla|"
        r"aankhon\s+se\s+saaf\s+nahi|swelling|sooj|sujan|fits|jhatke|ulti|upper\s+abdominal|pet\s+ke\s+upar)|"
        r"(headache|blurr\w*|swelling\s+of\s+face|face\s+and\s+(feet|hands)\s+swelling).*(pregnan|garbh|mahine\s+ki|pet\s+se))",
    ],
    "RF_REDUCED_FETAL_MOVEMENT": [
        r"\b((baby|bachch?a|fetal|foetal)\s*(movement|kick|hil|move|asai|halat).*(less|kam|na|nahi|nai|absent|reduc)|"
        r"(less|reduced|absent|no)\s*(baby|fetal|foetal)\s*movements?)\b",
        r"(bachcha|bacha)\s+(hil|move)\s+(nai|nahi|na)|pet\s+mein\s+bachcha\s+(hil|move)\s+(nai|nahi|na)",
    ],
    "RF_POISONING": [
        r"\b(poison\w*|pesticide|insecticide|zeher|keetnashak|keede\s+maarne|kerosene|mitti\s+ka\s+tel|rat\s+poison|"
        r"overdose|(drank|consumed|kha\s*li|kha\s+liya|pee\s+li|pee\s+liya|khaya).*(tablets?|goliyan|goli|dawai|pills?|phosphate))\b",
        r"(ज़हर|कीटनाशक|जहर)",
    ],
    "RF_SNAKEBITE": [r"\b(snake\s*bite|snake\s+bit|saanp|saap|paamu|paambu|shaap|shaape|snake)\b", r"(साँप|सांप)"],
    "RF_SCORPION_STING": [r"\b(scorpion|bichhu|bichhoo|vinchu|बिच्छू)\b"],
    "RF_SUICIDAL": [
        r"\b(suicid\w*|end(ing)?\s+(my\s+)?life|kill\s+myself|self[-\s]?harm|marne\s+ka|marne\s+ke|jeena\s+nahi|"
        r"does\s+not\s+want\s+to\s+live|not\s+want\s+to\s+live|मरने)\b",
    ],
    "RF_ANAPHYLAXIS": [
        r"\b(anaphyla\w*|(lips?|tongue|face|hont|jeebh|muh|moonh).*(swollen|sooj|sooj\s+gaye|sooj\s+gayi)|"
        r"(swollen|sooj).*(lips?|tongue|face|hont|jeebh)|throat\s+(closing|tight)|gala\s+band|"
        r"pitti\s+uchh?li|laal\s+chakatte.*(gir|saans|breath)|hives.*(breath|swallow|gir))\b",
    ],
    "RF_TRAUMA_MAJOR": [
        r"\b((road\s+accident|accident|hit\s+by\s+(a\s+)?(truck|bus|car|bike|vehicle)|motorcycle\s+se\s+gir|bike\s+se\s+gir|"
        r"thrown\s+off|fell\s+from\s+(roof|tree|height|first\s+floor|terrace)|chhat\s+se\s+gir|ped\s+se\s+gir|"
        r"tree\s+se\s+gir|sar\s+mein\s+chot|head\s+injur|head\s+injury|chot\s+lagi.*(behosh|ulti|yaad\s+nahi))\b)",
    ],
    "RF_DKA_SIGNS": [
        r"\b((sugar|diabet\w*|dka).*(vomit|ulti|pet\s+dard|abdominal\s+pain|tez\s+saans|deep\s+fast\s+breath|drowsy|sans\s+phool|saans\s+tez|bahut\s+tez)|"
        r"(vomit|ulti|pet\s+dard|abdominal\s+pain|tez\s+saans).*(sugar\s+(bhot|bahut|very\s+high)|diabet\w*))\b",
    ],
    "RF_HYPOGLYCAEMIA": [
        r"\b((insulin|sugar\s+ki\s+goli|sugar\s+tablet|diabet\w*).*(kaanp|shak|sweat|pasina|confus|odd\s+behav|behosh|chakkar|ghabrahat)|"
        r"(sugar\s+(low|kam\s+ho\s+gayi|kam\s+lagti)|hypogly\w*).*(kaanp|shak|sweat|pasina|confus|behosh|chakkar)|"
        r"(kaanp|shak|sweat|pasina).*(sugar\s+(low|kam)|insulin|diabet\w*)|khana\s+nahi\s+khaya.*sugar\s+ki\s+goli)\b",
    ],
    "RF_HEAT_STROKE": [
        r"\b((dhoop|garmi|heat|sun)\s*(mein|me|main)?.*(kaam|working|field|exposure).*(behosh|confus|ajeeb\s+baatein|gir|faint|not\s+recogni|ulti|chakkar)|"
        r"(heat\s*stroke|loo\s+lag|garmi\s+se\s+behosh))\b",
    ],
    "RF_ACUTE_ABDOMEN": [
        r"\b((severe|bahut\s+tez|bhot\s+tez|intense)\s*(abdominal|pet|tummy|vayiru).*(dard|pain).*(hard|distend|stuck|hernia|no\s+stool|gas\s+nahi|kallu\s+maadhiri)|"
        r"hernia\s*(andar\s+nahi|stuck|incarcerat)|(anda|andkosh|testicular).*(ghante|hours).*(achanak|sudden).*(tez\s+dard|severe\s+pain)|"
        r"(period\s+miss|no\s+periods?|missed\s+period).*(one\s+side|ek\s+taraf|one[-\s]sided).*(severe|bahut\s+tez|tez)\s*(pain|dard))\b",
    ],
    "RF_THUNDERCLAP_HEADACHE": [
        r"\b((sudden|achanak|hothat|thunderclap|worst[-\s]ever|worst\s+headache).*(severe\s+headache|sar\s+(mein\s+)?(bahut\s+)?(tez\s+)?dard|sar\s+phat|matha\s+bhishon|headache)|"
        r"(sar\s+phat|sar\s+phat\s+raha|matha\s+bhishon).*(achanak|hothat|sudden|ghante|hour)|"
        r"(sudden|achanak|hothat).*(sar\s+phat|sar\s+phat\s+raha|matha\s+bhishon))\b",
    ],
    "RF_TESTICULAR_TORSION": [
        r"\b((andkosh|testic\w*|testicle|scrotum|anda).*(achanak|sudden|abhi|ghante|hours).*(tez\s+dard|bahut\s+tez|severe\s+pain|dard)|"
        r"(sudden|achanak).*(severe\s+)?(testicular|scrotal|andkosh).*(pain|dard))\b",
    ],
    "RF_EYE_EMERGENCY": [
        r"\b((aankh|eye|chokh|kan).*(chuna|chemical|acid|tezaab|lime|sudden\s+loss\s+of\s+vision|achanak\s+(dikhna\s+band|andha)|vision\s+loss)|"
        r"(chuna|chemical|acid|lime).*(aankh|eye|chokh))\b",
    ],
    "RF_BURNS_MAJOR": [
        r"\b((face|chest|chhati|seena).*(burnt|burn|jal\s+gaye|jal\s+gayi)|"
        r"(burnt|burn|jal\s+gaye|jal\s+gayi).*(face|chest|saans|breath)|"
        r"(badi\s+bachchi|bachchi|bacch?a|adult|patient)?.*(bht|bahut|bohot|extensive|major|large).*(jal\s+gaye|jal\s+gayi|burnt|burns?))\b",
    ],
}
_RF_COMPILED = {code: [re.compile(p, re.IGNORECASE) for p in pats] for code, pats in _RF_RULES.items()}


def rule_red_flags(record: Any, vitals: dict[str, Any] | None = None) -> list[str]:
    """High-precision red-flag rules from complaint text and recorded vitals."""
    v = vitals or clean_vitals(record)
    get = record.get if hasattr(record, "get") else lambda k, d=None: d
    text = normalize_complaint(get("chief_complaint"))
    flags = []
    if text:
        for code, pats in _RF_COMPILED.items():
            if any(p.search(text) for p in pats):
                flags.append(code)
    # Recorded high fever in an infant under 3 months.
    if get_age_months(record) < 3 and v["temp"] is not None and v["temp"] >= 38.0:
        flags.append("RF_HIGH_FEVER_INFANT")
    return sorted(set(flags))


def apply_level_safety(ml_level: int, override: dict[str, Any], red_flags: list[str]) -> tuple[int | None, list[str]]:
    """Return the final level after hard safety rules, with reasons.

    Any red flag or vital emergency override forces at least level 2. A level-1
    vital override is never lowered. ABSTAIN is handled before this function.
    """
    reasons: list[str] = []
    level = int(ml_level)
    trig_level = override.get("override_level")
    if trig_level is not None and trig_level < level:
        level = int(trig_level)
        reasons.append(f"Vital rule floor: level {trig_level}")
    if red_flags and level > 2:
        level = 2
        reasons.append("Red flag present: enforced minimum level 2")
    if override.get("emergency_override") and level > 2:
        level = 2
        reasons.append("Emergency vital override: enforced maximum level 2")
    return level, reasons

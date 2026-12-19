"""Multilingual clinical intake field extraction for AI Voice Intake.

Parses natural speech transcripts in English, Hindi (Devanagari or Hinglish),
and mixed regional speech (Telugu/Tamil/Marathi terms) into the OPD intake
schema. Works completely offline via deterministic rules/patterns with an
optional OpenAI enhancement when OPENAI_API_KEY is configured.
"""
from __future__ import annotations

import json
import os
import re
from typing import Any

from triage_ml.rules import (
    RED_FLAG_LABELS,
    assessability,
    clean_vitals,
    normalize_complaint,
    rule_red_flags,
    vital_rule_override,
)

from .sarvam_client import extract_intake_sarvam_llm, resolve_sarvam_key

_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

_NOISE_ONLY_RE = re.compile(r"^(?:[\W_]*(?:uh+|um+|hmm+|err+|ah+|ok|okay|hello|hi)?[\W_]*)+$", re.IGNORECASE)

# ---------------------------------------------------------------------------
# Multilingual clinical phrase normalisation (Hinglish / Hindi / regional -> English)
# Keeps original symptom meaning while producing clean clinical notes.
# ---------------------------------------------------------------------------
_SYMPTOM_GLOSSARY: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?:chhati|chati|chaati|seene|seena|nenju|nenjil|buke)\s*(?:mein|me|main)?\s*(?:bahut\s+|tez\s+)?(?:dard|jakdan|bharipan|noppi|vali|byatha)|सीने\s*में\s*(?:दर्द|जकड़न|भारीपन)", re.IGNORECASE), "chest pain"),
    (re.compile(r"(?:baayein|left)\s*(?:haath|arm|baju)\s*(?:mein|me)?\s*(?:dard|fail)|haath\s*mein\s*dard\s*ja\s*raha", re.IGNORECASE), "pain radiating to left arm"),
    (re.compile(r"(?:pasina|paseena)\s*(?:aa\s*raha|bahut|ho\s*raha)?|पसीना", re.IGNORECASE), "sweating"),
    (re.compile(r"saans\s*(?:lene\s*(?:mein|me)\s*)?(?:bahut\s+|bhot\s+)?(?:taklif|takleef|dikkat|mushkil|phool\s*rahi|ukhad|nahi\s*aa)|moochu\s*thinaral|shash\s*nite\s*khub|सांस\s*(?:फूल|लेने\s*में\s*(?:तकलीफ|दिक्कत))", re.IGNORECASE), "difficulty breathing"),
    (re.compile(r"(?:behosh|hosh\s*nahi|gir\s*(?:gaya|gayi|pade)|chakkar\s*aake\s*gir)|बेहोश|होश\s*नहीं", re.IGNORECASE), "unconscious / fainted"),
    (re.compile(r"(?:jhatke|daura|mirgi)\s*(?:aa\s*(?:rahe|raha|rhi)|pade)?|झटके|दौरा|मिर्गी", re.IGNORECASE), "seizures / fits"),
    (re.compile(r"(?:khoon\s*ki\s*ulti)|खून\s*की\s*उल्टी", re.IGNORECASE), "vomiting blood"),
    (re.compile(r"(?:bahut\s+|bohot\s+)?khoon\s*(?:aa\s*raha|beh\s*raha|ruk\s*nahi)|खून\s*(?:आ\s*रहा|बह\s*रहा|रुक\s*नहीं)", re.IGNORECASE), "bleeding"),
    (re.compile(r"(?:tez\s+)?(?:bukhar|bukhaar|taap|jwar)|बुखार|ताप", re.IGNORECASE), "fever"),
    (re.compile(r"(?:badan|jism|sharir)\s*(?:mein\s*)?dard|बदन\s*दर्द", re.IGNORECASE), "body ache"),
    (re.compile(r"(?:sar|sir|matha)\s*(?:mein\s*)?(?:tez\s+)?dard|सिर\s*दर्द", re.IGNORECASE), "headache"),
    (re.compile(r"(?:pet|pait|vayiru)\s*(?:mein\s*)?(?:tez\s+)?dard|पेट\s*दर्द", re.IGNORECASE), "abdominal pain"),
    (re.compile(r"(?:ulti|qay|vomit\w*)|उल्टी", re.IGNORECASE), "vomiting"),
    (re.compile(r"(?:dast|loose\s*motion\w*|patli\s*tatti)|दस्त", re.IGNORECASE), "loose motions"),
    (re.compile(r"(?:khansi|khaansi)|खांसी", re.IGNORECASE), "cough"),
    (re.compile(r"(?:chakkar|sir\s*ghoom)|चक्कर", re.IGNORECASE), "dizziness"),
    (re.compile(r"(?:ghabrahat|bechaini)|घबराहट", re.IGNORECASE), "restlessness / palpitations"),
    (re.compile(r"(?:khujli|daane|rash)|खुजली", re.IGNORECASE), "itching / rash"),
    (re.compile(r"(?:saanp|saap|paamu|paambu)\s*(?:ne\s*)?(?:kaata|kata|bite)?|सांप|साँप", re.IGNORECASE), "snakebite"),
    (re.compile(r"(?:bichhu|bichhoo|vinchu)|बिच्छू", re.IGNORECASE), "scorpion sting"),
    (re.compile(r"(?:zeher|keetnashak|poison)|ज़हर|जहर", re.IGNORECASE), "poisoning / toxin ingestion"),
    (re.compile(r"(?:gala\s*dard|gale\s*mein\s*dard)|गले\s*में\s*दर्द", re.IGNORECASE), "sore throat"),
    (re.compile(r"(?:kaan\s*mein\s*dard)|कान\s*दर्द", re.IGNORECASE), "ear pain"),
    (re.compile(r"(?:aankh\s*mein\s*(?:dard|laali|chot))|आँख\s*में\s*दर्द", re.IGNORECASE), "eye complaint"),
    (re.compile(r"(?:daant\s*mein\s*dard)|दांत\s*दर्द", re.IGNORECASE), "toothache"),
    (re.compile(r"(?:peshab\s*mein\s*jalan)|पेशाब\s*में\s*जलन", re.IGNORECASE), "burning urination"),
    (re.compile(r"(?:kamzori|thakan)|कमजोरी", re.IGNORECASE), "weakness"),
    (re.compile(r"\b(\d+)\s*(?:din|days?|d)\b(?:\s*(?:se|for))?", re.IGNORECASE), r"for \1 days"),
    (re.compile(r"\b(\d+)\s*(?:ghante|hours?|hrs?|hr)\b(?:\s*(?:se|for))?", re.IGNORECASE), r"for \1 hours"),
    (re.compile(r"\b(\d+)\s*(?:minute|min|minutes)\b(?:\s*(?:se|for))?", re.IGNORECASE), r"for \1 minutes"),
]

# Demographic / vital / history chunks stripped out when forming chief_complaint
_STRIP_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\b(?:patient|pt|mareez|mariz)\s+(?:is|hai|ka|ki)\b", re.IGNORECASE),
    re.compile(r"\b\d+(?:\.\d+)?\s*(?:years?|yrs?|y/?o|saal|sal|varsh|varsha|varsham|vayasu|vayassu|months?|mos?|mahine|mahina|maas|maasam|nelalu)\s*(?:old|ka|ki|ke|hai)?\b", re.IGNORECASE),
    re.compile(r"\b\d{1,3}\s*(?=(?:male|female|man|woman|boy|girl|mahila|aurat|aadmi|mard)\b)", re.IGNORECASE),
    re.compile(r"\b(?:age|umar)\s*(?:is|hai|:)?\s*\d+(?:\.\d+)?\b", re.IGNORECASE),
    re.compile(r"\b(?:male|female|man|woman|boy|girl|mard|aadmi|ladka|ladki|mahila|aurat|purush)\b", re.IGNORECASE),
    re.compile(r"\b(?:not\s+pregnant|pregnant|garbhvati|pregnancy\s+unknown)\b", re.IGNORECASE),
    re.compile(r"\b(?:brought\s+by\s+family|ambulance(?:-referred)?|walk[-\s]?in|(?:108|102)\s+ambulance|referred\s+by\s+ambulance|referred)\b", re.IGNORECASE),
    re.compile(r"\b(?:bp|blood\s*pressure|b\.?p\.?)\s*(?:is|hai|was|:|=)?\s*\d{1,3}\s*(?:/|by|over|aur|-)\s*\d{1,3}\b", re.IGNORECASE),
    re.compile(r"\b(?:bp|blood\s*pressure|b\.?p\.?)\s*(?:is|hai|was|:|=)?\s*0\b", re.IGNORECASE),
    re.compile(r"\b(?:systolic|sbp)\s*(?:is|hai|:)?\s*\d{1,3}\b", re.IGNORECASE),
    re.compile(r"\b(?:diastolic|dbp)\s*(?:is|hai|:)?\s*\d{1,3}\b", re.IGNORECASE),
    re.compile(r"\b(?:pulse(?:\s+rate)?|heart\s*rate|hr|nabz|dhadkan)\s*(?:is|hai|:|=)?\s*\d{1,3}(?:\.\d+)?\s*(?:/min|bpm)?\b", re.IGNORECASE),
    re.compile(r"\b(?:spo2|sp\s*o2|oxygen|o2|saturation|sat)\s*(?:level)?\s*(?:is|hai|:|=)?\s*\d{1,4}(?:\.\d+)?\s*%?(?:\s*hai)?\b", re.IGNORECASE),
    re.compile(r"\b(?:temp(?:erature)?|tapman|taap)\s*(?:is|hai|:|=)?\s*\d{2,3}(?:\.\d+)?\s*(?:°?\s*[cf]|degrees?|deg)?\b", re.IGNORECASE),
    re.compile(r"\b(?:bukhar|bukhaar|fever)\s*(?:is|hai|:|=)?\s*\d{2,3}(?:\.\d+)?\s*(?:°?\s*[cf]|degrees?|deg)?\b", re.IGNORECASE),
    re.compile(r"\b(?:sugar|diabetes|dm|hypertension|htn|high\s+bp|bp\s+ki\s+bimari|asthma|copd|thyroid|kidney\s+disease|heart\s+disease|tb|epilepsy)\s*(?:hai|ki\s+bimari|patient|known)?\b", re.IGNORECASE),
    re.compile(r"\b(?:taking|on|medicines?|medications?|dawai)\s*(?::|is|hai)?\s*(?:metformin|insulin|amlochand|amlodipine|telmisartan|losartan|atenolol|aspirin|ecosprin|clopidogrel|paracetamol|dolo|inhaler|salbutamol)(?:\s+\d+\s*(?:mg|bd|od|tds)?)?\b", re.IGNORECASE),
]

_CONDITION_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(sugar|diabet\w*|t2dm|t1dm|madhumeh)\b", re.IGNORECASE), "sugar"),
    (re.compile(r"\b(hypertension|htn|high\s*bp|bp\s*(?:ki\s*)?(?:bimari|problem|patient|history)|known\s*bp)\b", re.IGNORECASE), "BP"),
    (re.compile(r"\b(bp)\s+hai\b", re.IGNORECASE), "BP"),
    (re.compile(r"\b(asthma|dama)\b", re.IGNORECASE), "asthma"),
    (re.compile(r"\bcopd\b", re.IGNORECASE), "COPD"),
    (re.compile(r"\b(heart\s*(?:disease|problem|patient)|cardiac|cad|ihd|bypass|stent)\b", re.IGNORECASE), "heart disease"),
    (re.compile(r"\b(kidney\s*(?:disease|problem|failure)|ckd|renal|dialysis)\b", re.IGNORECASE), "kidney disease"),
    (re.compile(r"\b(tuberculosis|tb\s+(?:patient|history|hai))\b", re.IGNORECASE), "TB"),
    (re.compile(r"\b(epilep\w*|mirgi)\b", re.IGNORECASE), "epilepsy"),
    (re.compile(r"\b(thyroid|hypothyroid|hyperthyroid)\b", re.IGNORECASE), "thyroid"),
    (re.compile(r"\b(anemi\w*|khoon\s*ki\s*kami)\b", re.IGNORECASE), "anemia"),
    (re.compile(r"\b(cancer|chemo\w*|malignan\w*)\b", re.IGNORECASE), "cancer"),
]

_MEDICATION_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(metformin(?:\s+\d+\s*(?:mg|bd|od)?)?)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(insulin|lantus|huminsulin|mixtard)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(glimepiride|sitagliptin)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(amlochand(?:\s+\d+)?|amlodipine(?:\s+\d+\s*mg)?)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(telmisartan(?:\s+\d+)?|losartan(?:\s+\d+)?|atenolol(?:\s+\d+)?|metoprolol(?:\s+\d+)?|enalapril(?:\s+\d+)?)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(aspirin|ecosprin|clopidogrel|warfarin|apixaban)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(paracetamol|dolo(?:\s*650)?|crocin)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(salbutamol|asthalin|inhaler|budesonide|levolin)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(pantoprazole|omeprazole|pan\s*d)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(thyroxine|eltroxin)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(sugar\s*ki\s*(?:goli|dawai|tablet)|bp\s*ki\s*(?:goli|dawai|tablet))\b", re.IGNORECASE), ""),
]


def _preprocess(text: str) -> str:
    s = (text or "").translate(_DEVANAGARI_DIGITS)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _extract_age(text: str) -> tuple[int | None, int | None]:
    # Check explicit infant months first: "8 months old", "10 mahine ka"
    m_mo = re.search(
        r"\b(\d{1,2})\s*(?:months?|mos?|mahine|mahina|maas|maasam|nelalu)\b",
        text,
        re.IGNORECASE,
    )
    m_yr = re.search(
        r"\b(\d{1,3})\s*(?:years?|yrs?|y/?o|saal|sal|varsh|varsha|varsham|vayasu|vayassu)\b",
        text,
        re.IGNORECASE,
    )
    if m_yr:
        years = int(m_yr.group(1))
        if 0 <= years <= 120:
            months = int(m_mo.group(1)) if (years < 2 and m_mo and 0 <= int(m_mo.group(1)) <= 35) else None
            return years, months
    if m_mo:
        months = int(m_mo.group(1))
        if 0 <= months <= 35:
            return (0 if months < 12 else 1), months
    m_age = re.search(r"\b(?:age|umar)\s*(?:is|hai|:)?\s*(\d{1,3})\b", text, re.IGNORECASE)
    if m_age:
        years = int(m_age.group(1))
        if 0 <= years <= 120:
            return years, None
    m_age_sex = re.search(
        r"\b(\d{1,3})\s*(?:male|female|man|woman|boy|girl|mahila|aurat|aadmi|mard)\b",
        text,
        re.IGNORECASE,
    )
    if m_age_sex:
        years = int(m_age_sex.group(1))
        if 0 <= years <= 120:
            return years, None
    if re.search(r"\b(?:newborn|neonate|navjat)\b", text, re.IGNORECASE):
        return 0, 0
    return None, None


def _extract_sex(text: str) -> str | None:
    if re.search(r"\b(?:transgender|non-binary|third\s*gender)\b", text, re.IGNORECASE):
        return "Other"
    if re.search(
        r"\b(?:female|woman|lady|girl|mrs\.?|ms\.?|mahila|aurat|ladki|beti|patni|mata|maa|behen|didi|aunty|pregnant|garbhvati)\b|महिला|औरत|लड़की|गर्भवती",
        text,
        re.IGNORECASE,
    ):
        return "F"
    if re.search(
        r"\b(?:male|man|gentleman|boy|mr\.?|mard|aadmi|ladka|beta|purush|pati|pita|uncle|bhai|dada)\b|आदमी|लड़का|पुरुष",
        text,
        re.IGNORECASE,
    ):
        return "M"
    # Soft Hinglish verb cues only when no noun matched
    if re.search(r"\b(?:rahi\s+(?:hai|hoon|hu)|kar\s+rhi)\b", text, re.IGNORECASE):
        return "F"
    if re.search(r"\b(?:raha\s+(?:hai|hoon|hu)|kar\s+rha)\b", text, re.IGNORECASE):
        return "M"
    return None


def _extract_pregnant(text: str, sex: str | None, age_years: int | None) -> str | None:
    val: str | None = None
    if re.search(r"\b(?:not\s+pregnant|pregnancy\s+nahi|garbhvati\s+nahi|non[-\s]?pregnant)\b", text, re.IGNORECASE):
        val = "N"
    elif re.search(r"\b(?:pregnancy\s+unknown|not\s+sure\s+if\s+pregnant|pata\s+nahi\s+pregnant)\b", text, re.IGNORECASE):
        val = "unknown"
    elif re.search(r"\b(?:pregnant|pregnancy|garbhvati|garbh|pet\s+se\s+hai|expecting|delivery|prasav)\b|गर्भवती|गर्भ", text, re.IGNORECASE):
        val = "Y"
    if val is None:
        return None
    if sex != "F":
        return None
    if age_years is not None and not (15 <= age_years <= 49):
        return None
    return val


def _extract_arrival_mode(text: str) -> str:
    if re.search(r"\b(?:ambulance|108\s*(?:ambulance|call|se)|102\s*(?:ambulance|call|se)|referred|stretcher|ems)\b|एम्बुलेंस|रेफर", text, re.IGNORECASE):
        return "ambulance-referred"
    if re.search(
        r"\b(?:brought\s+by\s+family|family\s+brought|parivar|gharwale|relative|beta\s+laya|bhai\s+laya|pita\s+laye|wheelchair|carried)\b|परिवार|साथ\s*लाए",
        text,
        re.IGNORECASE,
    ):
        return "brought by family"
    return "walk-in"


def _extract_vitals(text: str) -> tuple[dict[str, Any], list[dict[str, str]]]:
    warnings: list[dict[str, str]] = []
    sbp: int | None = None
    dbp: int | None = None
    pulse: int | None = None
    temp_c: float | None = None
    spo2: int | None = None

    # Blood pressure: "BP 140/90", "BP 140 by 90", "BP 0/0", "BP 0"
    m_bp = re.search(
        r"\b(?:bp|blood\s*pressure|b\.?p\.?|बीपी)\s*(?:is|hai|was|:|=)?\s*(\d{1,3})\s*(?:/|by|over|aur|-)\s*(\d{1,3})\b",
        text,
        re.IGNORECASE,
    )
    if m_bp:
        sbp = int(m_bp.group(1))
        dbp = int(m_bp.group(2))
    else:
        m_bp0 = re.search(r"\b(?:bp|blood\s*pressure|b\.?p\.?|बीपी)\s*(?:is|hai|was|:|=)?\s*(0)\b", text, re.IGNORECASE)
        if m_bp0:
            sbp = 0
            dbp = 0
        else:
            m_sbp = re.search(r"\b(?:systolic|sbp)\s*(?:is|hai|:|=)?\s*(\d{1,3})\b", text, re.IGNORECASE)
            m_dbp = re.search(r"\b(?:diastolic|dbp)\s*(?:is|hai|:|=)?\s*(\d{1,3})\b", text, re.IGNORECASE)
            if m_sbp:
                sbp = int(m_sbp.group(1))
            if m_dbp:
                dbp = int(m_dbp.group(1))

    if sbp == 0 or dbp == 0:
        warnings.append({
            "field": "bp",
            "severity": "red",
            "message": "BP = 0 extracted (unmeasured or invalid). Clear or correct before running triage.",
        })

    # Pulse / heart rate
    m_pulse = re.search(
        r"\b(?:pulse(?:\s+rate)?|heart\s*rate|hr|nabz|dhadkan|पल्स)\s*(?:is|hai|was|:|=)?\s*(\d{1,3})\b",
        text,
        re.IGNORECASE,
    )
    if not m_pulse:
        m_pulse = re.search(r"\b(\d{2,3})\s*(?:bpm|/min|beats?\s*per\s*min)\b", text, re.IGNORECASE)
    if m_pulse:
        pulse = int(m_pulse.group(1))
        if pulse < 25 or pulse > 250:
            warnings.append({
                "field": "pulse_bpm",
                "severity": "red",
                "message": f"Pulse {pulse}/min is outside believable range (25–250). Verify before running triage.",
            })

    # SpO2 / oxygen
    m_spo2 = re.search(
        r"\b(?:spo2|sp\s*o2|oxygen(?:\s+level)?|o2|saturation|sat|ऑक्सीजन)\s*(?:is|hai|was|:|=)?\s*(\d{1,4})\s*%?",
        text,
        re.IGNORECASE,
    )
    if m_spo2:
        spo2 = int(m_spo2.group(1))
        if spo2 > 100 or spo2 < 50:
            warnings.append({
                "field": "spo2_pct",
                "severity": "red",
                "message": f"SpO2 {spo2}% is outside 50–100%. Correct this impossible value before running triage.",
            })

    # Temperature: "bukhar 102 degree", "temp 38.9", "102°F"
    m_temp = re.search(
        r"\b(?:temp(?:erature)?|tapman|taap|bukhar|bukhaar|fever|बुखार)\s*(?:is|hai|was|:|=)?\s*(\d{2,3}(?:\.\d+)?)\s*(?:°?\s*([cf])|degrees?|deg)?\b",
        text,
        re.IGNORECASE,
    )
    if not m_temp:
        m_temp = re.search(r"\b(\d{2,3}(?:\.\d+)?)\s*(?:°\s*([cf])|degrees?\s*([cf])?|fahrenheit|celsius)\b", text, re.IGNORECASE)
    if m_temp:
        raw_t = float(m_temp.group(1))
        unit_hint = ""
        for g in m_temp.groups()[1:]:
            if g:
                unit_hint = g.lower()
                break
        if unit_hint == "f" or (unit_hint != "c" and 86.0 <= raw_t <= 113.0):
            converted = round((raw_t - 32.0) * 5.0 / 9.0, 1)
            temp_c = converted
            warnings.append({
                "field": "temp_c",
                "severity": "amber",
                "message": f"Spoken temperature {raw_t:g}°F converted to {converted:.1f}°C. Verify unit.",
            })
        else:
            temp_c = round(raw_t, 1)
            if temp_c > 45.0 or temp_c < 30.0:
                warnings.append({
                    "field": "temp_c",
                    "severity": "red",
                    "message": f"Temperature {temp_c:g}°C is outside 30–45°C (likely °F or typo). Correct before running triage.",
                })

    return {
        "bp_systolic": sbp,
        "bp_diastolic": dbp,
        "pulse_bpm": pulse,
        "temp_c": temp_c,
        "spo2_pct": spo2,
    }, warnings


def _extract_conditions(text: str) -> str:
    found: list[str] = []
    for pat, label in _CONDITION_PATTERNS:
        if pat.search(text) and label not in found:
            found.append(label)
    return "; ".join(found)


def _extract_medications(text: str) -> str:
    found: list[str] = []
    seen_lower: set[str] = set()
    for pat, _ in _MEDICATION_PATTERNS:
        for m in pat.finditer(text):
            val = re.sub(r"\s+", " ", m.group(1)).strip()
            low = val.lower()
            if low not in seen_lower:
                seen_lower.add(low)
                found.append(val)
    return "; ".join(found)


def _normalize_chief_complaint(text: str) -> str:
    """Extract & gloss clinical complaint while preserving original meaning."""
    # Preserve uninformative complaint markers verbatim for primer section 7 ABSTAIN gate
    low_full = normalize_complaint(text)
    for phrase in ("patient not able to explain", "pt lang not understood", "language not understood", "dikhana hai", "doctor ko dikhana hai"):
        if phrase in low_full:
            return phrase

    cleaned = text
    for pat in _STRIP_PATTERNS:
        cleaned = pat.sub(" ", cleaned)
    cleaned = re.sub(r"\b(?:hai|hain|aur|and|with|ke\s+saath|taking|on)\b(?=\s*(?:,|$))", " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(?:^|\s)[,;|]+(?:\s*[,;|]+)*", ", ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.-;:")
    cleaned = re.sub(r"^(?:hai|aur|and|with|ki|ka)\b[\s,]*", "", cleaned, flags=re.IGNORECASE).strip(" ,.-;:")
    if not cleaned or _NOISE_ONLY_RE.match(cleaned):
        return ""

    # Apply clinical English glosses while preserving unmatched context
    glossed_terms: list[str] = []
    for pat, eng in _SYMPTOM_GLOSSARY:
        m = pat.search(cleaned)
        if m:
            sub = pat.sub(eng, m.group(0)) if "\\" in eng else eng
            if sub not in glossed_terms:
                glossed_terms.append(sub)

    has_hinglish_or_indic = bool(re.search(r"[\u0900-\u097f]|\b(?:hai|hain|mein|se|aur|dard|bukhar|saans|pasina|behosh|chakkar|ulti|dast|khoon)\b", cleaned, re.IGNORECASE))
    if glossed_terms and has_hinglish_or_indic:
        summary = ", ".join(glossed_terms)
        if summary.lower() not in cleaned.lower():
            return f"{summary[0].upper() + summary[1:]} ({cleaned})"
    if not has_hinglish_or_indic:
        return cleaned[0].upper() + cleaned[1:] if len(cleaned) > 1 else cleaned
    return cleaned


def _optional_llm_extract(transcript: str, language: str) -> dict[str, Any] | None:
    """Optional OpenAI refinement when OPENAI_API_KEY is configured."""
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        from openai import OpenAI  # type: ignore
    except Exception:
        return None
    try:
        client = OpenAI(api_key=api_key, timeout=4.0)
        prompt = (
            "Extract OPD triage intake JSON from this multilingual (English/Hindi/Hinglish/Indian) nurse or patient transcript. "
            "Return ONLY JSON with keys: age_years (int|null), age_months (int|null, only if age<2), sex ('M'|'F'|'Other'|null), "
            "pregnant ('Y'|'N'|'unknown'|null, only if female 15-49), arrival_mode ('walk-in'|'brought by family'|'ambulance-referred'), "
            "bp_systolic (int|null), bp_diastolic (int|null), pulse_bpm (int|null), temp_c (float|null; convert F to C if spoken in F), "
            "spo2_pct (int|null), chief_complaint (string translated/normalized cleanly keeping original meaning), "
            "known_conditions (semicolon-separated string), current_medications (semicolon-separated string). "
            f"Language hint: {language}. Transcript: {transcript}"
        )
        resp = client.chat.completions.create(
            model=os.getenv("TRIAGE_EXTRACTOR_MODEL", "gpt-4o-mini"),
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"},
            temperature=0,
        )
        raw = resp.choices[0].message.content or ""
        data = json.loads(raw)
        if isinstance(data, dict):
            return data
    except Exception:
        return None
    return None


def extract_intake(transcript: str, language: str = "auto", sarvam_api_key: str | None = None) -> dict[str, Any]:
    """Extract structured OPD intake fields and run safety/sanity checks."""
    text = _preprocess(transcript)
    if not text or _NOISE_ONLY_RE.match(text):
        empty_fields = {
            "age_years": None,
            "age_months": None,
            "sex": None,
            "pregnant": None,
            "arrival_mode": "walk-in",
            "bp_systolic": None,
            "bp_diastolic": None,
            "pulse_bpm": None,
            "temp_c": None,
            "spo2_pct": None,
            "chief_complaint": "",
            "known_conditions": "",
            "current_medications": "",
        }
        return {
            "transcript": text,
            "language": language,
            "extractor_mode": "deterministic",
            "fields": empty_fields,
            "extracted_keys": [],
            "vital_warnings": [],
            "safety": {
                "critical_override": False,
                "override_level": None,
                "override_label": None,
                "triggers": [],
                "rule_flags": [],
                "rule_flag_labels": [],
                "abstain": True,
                "abstain_reason": "Transcript is empty or unclear. Speak or type patient symptoms and vitals.",
                "usable_vitals": 0,
            },
            "assistant_message": "I did not hear clear clinical details. Please speak again or type the patient's symptoms and vitals.",
        }

    # Deterministic extraction (always runs as baseline and offline fallback)
    age_years, age_months = _extract_age(text)
    sex = _extract_sex(text)
    pregnant = _extract_pregnant(text, sex, age_years)
    arrival_mode = _extract_arrival_mode(text)
    vitals_raw, vital_warnings = _extract_vitals(text)
    known_conditions = _extract_conditions(text)
    current_medications = _extract_medications(text)
    chief_complaint = _normalize_chief_complaint(text)

    fields: dict[str, Any] = {
        "age_years": age_years,
        "age_months": age_months,
        "sex": sex,
        "pregnant": pregnant,
        "arrival_mode": arrival_mode,
        "bp_systolic": vitals_raw["bp_systolic"],
        "bp_diastolic": vitals_raw["bp_diastolic"],
        "pulse_bpm": vitals_raw["pulse_bpm"],
        "temp_c": vitals_raw["temp_c"],
        "spo2_pct": vitals_raw["spo2_pct"],
        "chief_complaint": chief_complaint,
        "known_conditions": known_conditions,
        "current_medications": current_medications,
    }

    extractor_mode = "deterministic"
    llm_data = extract_intake_sarvam_llm(text, language, sarvam_api_key) if resolve_sarvam_key(sarvam_api_key) else None
    if llm_data:
        extractor_mode = "sarvam+rules"
    else:
        llm_data = _optional_llm_extract(text, language)
        if llm_data:
            extractor_mode = "llm+rules"
    if llm_data:
        for k in fields:
            val = llm_data.get(k)
            if val is not None and val != "" and (fields[k] is None or fields[k] == "" or k == "chief_complaint"):
                fields[k] = val
        # Enforce schema invariants
        if fields["age_years"] is not None and int(fields["age_years"]) >= 2:
            fields["age_months"] = None
        if not (fields["sex"] == "F" and fields["age_years"] is not None and 15 <= int(fields["age_years"]) <= 49):
            fields["pregnant"] = None
        if fields["arrival_mode"] not in {"walk-in", "brought by family", "ambulance-referred"}:
            fields["arrival_mode"] = arrival_mode

    # Run official deterministic safety layer from triage_ml.rules
    cleaned = clean_vitals(fields)
    override = vital_rule_override(fields, cleaned)
    rule_flags = rule_red_flags(fields, cleaned)
    assess = assessability(fields, cleaned)

    # Merge any vital warnings from clean_vitals that aren't redundant with missing-field notices
    merged_warnings: list[dict[str, str]] = list(vital_warnings)
    seen_fields = {w["field"] for w in merged_warnings}
    for w in cleaned["warnings"]:
        msg = w["message"]
        if "not recorded" in msg.lower():
            continue
        if w["field"] not in seen_fields:
            sev = "red" if ("ignored" in msg.lower() or "impossible" in msg.lower()) else "amber"
            merged_warnings.append({"field": w["field"], "severity": sev, "message": msg})
            seen_fields.add(w["field"])

    extracted_keys = [
        k for k, v in fields.items()
        if v is not None and v != "" and not (k == "arrival_mode" and v == "walk-in" and "walk" not in text.lower())
    ]

    critical_override = bool(override.get("emergency_override")) or bool(rule_flags)
    rule_flag_labels = [RED_FLAG_LABELS.get(c, c) for c in rule_flags]

    if critical_override:
        summary = "Critical safety alert detected — verify vitals and consider immediate nurse escalation."
    elif assess["abstain"]:
        summary = "Insufficient clinical info extracted — send to nurse now or add symptoms/vitals before running triage."
    elif extracted_keys:
        summary = f"Pre-filled {len(extracted_keys)} field{'s' if len(extracted_keys) != 1 else ''}. Review the highlighted draft and click Review & Run Triage."
    else:
        summary = "Could not match structured fields clearly. Edit the transcript or fill the intake form directly."

    return {
        "transcript": text,
        "language": language,
        "extractor_mode": extractor_mode,
        "fields": fields,
        "extracted_keys": extracted_keys,
        "vital_warnings": merged_warnings,
        "safety": {
            "critical_override": critical_override,
            "override_level": override.get("override_level"),
            "override_label": override.get("override_label"),
            "triggers": override.get("triggers", []),
            "rule_flags": rule_flags,
            "rule_flag_labels": rule_flag_labels,
            "abstain": assess["abstain"],
            "abstain_reason": assess["reason"],
            "usable_vitals": cleaned["usable_vitals"],
        },
        "assistant_message": summary,
    }

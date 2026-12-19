"""Sarvam AI client helpers for multilingual Indian Speech-to-Text and clinical extraction."""
from __future__ import annotations

import json
import re
from typing import Any

import requests
from fastapi import HTTPException

from .config import SARVAM_API_KEY, SARVAM_CHAT_MODEL, SARVAM_STT_MODEL

SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text"
SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions"

_LANG_MAP: dict[str, tuple[str, str]] = {
    "auto": ("unknown", "codemix"),
    "english": ("en-IN", "transcribe"),
    "hindi": ("hi-IN", "transcribe"),
    "hinglish": ("hi-IN", "codemix"),
}


def resolve_sarvam_key(override_key: str | None = None) -> str:
    key = (override_key or "").strip() or SARVAM_API_KEY
    return key


def transcribe_audio_sarvam(
    audio_bytes: bytes,
    filename: str,
    content_type: str,
    language: str = "auto",
    api_key: str | None = None,
) -> dict[str, Any]:
    """Send recorded audio to Sarvam AI Speech-to-Text (saaras:v4)."""
    key = resolve_sarvam_key(api_key)
    if not key:
        raise HTTPException(
            status_code=400,
            detail="Sarvam API key is not configured. Set SARVAM_API_KEY or enter a key in the Voice Intake panel.",
        )
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Recorded audio is empty.")

    language_code, mode = _LANG_MAP.get(language.lower(), ("unknown", "codemix"))
    headers = {"api-subscription-key": key}
    data = {
        "model": SARVAM_STT_MODEL,
        "language_code": language_code,
        "mode": mode,
    }
    clean_mime = (content_type or "audio/webm").split(";")[0].strip().lower() or "audio/webm"
    files = {
        "file": (filename or "voice_intake.webm", audio_bytes, clean_mime),
    }

    try:
        resp = requests.post(SARVAM_STT_URL, headers=headers, data=data, files=files, timeout=25)
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach Sarvam AI STT: {exc}") from exc

    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Sarvam AI rejected the API subscription key.")
    if resp.status_code >= 400:
        detail = resp.text[:300]
        try:
            err_json = resp.json()
            detail = str(err_json.get("error", {}).get("message") or err_json.get("detail") or detail)
        except Exception:
            pass
        raise HTTPException(status_code=502, detail=f"Sarvam AI STT error ({resp.status_code}): {detail}")

    payload = resp.json()
    return {
        "transcript": str(payload.get("transcript") or "").strip(),
        "language_code": payload.get("language_code") or language_code,
        "request_id": payload.get("request_id") or "",
        "model": SARVAM_STT_MODEL,
        "mode": mode,
    }


def extract_intake_sarvam_llm(
    transcript: str,
    language: str = "auto",
    api_key: str | None = None,
) -> dict[str, Any] | None:
    """Use Sarvam Chat Completions (sarvam-105b) to refine multilingual clinical extraction."""
    key = resolve_sarvam_key(api_key)
    if not key or not transcript.strip():
        return None

    system_prompt = (
        "You are a clinical intake assistant in an Indian government hospital OPD. "
        "Extract structured intake fields from the multilingual nurse/patient transcript (English, Hindi, Hinglish, or Indian regional mix). "
        "Return ONLY valid JSON with these exact keys:\n"
        "- age_years: integer or null\n"
        "- age_months: integer or null (ONLY if age < 2 years)\n"
        "- sex: 'M', 'F', 'Other', or null\n"
        "- pregnant: 'Y', 'N', 'unknown', or null (ONLY if female aged 15-49)\n"
        "- arrival_mode: 'walk-in', 'brought by family', or 'ambulance-referred'\n"
        "- bp_systolic: integer or null (keep 0 if spoken as BP 0)\n"
        "- bp_diastolic: integer or null (keep 0 if spoken as BP 0/0)\n"
        "- pulse_bpm: integer or null\n"
        "- temp_c: number or null (if spoken in Fahrenheit like 102 degree, convert to Celsius e.g. 38.9)\n"
        "- spo2_pct: integer or null (keep impossible numbers like 999 as-is so safety checks flag them)\n"
        "- chief_complaint: concise English clinical complaint preserving original symptom meaning\n"
        "- known_conditions: semicolon-separated string (e.g. 'sugar; BP')\n"
        "- current_medications: semicolon-separated string\n"
        "Never invent vitals not stated in the transcript."
    )
    body = {
        "model": SARVAM_CHAT_MODEL,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Language hint: {language}\nTranscript: {transcript}"},
        ],
    }
    headers = {
        "Content-Type": "application/json",
        "api-subscription-key": key,
    }
    try:
        resp = requests.post(SARVAM_CHAT_URL, headers=headers, json=body, timeout=12)
        if resp.status_code != 200:
            return None
        content = resp.json()["choices"][0]["message"]["content"] or ""
        m = re.search(r"\{.*\}", content, re.DOTALL)
        if not m:
            return None
        parsed = json.loads(m.group(0))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None

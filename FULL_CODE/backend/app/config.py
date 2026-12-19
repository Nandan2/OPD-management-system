"""Application paths and settings."""
from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
FULL_CODE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = FULL_CODE_DIR.parent
DATA_DIR = Path(os.getenv("TRIAGE_DATA_DIR", str(ROOT_DIR / "data")))
ARTIFACT_DIR = Path(os.getenv("TRIAGE_ARTIFACT_DIR", str(FULL_CODE_DIR / "triage_ml" / "artifacts")))
DB_PATH = Path(os.getenv("TRIAGE_DB_PATH", str(BACKEND_DIR / "data" / "triage.db")))
FRONTEND_DIST = FULL_CODE_DIR / "frontend" / "dist"
SUBMISSION_PATH = ROOT_DIR / "submission" / "H1_predictions.csv"

SECRET_KEY = os.getenv("TRIAGE_SECRET_KEY", "triage-ai-demo-signing-key-change-in-production")
TOKEN_TTL_HOURS = 12
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "").strip()
SARVAM_STT_MODEL = os.getenv("SARVAM_STT_MODEL", "saaras:v4").strip()
SARVAM_CHAT_MODEL = os.getenv("SARVAM_CHAT_MODEL", "sarvam-105b").strip()
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "TRIAGE_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,http://localhost:8000,http://127.0.0.1:8000"
).split(",") if o.strip()]

# Demo-only staff accounts. Never use these credentials in a real deployment.
DEMO_USERS = {
    "nurse@triageai.demo": {
        "password": os.getenv("TRIAGE_DEMO_PASSWORD", "TriageAI@2026"),
        "name": "Ananya Sharma", "role": "Triage Nurse", "initials": "AS",
    },
    "admin@triageai.demo": {
        "password": os.getenv("TRIAGE_ADMIN_PASSWORD", "Admin@2026"),
        "name": "Dr. Rohan Mehta", "role": "OPD Lead", "initials": "RM",
    },
}

#!/usr/bin/env python3
"""Start TRIAGE AI locally: python run.py  (from FULL_CODE/backend)."""
from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FULL_CODE = HERE.parent
if str(FULL_CODE) not in sys.path:
    sys.path.insert(0, str(FULL_CODE))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import uvicorn  # noqa: E402

if __name__ == "__main__":
    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=False)

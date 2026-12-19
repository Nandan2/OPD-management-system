"""Pydantic request schemas with input validation."""
from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

SEX_VALUES = {"M", "F", "Other"}
ARRIVAL_MODES = {"walk-in", "brought by family", "ambulance-referred"}
_VISIT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$")


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=1, max_length=200)
    remember: bool = False


class PatientCreate(BaseModel):
    visit_id: Optional[str] = Field(default=None, max_length=40, description="Patient / visit ID; generated when omitted")
    age_years: int = Field(ge=0, le=120)
    age_months: Optional[int] = Field(default=None, ge=0, le=35)
    sex: Literal["M", "F", "Other"]
    pregnant: Optional[str] = None
    arrival_mode: Literal["walk-in", "brought by family", "ambulance-referred"]
    bp_systolic: Optional[float] = Field(default=None, ge=0, le=400)
    bp_diastolic: Optional[float] = Field(default=None, ge=0, le=300)
    pulse_bpm: Optional[float] = Field(default=None, ge=0, le=400)
    temp_c: Optional[float] = Field(default=None, ge=0, le=200)
    spo2_pct: Optional[float] = Field(default=None, ge=0, le=1000)
    chief_complaint: str = Field(default="", max_length=1200)
    known_conditions: str = Field(default="", max_length=1200)
    current_medications: str = Field(default="", max_length=1200)

    @field_validator("visit_id")
    @classmethod
    def validate_visit_id(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if not _VISIT_RE.match(v):
            raise ValueError("Patient ID may use 2-40 letters, numbers, hyphens or underscores.")
        return v.upper()

    @field_validator("pregnant", mode="before")
    @classmethod
    def normalize_pregnant(cls, v):
        if v is None:
            return None
        s = str(v).strip()
        if s == "":
            return None
        low = s.lower()
        if low in {"y", "yes", "true"}:
            return "Y"
        if low in {"n", "no", "false"}:
            return "N"
        if low in {"unknown", "u", "not known"}:
            return "unknown"
        raise ValueError("Pregnancy status must be Y, N or unknown.")

    @field_validator("chief_complaint", "known_conditions", "current_medications")
    @classmethod
    def strip_text(cls, v: str) -> str:
        return (v or "").strip()

    @model_validator(mode="after")
    def check_pregnancy_applicability(self):
        # Pregnancy status is only meaningful for females aged 15-49.
        if self.pregnant and not (self.sex == "F" and 15 <= self.age_years <= 49):
            self.pregnant = None
        return self


class PredictRequest(PatientCreate):
    """Same fields as registration; used by integration clients that want one call."""


class ConfirmRequest(BaseModel):
    nurse_level: Optional[int] = Field(default=None, ge=1, le=5)
    nurse_department: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=600)


class OverrideRequest(BaseModel):
    triage_level: int = Field(ge=1, le=5)
    department: str = Field(min_length=2, max_length=60)
    reason: str = Field(min_length=3, max_length=600)

    @field_validator("reason")
    @classmethod
    def reason_not_blank(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("A clinical reason is required for every override.")
        return v


class EscalateRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=600)
    target: Optional[Literal["nurse", "doctor"]] = "nurse"


class DepartmentRequest(BaseModel):
    visit_id: Optional[str] = None
    age_years: int = Field(ge=0, le=120)
    age_months: Optional[int] = Field(default=None, ge=0, le=35)
    sex: Literal["M", "F", "Other"] = "Other"
    pregnant: Optional[str] = None
    arrival_mode: Literal["walk-in", "brought by family", "ambulance-referred"] = "walk-in"
    bp_systolic: Optional[float] = Field(default=None, ge=0, le=400)
    bp_diastolic: Optional[float] = Field(default=None, ge=0, le=300)
    pulse_bpm: Optional[float] = Field(default=None, ge=0, le=400)
    temp_c: Optional[float] = Field(default=None, ge=0, le=200)
    spo2_pct: Optional[float] = Field(default=None, ge=0, le=1000)
    chief_complaint: str = Field(default="", max_length=1200)
    known_conditions: str = Field(default="", max_length=1200)
    current_medications: str = Field(default="", max_length=1200)

    @field_validator("pregnant", mode="before")
    @classmethod
    def normalize_preg(cls, v):
        if v is None or str(v).strip() == "":
            return None
        low = str(v).strip().lower()
        if low in {"y", "yes"}:
            return "Y"
        if low in {"n", "no"}:
            return "N"
        if low in {"unknown", "u"}:
            return "unknown"
        return None


class RedFlagRequest(DepartmentRequest):
    pass


class ExtractIntakeRequest(BaseModel):
    transcript: str = Field(default="", max_length=4000)
    language: Literal["auto", "english", "hindi", "hinglish"] = "auto"


class VitalUpdateRequest(BaseModel):
    bp_systolic: Optional[float] = Field(default=None, ge=0, le=400)
    bp_diastolic: Optional[float] = Field(default=None, ge=0, le=300)
    pulse_bpm: Optional[float] = Field(default=None, ge=0, le=400)
    temp_c: Optional[float] = Field(default=None, ge=0, le=200)
    spo2_pct: Optional[float] = Field(default=None, ge=0, le=1000)
    notes: str = Field(default="", max_length=600)
    auto_reassess: bool = False

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, v: str) -> str:
        return (v or "").strip()


class ReassessRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=600)
    escalate: bool = False

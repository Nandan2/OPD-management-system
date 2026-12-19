"""Continuous vital-sign monitoring and deterioration detection while patients wait."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from triage_ml.rules import TRIAGE_LEVEL_NAMES, clean_vitals, vital_rule_override


def _round_opt(val: float | None, digits: int = 1) -> float | None:
    if val is None:
        return None
    return round(float(val), digits)


def compare_vital_readings(
    *,
    patient_record: dict[str, Any],
    prev_cleaned: dict[str, Any],
    prev_recorded_at: datetime | None,
    new_raw: dict[str, Any],
    now: datetime,
    current_effective_level: int | None,
    predicted_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compare updated vital readings against previous readings and detect deterioration."""
    merged_record = {
        **patient_record,
        "bp_systolic": new_raw.get("bp_systolic"),
        "bp_diastolic": new_raw.get("bp_diastolic"),
        "pulse_bpm": new_raw.get("pulse_bpm"),
        "temp_c": new_raw.get("temp_c"),
        "spo2_pct": new_raw.get("spo2_pct"),
    }
    curr_clean = clean_vitals(merged_record)
    override = vital_rule_override(merged_record, curr_clean)

    prev_sbp = _round_opt(prev_cleaned.get("sbp"), 0)
    prev_dbp = _round_opt(prev_cleaned.get("dbp"), 0)
    prev_hr = _round_opt(prev_cleaned.get("hr"), 0)
    prev_temp = _round_opt(prev_cleaned.get("temp"), 1)
    prev_spo2 = _round_opt(prev_cleaned.get("spo2"), 0)

    curr_sbp = _round_opt(curr_clean.get("sbp"), 0)
    curr_dbp = _round_opt(curr_clean.get("dbp"), 0)
    curr_hr = _round_opt(curr_clean.get("hr"), 0)
    curr_temp = _round_opt(curr_clean.get("temp"), 1)
    curr_spo2 = _round_opt(curr_clean.get("spo2"), 0)

    elapsed_minutes = (
        round(max(0.0, (now - prev_recorded_at).total_seconds() / 60.0), 1)
        if prev_recorded_at is not None
        else None
    )

    sbp_delta = round(curr_sbp - prev_sbp, 1) if (curr_sbp is not None and prev_sbp is not None) else None
    dbp_delta = round(curr_dbp - prev_dbp, 1) if (curr_dbp is not None and prev_dbp is not None) else None
    hr_delta = round(curr_hr - prev_hr, 1) if (curr_hr is not None and prev_hr is not None) else None
    temp_delta = round(curr_temp - prev_temp, 1) if (curr_temp is not None and prev_temp is not None) else None
    spo2_delta = round(curr_spo2 - prev_spo2, 1) if (curr_spo2 is not None and prev_spo2 is not None) else None

    escalation_reasons: list[str] = []
    severity = "none"

    def bump(level: str, reason: str) -> None:
        nonlocal severity
        if reason not in escalation_reasons:
            escalation_reasons.append(reason)
        if level == "critical" or severity == "none":
            severity = level

    # 1. Hard-coded vital danger rules on new readings
    for trig in override.get("triggers", []):
        lvl = int(trig["level"])
        if lvl <= 2:
            bump("critical", f"Level {lvl} vital threshold breached: {trig['rule']} ({trig['value']})")
        elif lvl == 3 and (current_effective_level is None or current_effective_level > 3):
            bump("warning", f"Amber vital rule triggered: {trig['rule']} ({trig['value']})")

    # 2. Trend-based deterioration vs previous readings
    if spo2_delta is not None:
        if spo2_delta <= -4 or (spo2_delta <= -3 and curr_spo2 is not None and curr_spo2 <= 93):
            bump("critical", f"SpO2 dropped by {abs(spo2_delta):g}% ({prev_spo2:g}% -> {curr_spo2:g}%)")
        elif spo2_delta <= -2:
            bump("warning", f"SpO2 declined by {abs(spo2_delta):g}% ({prev_spo2:g}% -> {curr_spo2:g}%)")

    if sbp_delta is not None:
        if sbp_delta <= -20 or (sbp_delta <= -15 and curr_sbp is not None and curr_sbp < 100):
            bump("critical", f"Systolic BP dropped by {abs(sbp_delta):g} mmHg ({prev_sbp:g} -> {curr_sbp:g} mmHg)")
        elif sbp_delta >= 30 and curr_sbp is not None and curr_sbp >= 160:
            bump("critical", f"Systolic BP spiked by +{sbp_delta:g} mmHg ({prev_sbp:g} -> {curr_sbp:g} mmHg)")

    if hr_delta is not None:
        if hr_delta >= 25 and curr_hr is not None and curr_hr >= 110:
            bump("critical", f"Heart rate surged by +{hr_delta:g}/min ({prev_hr:g} -> {curr_hr:g}/min)")
        elif hr_delta <= -20 and curr_hr is not None and curr_hr <= 55:
            bump("critical", f"Heart rate dropped by {abs(hr_delta):g}/min ({prev_hr:g} -> {curr_hr:g}/min)")
        elif hr_delta >= 20:
            bump("warning", f"Heart rate increased by +{hr_delta:g}/min ({prev_hr:g} -> {curr_hr:g}/min)")

    if temp_delta is not None:
        if temp_delta >= 1.0 and curr_temp is not None and curr_temp >= 38.5:
            bump("warning", f"Temperature rose by +{temp_delta:.1f}°C ({prev_temp:.1f} -> {curr_temp:.1f}°C)")
        elif temp_delta <= -1.0 and curr_temp is not None and curr_temp <= 35.5:
            bump("critical", f"Temperature dropped by {abs(temp_delta):.1f}°C to {curr_temp:.1f}°C")

    if curr_hr is not None and curr_sbp is not None and curr_sbp > 0:
        curr_si = curr_hr / curr_sbp
        prev_si = (prev_hr / prev_sbp) if (prev_hr is not None and prev_sbp is not None and prev_sbp > 0) else None
        if curr_si >= 1.0 and (prev_si is None or curr_si - prev_si >= 0.15):
            bump("critical", f"Shock index elevated to {curr_si:.2f} (HR/SBP >= 1.0)")

    # 3. AI triage urgency comparison
    recommended_level: int | None = None
    if predicted_result is not None and not predicted_result.get("abstain"):
        pred_lvl = predicted_result.get("final_level")
        if pred_lvl is not None:
            recommended_level = int(pred_lvl)
            if current_effective_level is not None and recommended_level < current_effective_level:
                new_name = TRIAGE_LEVEL_NAMES.get(recommended_level, f"Level {recommended_level}")
                old_name = TRIAGE_LEVEL_NAMES.get(current_effective_level, f"Level {current_effective_level}")
                lvl_sev = "critical" if recommended_level <= 2 else "warning"
                bump(
                    lvl_sev,
                    f"AI reassessment predicts Priority {recommended_level} ({new_name}), worsened from Priority {current_effective_level} ({old_name})",
                )

    deterioration_detected = len(escalation_reasons) > 0
    reassessment_recommended = deterioration_detected

    def _change_row(
        key: str,
        label: str,
        unit: str,
        prev_val: float | None,
        curr_val: float | None,
        delta_val: float | None,
        worsened: bool,
        improved: bool,
    ) -> dict[str, Any]:
        if delta_val is None:
            delta_disp = "—"
            direction = "unchanged"
        elif delta_val == 0:
            delta_disp = f"0 {unit}"
            direction = "unchanged"
        else:
            sign = "+" if delta_val > 0 else ""
            delta_disp = f"{sign}{delta_val:g} {unit}"
            direction = "up" if delta_val > 0 else "down"
        row_sev = "critical" if (worsened and severity == "critical") else ("warning" if worsened else ("improved" if improved else "stable"))
        return {
            "vital": key,
            "label": label,
            "unit": unit,
            "previous": prev_val,
            "current": curr_val,
            "delta": delta_val,
            "delta_display": delta_disp,
            "direction": direction,
            "status": row_sev,
        }

    changes = [
        _change_row(
            "sbp", "Systolic BP", "mmHg", prev_sbp, curr_sbp, sbp_delta,
            worsened=bool(sbp_delta is not None and (sbp_delta <= -15 or (sbp_delta >= 25 and (curr_sbp or 0) >= 160))),
            improved=False,
        ),
        _change_row(
            "dbp", "Diastolic BP", "mmHg", prev_dbp, curr_dbp, dbp_delta,
            worsened=bool(dbp_delta is not None and dbp_delta >= 20 and (curr_dbp or 0) >= 100),
            improved=False,
        ),
        _change_row(
            "hr", "Pulse", "/min", prev_hr, curr_hr, hr_delta,
            worsened=bool(hr_delta is not None and ((hr_delta >= 20 and (curr_hr or 0) >= 105) or (hr_delta <= -20 and (curr_hr or 999) <= 55))),
            improved=bool(hr_delta is not None and prev_hr is not None and prev_hr >= 110 and (curr_hr or 999) < prev_hr - 10),
        ),
        _change_row(
            "temp", "Temperature", "°C", prev_temp, curr_temp, temp_delta,
            worsened=bool(temp_delta is not None and ((temp_delta >= 0.8 and (curr_temp or 0) >= 38.5) or (temp_delta <= -1.0 and (curr_temp or 99) <= 35.5))),
            improved=bool(temp_delta is not None and prev_temp is not None and prev_temp >= 38.5 and (curr_temp or 99) <= prev_temp - 0.8),
        ),
        _change_row(
            "spo2", "SpO₂", "%", prev_spo2, curr_spo2, spo2_delta,
            worsened=bool(spo2_delta is not None and (spo2_delta <= -2 or (curr_spo2 is not None and curr_spo2 < 92))),
            improved=bool(spo2_delta is not None and prev_spo2 is not None and prev_spo2 < 94 and (curr_spo2 or 0) > prev_spo2),
        ),
    ]

    return {
        "previous_vitals": {
            "sbp": prev_sbp,
            "dbp": prev_dbp,
            "hr": prev_hr,
            "temp": prev_temp,
            "spo2": prev_spo2,
            "recorded_at": prev_recorded_at.isoformat() if prev_recorded_at else None,
        },
        "current_vitals": {
            "sbp": curr_sbp,
            "dbp": curr_dbp,
            "hr": curr_hr,
            "temp": curr_temp,
            "spo2": curr_spo2,
            "usable_vitals": curr_clean["usable_vitals"],
            "recorded_at": now.isoformat(),
        },
        "vital_warnings": curr_clean["warnings"],
        "deltas": {
            "sbp_delta": sbp_delta,
            "dbp_delta": dbp_delta,
            "hr_delta": hr_delta,
            "temp_delta": temp_delta,
            "spo2_delta": spo2_delta,
            "elapsed_minutes": elapsed_minutes,
            "changes": changes,
        },
        "deterioration_detected": deterioration_detected,
        "severity": severity,
        "escalation_reasons": escalation_reasons,
        "recommended_level": recommended_level,
        "reassessment_recommended": reassessment_recommended,
    }

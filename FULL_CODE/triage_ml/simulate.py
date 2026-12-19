#!/usr/bin/env python3
"""Queue simulation using data/arrival_log.csv (FCFS vs urgency-prioritized).

    python -m triage_ml.simulate

This is a deterministic, simulated comparison, not a measured hospital outcome.
Urgency comes from the final TRIAGE AI model's predicted level (ABSTAIN is treated
as top priority). True emergency labels are used only to summarise waiting times.
"""
from __future__ import annotations

import heapq
import json
import sys
import time
from collections import defaultdict
from datetime import datetime, time as dtime
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

PACKAGE_DIR = Path(__file__).resolve().parent
ROOT = PACKAGE_DIR.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from triage_ml.pipeline import TriageEngine  # noqa: E402

ARTIFACT_DIR = PACKAGE_DIR / "artifacts"
DATA_DIR = ROOT / "data"
SIM_PATH = ARTIFACT_DIR / "simulation.json"
DOCTORS = 2


def _stats(values: list[float], prefix: str = "") -> dict[str, float]:
    if not values:
        return {f"{prefix}mean": 0.0, f"{prefix}median": 0.0, f"{prefix}p90": 0.0}
    arr = np.asarray(values, dtype=float)
    return {f"{prefix}mean": round(float(arr.mean()), 2), f"{prefix}median": round(float(np.median(arr)), 2),
            f"{prefix}p90": round(float(np.percentile(arr, 90)), 2)}


def _simulate_day(arrivals: list[datetime], durations: list[float], priorities: list[int], day_start: datetime) -> tuple[list[float], list[datetime]]:
    """Non-preemptive priority queue with identical doctors. Lower priority number is seen first."""
    docs = [day_start] * DOCTORS
    heap: list[tuple[int, datetime, int]] = []
    waits = [0.0] * len(arrivals)
    starts = [day_start] * len(arrivals)
    i = 0
    t = day_start
    n = len(arrivals)
    while i < n or heap:
        if not heap:
            t = max(t, arrivals[i])
        while i < n and arrivals[i] <= t:
            heapq.heappush(heap, (priorities[i], arrivals[i], i))
            i += 1
        free = [k for k in range(DOCTORS) if docs[k] <= t]
        if not free:
            t = min(docs)
            continue
        if not heap:
            continue
        _, arr_dt, idx = heapq.heappop(heap)
        doc = min(free, key=lambda k: docs[k])
        start = max(t, docs[doc])
        starts[idx] = start
        waits[idx] = max(0.0, (start - arr_dt).total_seconds() / 60.0)
        docs[doc] = start + pd.Timedelta(minutes=float(durations[idx]))
        t = start
    return waits, starts


def build_simulation(engine: TriageEngine | None = None, write: bool = True) -> dict[str, Any]:
    engine = engine or TriageEngine(ARTIFACT_DIR)
    started = time.time()
    intake = pd.read_csv(DATA_DIR / "intake_train.csv")
    labels = pd.read_csv(DATA_DIR / "train_labels.csv")
    arrival = pd.read_csv(DATA_DIR / "arrival_log.csv")
    df = intake.merge(labels, on="visit_id", how="inner", validate="one_to_one")
    df = df.merge(arrival, on="visit_id", how="inner", validate="one_to_one", suffixes=("", "_log"))
    df["arrival_ts_dt"] = pd.to_datetime(df["arrival_ts"])
    df["fcfs_start_dt"] = pd.to_datetime(df["fcfs_consult_start_ts"])
    df["opd_date_parsed"] = pd.to_datetime(df["opd_date"]).dt.date

    # Real model predictions drive the urgency queue (not ground-truth labels).
    pred, _ = engine.predict_dataframe(df)
    level_map = dict(zip(pred["visit_id"], pred["triage_level"]))
    df["pred_level"] = df["visit_id"].map(level_map)
    df["priority"] = df["pred_level"].map(lambda v: 1 if str(v) == "ABSTAIN" else int(v))
    df["fcfs_wait_min"] = ((df["fcfs_start_dt"] - df["arrival_ts_dt"]).dt.total_seconds() / 60.0).clip(lower=0.0)

    urgency_waits = np.zeros(len(df), dtype=float)
    for day, idxs in df.groupby("opd_date_parsed").groups.items():
        sub = df.loc[idxs].sort_values("arrival_ts_dt")
        day_start = datetime.combine(day, dtime(hour=8))
        waits, _ = _simulate_day(
            list(sub["arrival_ts_dt"]), list(sub["consult_minutes"].astype(float)), list(sub["priority"].astype(int)), day_start,
        )
        urgency_waits[df.index.get_indexer(sub.index)] = waits
    df["urgency_wait_min"] = urgency_waits

    em = df[df["true_emergency"] == 1]
    non_em = df[df["true_emergency"] == 0]
    fcfs_em = em["fcfs_wait_min"].astype(float).tolist()
    urg_em = em["urgency_wait_min"].astype(float).tolist()
    fcfs_all = df["fcfs_wait_min"].astype(float).tolist()
    urg_all = df["urgency_wait_min"].astype(float).tolist()

    emergency = {
        "n_true_emergencies": int(len(em)),
        "fcfs": {**_stats(fcfs_em), "seen_within_15_min_rate": round(float(np.mean(np.asarray(fcfs_em) <= 15)), 4) if fcfs_em else 0.0,
                 "seen_within_30_min_rate": round(float(np.mean(np.asarray(fcfs_em) <= 30)), 4) if fcfs_em else 0.0},
        "urgency_prioritized": {**_stats(urg_em), "seen_within_15_min_rate": round(float(np.mean(np.asarray(urg_em) <= 15)), 4) if urg_em else 0.0,
                                "seen_within_30_min_rate": round(float(np.mean(np.asarray(urg_em) <= 30)), 4) if urg_em else 0.0},
    }
    emergency["reduction_mean_minutes"] = round(emergency["fcfs"]["mean"] - emergency["urgency_prioritized"]["mean"], 2)
    emergency["reduction_median_minutes"] = round(emergency["fcfs"]["median"] - emergency["urgency_prioritized"]["median"], 2)
    emergency["reduction_p90_minutes"] = round(emergency["fcfs"]["p90"] - emergency["urgency_prioritized"]["p90"], 2)
    emergency["reduction_mean_percent"] = round(100.0 * emergency["reduction_mean_minutes"] / emergency["fcfs"]["mean"], 1) if emergency["fcfs"]["mean"] > 0 else 0.0

    overall = {
        "n_visits": int(len(df)), "fcfs": _stats(fcfs_all), "urgency_prioritized": _stats(urg_all),
        "reduction_mean_minutes": round(float(np.mean(fcfs_all) - np.mean(urg_all)), 2),
        "non_emergency_fcfs_mean": round(float(non_em["fcfs_wait_min"].mean()), 2),
        "non_emergency_urgency_mean": round(float(non_em["urgency_wait_min"].mean()), 2),
        "non_emergency_increase_minutes": round(float(non_em["urgency_wait_min"].mean() - non_em["fcfs_wait_min"].mean()), 2),
    }

    by_day = []
    for day, grp in df.groupby("opd_date_parsed"):
        e = grp[grp["true_emergency"] == 1]
        by_day.append({
            "date": str(day), "visits": int(len(grp)), "true_emergencies": int(len(e)),
            "fcfs_emergency_mean_wait": round(float(e["fcfs_wait_min"].mean()), 1) if len(e) else 0.0,
            "urgency_emergency_mean_wait": round(float(e["urgency_wait_min"].mean()), 1) if len(e) else 0.0,
            "fcfs_all_mean_wait": round(float(grp["fcfs_wait_min"].mean()), 1),
            "urgency_all_mean_wait": round(float(grp["urgency_wait_min"].mean()), 1),
        })
    by_day.sort(key=lambda x: x["date"])

    by_priority = []
    for lvl in [1, 2, 3, 4, 5]:
        g = df[df["priority"] == lvl]
        by_priority.append({
            "priority": lvl, "name": {1: "Resuscitation", 2: "Emergency", 3: "Urgent", 4: "Less Urgent", 5: "Non-Urgent"}[lvl],
            "n": int(len(g)),
            "fcfs_mean_wait": round(float(g["fcfs_wait_min"].mean()), 1) if len(g) else 0.0,
            "urgency_mean_wait": round(float(g["urgency_wait_min"].mean()), 1) if len(g) else 0.0,
        })

    out = {
        "simulated": True,
        "title": "Queue simulation: first-come-first-served vs urgency-prioritized",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "source": "data/arrival_log.csv joined to labelled training visits (2026-08-03 to 2026-08-29)",
        "method": (
            "Deterministic discrete-event simulation. Each OPD day is replayed with 2 doctors from 08:00, using the "
            "recorded consult_minutes. FCFS starts come from arrival_log.fcfs_consult_start_ts. The urgency queue uses "
            "TRIAGE AI predicted triage levels as non-preemptive priorities (ABSTAIN = top priority). True emergency "
            "labels are used only to summarise waiting times."
        ),
        "assumptions": [
            "Two doctors at the first-contact desk, starting at 08:00 (same as the pack's FCFS simulation).",
            "Consult duration is independent of condition and equals the recorded consult_minutes.",
            "Urgency priority comes from real TRIAGE AI predictions, not from ground-truth labels.",
            "No breaks, no emergencies arriving by ambulance bypassing the queue, and no doctor hand-offs.",
            "This is a simulation on synthetic data. It is not a measured hospital outcome or a clinical guarantee.",
        ],
        "parameters": {"doctors": DOCTORS, "opd_start": "08:00", "n_days": int(df["opd_date_parsed"].nunique())},
        "emergency": emergency,
        "overall": overall,
        "by_day": by_day,
        "by_priority": by_priority,
        "notice": "SIMULATED RESULTS — synthetic data, hypothetical queue policy. Not for clinical or operational decisions.",
        "elapsed_seconds": round(time.time() - started, 1),
    }
    if write:
        ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
        SIM_PATH.write_text(json.dumps(out, indent=2), encoding="utf-8")
    return out


def load_simulation() -> dict[str, Any]:
    if SIM_PATH.exists():
        return json.loads(SIM_PATH.read_text(encoding="utf-8"))
    return build_simulation(write=True)


if __name__ == "__main__":
    result = build_simulation()
    e = result["emergency"]
    print(f"SIMULATED: true emergencies n={e['n_true_emergencies']}")
    print(f"  FCFS mean wait: {e['fcfs']['mean']} min | urgency mean wait: {e['urgency_prioritized']['mean']} min")
    print(f"  reduction: {e['reduction_mean_minutes']} min ({e['reduction_mean_percent']}%) | within 15 min: {e['fcfs']['seen_within_15_min_rate']:.1%} -> {e['urgency_prioritized']['seen_within_15_min_rate']:.1%}")
    print(f"Wrote {SIM_PATH}")

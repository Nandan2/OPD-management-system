"""Idempotent loader for the 7 synthetic OPD datasets & reference files into SQLite.

Usage from FULL_CODE/backend:
    python -m app.dataset_loader
    python -m app.dataset_loader --force
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import DATA_DIR
from .database import engine, init_db

logger = logging.getLogger("triage-ai.dataset-loader")

DATASET_FILES: dict[str, tuple[str, str]] = {
    "departments": ("departments.csv", "departments"),
    "red_flag_codes": ("red_flag_codes.csv", "red_flag_codes"),
    "triage_primer": ("triage_primer.md", "reference_docs"),
    "arrival_log": ("arrival_log.csv", "arrival_log"),
    "intake_train": ("intake_train.csv", "intake_train"),
    "train_labels": ("train_labels.csv", "train_labels"),
    "intake_test": ("intake_test.csv", "intake_test"),
}


def _sha256_and_size(path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
            size += len(chunk)
    return digest.hexdigest(), size


def _to_int(value: str | None) -> int | None:
    if value is None:
        return None
    text = value.strip()
    if text == "":
        return None
    return int(text)


def _to_float(value: str | None) -> float | None:
    if value is None:
        return None
    text = value.strip()
    if text == "":
        return None
    return float(text)


def _to_opt_str(value: str | None) -> str | None:
    if value is None:
        return None
    text = value.strip()
    return text if text != "" else None


def _to_str(value: str | None) -> str:
    return "" if value is None else value.strip()


def _upsert_import_meta(
    cursor: Any,
    dataset_key: str,
    filename: str,
    sha256: str,
    row_count: int,
    byte_size: int,
    imported_at: str,
) -> None:
    cursor.execute(
        """
        INSERT INTO dataset_imports (dataset_key, filename, sha256, row_count, byte_size, imported_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(dataset_key) DO UPDATE SET
            filename = excluded.filename,
            sha256 = excluded.sha256,
            row_count = excluded.row_count,
            byte_size = excluded.byte_size,
            imported_at = excluded.imported_at
        """,
        (dataset_key, filename, sha256, row_count, byte_size, imported_at),
    )


def _current_table_count(cursor: Any, dataset_key: str, table: str) -> int:
    if dataset_key == "triage_primer":
        cursor.execute("SELECT COUNT(*) FROM reference_docs WHERE doc_key = ?", ("triage_primer",))
    else:
        cursor.execute(f"SELECT COUNT(*) FROM {table}")
    return int(cursor.fetchone()[0])


def _load_intake_rows(path: Path) -> list[tuple[Any, ...]]:
    rows: list[tuple[Any, ...]] = []
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            rows.append(
                (
                    _to_str(row["visit_id"]),
                    _to_str(row["arrival_ts"]),
                    _to_int(row.get("age_years")),
                    _to_int(row.get("age_months")),
                    _to_opt_str(row.get("sex")),
                    _to_opt_str(row.get("pregnant")),
                    _to_opt_str(row.get("arrival_mode")),
                    _to_float(row.get("bp_systolic")),
                    _to_float(row.get("bp_diastolic")),
                    _to_float(row.get("pulse_bpm")),
                    _to_float(row.get("temp_c")),
                    _to_float(row.get("spo2_pct")),
                    _to_str(row.get("chief_complaint")),
                    _to_str(row.get("known_conditions")),
                    _to_str(row.get("current_medications")),
                )
            )
    return rows


def sync_datasets_to_db(data_dir: Path | None = None, force: bool = False) -> dict[str, Any]:
    """Ensure all 7 dataset/reference files are synced into dedicated SQLite tables."""
    target_dir = Path(data_dir) if data_dir is not None else DATA_DIR
    init_db()

    summary: dict[str, Any] = {
        "data_dir": str(target_dir),
        "force": force,
        "imported": {},
        "skipped": {},
        "missing": [],
        "table_counts": {},
    }

    if not target_dir.exists():
        summary["missing"] = [filename for filename, _ in DATASET_FILES.values()]
        logger.warning("Dataset directory does not exist: %s", target_dir)
        return summary

    file_meta: dict[str, tuple[Path, str, int]] = {}
    for key, (filename, _table) in DATASET_FILES.items():
        path = target_dir / filename
        if path.is_file():
            sha256, byte_size = _sha256_and_size(path)
            file_meta[key] = (path, sha256, byte_size)
        else:
            summary["missing"].append(filename)

    now_iso = datetime.now().isoformat(sep=" ", timespec="microseconds")

    raw_conn = engine.raw_connection()
    try:
        cursor = raw_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")

        cursor.execute("SELECT dataset_key, sha256, row_count, byte_size FROM dataset_imports")
        existing_meta = {
            row[0]: {"sha256": row[1], "row_count": int(row[2]), "byte_size": int(row[3])}
            for row in cursor.fetchall()
        }

        needs_reload: dict[str, bool] = {}
        for key, (_filename, table) in DATASET_FILES.items():
            if key not in file_meta:
                needs_reload[key] = False
                continue
            _path, sha256, byte_size = file_meta[key]
            meta = existing_meta.get(key)
            current_count = _current_table_count(cursor, key, table)
            up_to_date = (
                not force
                and meta is not None
                and meta["sha256"] == sha256
                and meta["byte_size"] == byte_size
                and meta["row_count"] == current_count
                and current_count > 0
            )
            needs_reload[key] = not up_to_date

        # Because train_labels has a foreign key ON DELETE CASCADE to intake_train,
        # reloading intake_train must reload train_labels in the same transaction.
        if needs_reload.get("intake_train") and "train_labels" in file_meta:
            needs_reload["train_labels"] = True

        cursor.execute("BEGIN")
        try:
            # 1. departments
            if needs_reload.get("departments"):
                path, sha256, byte_size = file_meta["departments"]
                with path.open("r", encoding="utf-8", newline="") as f:
                    rows = [(_to_str(r["department"]), _to_str(r.get("typical_complaints"))) for r in csv.DictReader(f)]
                cursor.execute("DELETE FROM departments")
                cursor.executemany(
                    "INSERT INTO departments (department, typical_complaints) VALUES (?, ?)",
                    rows,
                )
                _upsert_import_meta(cursor, "departments", path.name, sha256, len(rows), byte_size, now_iso)
                summary["imported"]["departments"] = len(rows)

            # 2. red_flag_codes
            if needs_reload.get("red_flag_codes"):
                path, sha256, byte_size = file_meta["red_flag_codes"]
                with path.open("r", encoding="utf-8", newline="") as f:
                    rows = [(_to_str(r["code"]), _to_str(r.get("definition"))) for r in csv.DictReader(f)]
                cursor.execute("DELETE FROM red_flag_codes")
                cursor.executemany(
                    "INSERT INTO red_flag_codes (code, definition) VALUES (?, ?)",
                    rows,
                )
                _upsert_import_meta(cursor, "red_flag_codes", path.name, sha256, len(rows), byte_size, now_iso)
                summary["imported"]["red_flag_codes"] = len(rows)

            # 3. triage_primer -> reference_docs
            if needs_reload.get("triage_primer"):
                path, sha256, byte_size = file_meta["triage_primer"]
                content = path.read_text(encoding="utf-8")
                first_line = next((ln.strip().lstrip("#").strip() for ln in content.splitlines() if ln.strip()), path.stem)
                cursor.execute(
                    """
                    INSERT INTO reference_docs (doc_key, filename, title, content, sha256, byte_size, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(doc_key) DO UPDATE SET
                        filename = excluded.filename,
                        title = excluded.title,
                        content = excluded.content,
                        sha256 = excluded.sha256,
                        byte_size = excluded.byte_size,
                        updated_at = excluded.updated_at
                    """,
                    ("triage_primer", path.name, first_line[:200], content, sha256, byte_size, now_iso),
                )
                _upsert_import_meta(cursor, "triage_primer", path.name, sha256, 1, byte_size, now_iso)
                summary["imported"]["triage_primer"] = 1

            # 4. arrival_log
            if needs_reload.get("arrival_log"):
                path, sha256, byte_size = file_meta["arrival_log"]
                with path.open("r", encoding="utf-8", newline="") as f:
                    rows = [
                        (
                            _to_str(r["visit_id"]),
                            _to_str(r["opd_date"]),
                            int(r["token_no"]),
                            _to_str(r["arrival_ts"]),
                            float(r["consult_minutes"]),
                            _to_str(r["fcfs_consult_start_ts"]),
                        )
                        for r in csv.DictReader(f)
                    ]
                cursor.execute("DELETE FROM arrival_log")
                cursor.executemany(
                    """
                    INSERT INTO arrival_log (visit_id, opd_date, token_no, arrival_ts, consult_minutes, fcfs_consult_start_ts)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                _upsert_import_meta(cursor, "arrival_log", path.name, sha256, len(rows), byte_size, now_iso)
                summary["imported"]["arrival_log"] = len(rows)

            # 5 & 6. intake_train + train_labels (FK-safe order)
            if needs_reload.get("intake_train") or needs_reload.get("train_labels"):
                if needs_reload.get("train_labels"):
                    cursor.execute("DELETE FROM train_labels")
                if needs_reload.get("intake_train"):
                    path, sha256, byte_size = file_meta["intake_train"]
                    rows = _load_intake_rows(path)
                    cursor.execute("DELETE FROM intake_train")
                    cursor.executemany(
                        """
                        INSERT INTO intake_train (
                            visit_id, arrival_ts, age_years, age_months, sex, pregnant, arrival_mode,
                            bp_systolic, bp_diastolic, pulse_bpm, temp_c, spo2_pct,
                            chief_complaint, known_conditions, current_medications
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        rows,
                    )
                    _upsert_import_meta(cursor, "intake_train", path.name, sha256, len(rows), byte_size, now_iso)
                    summary["imported"]["intake_train"] = len(rows)
                if needs_reload.get("train_labels"):
                    path, sha256, byte_size = file_meta["train_labels"]
                    with path.open("r", encoding="utf-8", newline="") as f:
                        rows = [
                            (
                                _to_str(r["visit_id"]),
                                int(r["triage_level"]),
                                _to_str(r["department"]),
                                int(r["true_emergency"]),
                                _to_str(r.get("red_flags")),
                                int(r["assessable"]),
                            )
                            for r in csv.DictReader(f)
                        ]
                    cursor.executemany(
                        """
                        INSERT INTO train_labels (
                            visit_id, triage_level, department, true_emergency, red_flags, assessable
                        ) VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        rows,
                    )
                    _upsert_import_meta(cursor, "train_labels", path.name, sha256, len(rows), byte_size, now_iso)
                    summary["imported"]["train_labels"] = len(rows)

            # 7. intake_test
            if needs_reload.get("intake_test"):
                path, sha256, byte_size = file_meta["intake_test"]
                rows = _load_intake_rows(path)
                cursor.execute("DELETE FROM intake_test")
                cursor.executemany(
                    """
                    INSERT INTO intake_test (
                        visit_id, arrival_ts, age_years, age_months, sex, pregnant, arrival_mode,
                        bp_systolic, bp_diastolic, pulse_bpm, temp_c, spo2_pct,
                        chief_complaint, known_conditions, current_medications
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                _upsert_import_meta(cursor, "intake_test", path.name, sha256, len(rows), byte_size, now_iso)
                summary["imported"]["intake_test"] = len(rows)

            raw_conn.commit()
        except Exception:
            raw_conn.rollback()
            raise

        for key, (_filename, table) in DATASET_FILES.items():
            count = _current_table_count(cursor, key, table)
            summary["table_counts"][table if key != "triage_primer" else "reference_docs"] = count
            if key in file_meta and key not in summary["imported"]:
                summary["skipped"][key] = count
        cursor.execute("SELECT COUNT(*) FROM dataset_imports")
        summary["table_counts"]["dataset_imports"] = int(cursor.fetchone()[0])
    finally:
        raw_conn.close()

    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Load H1 OPD datasets and reference files into SQLite.")
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR, help="Directory containing the 7 dataset/reference files.")
    parser.add_argument("--force", action="store_true", help="Reload all datasets even if SHA-256 and counts match.")
    args = parser.parse_args()
    result = sync_datasets_to_db(data_dir=args.data_dir, force=args.force)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

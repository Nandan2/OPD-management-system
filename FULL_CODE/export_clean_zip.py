#!/usr/bin/env python3
"""Create a clean project ZIP archive excluding secrets (.env), caches, node_modules, frontend dist, dataset files, and runtime DBs."""
from __future__ import annotations

import os
import sys
import zipfile
from pathlib import Path

EXCLUDED_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "data", "dist"}
EXCLUDED_FILE_NAMES = {".env"}
EXCLUDED_SUFFIXES = (".pyc", ".pyo", ".db", ".db-wal", ".db-shm", ".log", ".zip")


def _is_excluded_file(path: Path) -> bool:
    name = path.name
    if name in EXCLUDED_FILE_NAMES:
        return True
    if name.startswith(".env.") and name != ".env.example":
        return True
    if name.endswith(EXCLUDED_SUFFIXES):
        return True
    return False


def build_clean_zip(project_root: Path, out_zip: Path) -> int:
    count = 0
    tmp_zip = out_zip.with_suffix(".zip.tmp")
    with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(project_root):
            cur = Path(dirpath)
            rel_dir = cur.relative_to(project_root)
            pruned = []
            for d in dirnames:
                if d in {".git", "node_modules", "__pycache__", ".venv", "venv"}:
                    continue
                # Exclude top-level dataset folder `data/` and `FULL_CODE/backend/data/`
                if d == "data" and (rel_dir == Path(".") or "backend" in rel_dir.parts):
                    continue
                # Exclude frontend build output `FULL_CODE/frontend/dist/`
                if d == "dist" and "frontend" in rel_dir.parts:
                    continue
                pruned.append(d)
            dirnames[:] = pruned

            for fname in filenames:
                fpath = cur / fname
                if _is_excluded_file(fpath):
                    continue
                arcname = Path(project_root.name) / fpath.relative_to(project_root)
                zf.write(fpath, arcname.as_posix())
                count += 1
    tmp_zip.replace(out_zip)
    return count


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else root.parent / f"{root.name}.zip"
    n = build_clean_zip(root, out)
    print(f"Created {out} ({n} files)")

"""TRIAGE AI FastAPI application entry point."""
from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
FULL_CODE_DIR = BACKEND_DIR.parent
if str(FULL_CODE_DIR) not in sys.path:
    sys.path.insert(0, str(FULL_CODE_DIR))

from fastapi import FastAPI, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402

from app.config import ARTIFACT_DIR, CORS_ORIGINS, FRONTEND_DIST  # noqa: E402
from app.database import SessionLocal, init_db  # noqa: E402
from app.dataset_loader import sync_datasets_to_db  # noqa: E402
from app.routers import analytics, auth, datasets, demo, patients, queue  # noqa: E402
from app.services import seed_database  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
logger = logging.getLogger("triage-ai")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    try:
        ds_summary = sync_datasets_to_db()
        if ds_summary["imported"]:
            logger.info("Imported datasets into SQLite: %s", ds_summary["imported"])
        else:
            logger.info("Datasets already up to date in SQLite: %s", ds_summary["skipped"])
        if ds_summary["missing"]:
            logger.warning("Missing dataset files in %s: %s", ds_summary["data_dir"], ds_summary["missing"])
    except Exception:  # noqa: BLE001
        logger.exception("Dataset sync failed; the API will still start.")
    if not (ARTIFACT_DIR / "meta.json").exists():
        logger.warning("Model artifacts are missing at %s. Run 'python -m triage_ml.train' from FULL_CODE.", ARTIFACT_DIR)
    else:
        try:
            with SessionLocal() as db:
                created = seed_database(db)
                if created:
                    logger.info("Seeded %s synthetic patients with real AI assessments.", created)
        except Exception:  # noqa: BLE001
            logger.exception("Database seeding failed; the API will still start.")
    yield


app = FastAPI(
    title="TRIAGE AI API",
    version="1.0.0",
    description=(
        "Clinician-assisting OPD triage decision support for the ZENITH '26 Healthcare Hackathon (HC-01 / H1). "
        "Synthetic data only. Not for clinical use. A nurse confirms or overrides every recommendation."
    ),
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    parts = []
    for err in exc.errors():
        loc = ".".join(str(x) for x in err.get("loc", []) if x not in {"body", "query", "path"})
        msg = str(err.get("msg", "Invalid value")).replace("Value error, ", "")
        parts.append(f"{loc}: {msg}" if loc else msg)
    return JSONResponse(status_code=422, content={"detail": "; ".join(parts) or "Invalid request."})


app.include_router(auth.router)
app.include_router(patients.router)
app.include_router(queue.router)
app.include_router(analytics.router)
app.include_router(datasets.router)
app.include_router(demo.router)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    return {
        "status": "ok",
        "service": "TRIAGE AI API",
        "model_available": (ARTIFACT_DIR / "meta.json").exists(),
        "validation_report_available": (ARTIFACT_DIR / "validation_metrics.json").exists(),
        "notice": "Synthetic hackathon prototype. Clinician-assisting only. Not for clinical use.",
    }


@app.get("/api/meta", tags=["system"])
def meta_public() -> dict:
    from app.routers.patients import meta

    return meta()


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend(full_path: str):
    """Serve the built React app when present, with SPA fallback to index.html."""
    if full_path.startswith("api/"):
        return JSONResponse(status_code=404, content={"detail": "API route not found."})
    dist = FRONTEND_DIST.resolve()
    index = dist / "index.html"
    if not index.exists():
        return JSONResponse(status_code=200, content={
            "service": "TRIAGE AI API",
            "message": "Frontend build not found. Run 'npm install && npm run build' in FULL_CODE/frontend, or use the Vite dev server.",
            "docs": "/docs",
            "health": "/api/health",
        })
    if full_path:
        candidate = (dist / full_path).resolve()
        if dist in candidate.parents and candidate.is_file():
            return FileResponse(candidate)
    return FileResponse(index)

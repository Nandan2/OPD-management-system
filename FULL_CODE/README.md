# FULL_CODE — TRIAGE AI implementation guide

This folder contains the complete working implementation: ML pipeline, FastAPI backend, React frontend and smoke test.

For the product overview, demo credentials, metrics and safety notes, read the top-level [`../README.md`](../README.md).

## Layout

```text
FULL_CODE/
├── triage_ml/          shared ML + safety rules + training + simulation
├── backend/            FastAPI app, SQLite persistence, seed data
├── frontend/           React + TypeScript + Tailwind + Recharts UI
└── tests/              end-to-end smoke test
```

## Run

```bash
# from FULL_CODE
python -m pip install -r backend/requirements.txt

# optional: retrain (about 13 minutes)
python -m triage_ml.train
python -m triage_ml.simulate

# start the complete app (serves frontend/dist)
cd backend
python run.py
```

Open **http://127.0.0.1:8000**.

Demo credentials are configured in `backend/app/config.py` (overridable via `TRIAGE_DEMO_PASSWORD` and `TRIAGE_ADMIN_PASSWORD`) and accessible via the quick demo buttons on the login page.

## Frontend development

```bash
cd frontend
npm install
npm run dev       # http://127.0.0.1:5173, proxies /api to :8000
npm run build     # writes frontend/dist, served by FastAPI
```

## Tests

Unit tests (no running server required):

```bash
python -m unittest tests/test_core.py -v
```

End-to-end smoke test (with the backend running):

```bash
python tests/smoke_test.py
```

## ML artifacts

`triage_ml/artifacts/` contains:

- `level_model.json` — XGBoost 5-level model
- `dept_model.json` — XGBoost department model
- `flags/*.json` — 30 one-vs-rest red-flag models
- `embedder.joblib` — TF-IDF word + character n-grams → SVD 160
- `meta.json` — feature list, thresholds, decision parameters
- `validation_metrics.json` — official `evaluate.py` report on the time holdout
- `validation_predictions.csv` — holdout predictions
- `simulation.json` — FCFS vs urgency queue simulation
- `training_summary.json` — compact metric summary

## Safety boundary

`triage_ml/rules.py` is the deterministic safety layer. It is separate from the ML models and is called by both batch prediction and the live API. It handles:

- believable-vital cleaning (BP 0/0, Fahrenheit, SpO2 typos)
- primer section 8 critical-vital escalation
- primer section 7 ABSTAIN gate
- high-precision complaint red flags
- safety floors that can raise urgency but never lower it

The nurse remains the final decision-maker. All records are synthetic. Not for clinical use.

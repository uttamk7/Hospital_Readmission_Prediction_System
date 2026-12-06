# Hospital Readmission Prediction System

Predicts the risk that a diabetic inpatient is **readmitted within 30 days of discharge**. It trains and compares **Logistic Regression, Random Forest and Gradient Boosting** on real EHR data from 130 US hospitals. The selected model is served behind a secured **FastAPI** backend with calibrated probabilities, per-patient SHAP explanations, batch scoring and a fairness audit, and a **React** dashboard sits on top.

> MAHE MSc Data Science capstone (MDS 6208, Annexure-5B problem statement). **Research prototype, not a medical device.**

| | |
|---|---|
| Dataset | UCI *Diabetes 130-US Hospitals 1999–2008*: 101,766 encounters, 71,518 patients (CC BY 4.0) |
| Label | Readmitted `<30` days = 1; `>30` and `NO` = 0 (11.4% positive) |
| Validation | Patient-grouped 80/20 hold-out + 5-fold `StratifiedGroupKFold` (no patient in both train and test) |
| Models | Logistic Regression · Random Forest · HistGradientBoosting, with randomized hyper-parameter search |
| Outputs | Calibrated risk, risk tier, percentile, top SHAP drivers, follow-up suggestions |
| Stack | Python 3.12 · scikit-learn 1.9 · SHAP · FastAPI · SQLAlchemy 2 + Alembic · PostgreSQL · React 19 + Vite + Tailwind 4 · Docker |

## Results (held-out test set, 19,773 encounters)

<!-- RESULTS:START -->
| Model | CV ROC-AUC | Test ROC-AUC (95% CI) | PR-AUC | Brier | Recall | Precision | Lift@10% |
|---|---|---|---|---|---|---|---|
| Logistic Regression | 0.663 ± 0.004 | 0.673 [0.661, 0.684] | 0.226 | 0.0959 | 0.627 | 0.173 | 2.28× |
| Random Forest | 0.670 ± 0.005 | 0.677 [0.666, 0.688] | 0.234 | 0.0955 | 0.623 | 0.178 | 2.34× |
| Gradient Boosting **(selected)** | 0.671 ± 0.004 | 0.677 [0.666, 0.689] | 0.240 | 0.0953 | 0.613 | 0.179 | 2.42× |

Key findings:
- **The three models are statistically indistinguishable** on discrimination (paired-bootstrap p = 0.11–0.85). Gradient Boosting was selected on cross-validated ROC-AUC and also has the best PR-AUC and top-decile lift. This matches published work: on administrative data a well-regularised logistic regression is close to tree ensembles.
- **Prior inpatient admissions and discharge destination dominate** the SHAP explanations. Removing prior-utilisation features costs 0.039 AUC (experiment X4).
- **Class weighting beats SMOTE.** SMOTENC lowered Gradient Boosting AUC from 0.671 to 0.649. Weighting leaves ranking unchanged and, with Platt calibration, gives honest probabilities (Brier ≈ 0.095).
- **Race carries no predictive signal here.** Dropping it changes AUC by +0.0003, but subgroup recall still differs (see the fairness tables).
- At the operating threshold (Youden's J on out-of-fold predictions) the selected model flags about 39% of discharges, catches about 61% of readmissions, and is right about 1 time in 5.6.
<!-- RESULTS:END -->

Full tables (cross-validation, confidence intervals, pairwise tests, hyper-parameters, SHAP drivers, odds ratios, fairness by gender/race/age, SMOTE and ablation experiments): **[docs/RESULTS.md](docs/RESULTS.md)**. It is regenerated from the model registry by `python -m readmission_ml.report`, so the numbers are never typed by hand.

## Architecture

```mermaid
flowchart LR
    subgraph Offline["Offline ML pipeline  (backend/readmission_ml)"]
        RAW[(UCI CSV)] --> CLEAN[Cohort rules + label]
        CLEAN --> SPLIT[Patient-grouped split]
        SPLIT --> SEARCH[LR / RF / GB<br/>RandomizedSearchCV<br/>StratifiedGroupKFold]
        SEARCH --> CAL[Platt calibration<br/>on out-of-fold preds]
        CAL --> EVAL[Test metrics + bootstrap CI<br/>SHAP · fairness · figures]
        EVAL --> REG[(Versioned model registry<br/>model.joblib + model_card.json)]
    end
    subgraph Online["Serving"]
        WEB[React SPA<br/>nginx] -->|/api/v1 JWT| API[FastAPI<br/>multi-worker]
        API --> MM[Model manager<br/>score + explain]
        MM --> REG
        API --> DB[(PostgreSQL<br/>users · patients · predictions<br/>batch jobs · audit log)]
        API --> PROM[/metrics<br/>Prometheus/]
    end
```

Design decisions worth noting:
- **One feature function for training and serving.** `readmission_ml.features.engineer` is the first step of every saved pipeline, so the API sends raw fields and cannot drift from training.
- **No leakage.** The split and every CV fold are grouped by `patient_nbr`. SMOTE (in the experiments) runs only inside training folds. Thresholds and calibration are fitted on out-of-fold predictions. The test set is never used for model selection.
- **Calibrated probabilities.** Class weighting inflates probabilities, so a Platt map fitted on out-of-fold predictions restores the probability scale without changing ROC-AUC.
- **Model governance.** Every version has a model card: data hash, cohort, hyper-parameters, CV and test metrics with CIs, threshold rationale, intended use and limitations. Admins can switch the active model at runtime, and the switch is audited.
- **Security.** Argon2 password hashing, JWT with roles (admin / clinician / analyst), a login rate limit, audit logging of every prediction and admin action, security headers, and startup checks that refuse default secrets in production.

Detailed design documents: [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) and [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md).

## Quick start (local development)

Prerequisites: Python 3.12 with [uv](https://docs.astral.sh/uv/), Node 20+.

```bash
make setup          # uv sync (backend) + npm ci (frontend)
make data           # download the UCI dataset into backend/data/raw
make train          # ~20-30 min on a laptop: trains LR/RF/GB, writes backend/models/registry
make experiments    # optional: SMOTE vs class weights + ablations (~10 min)
make api            # FastAPI on http://localhost:8000  (docs: /api/v1/docs)
make web            # React dev server on http://localhost:5173
```

Demo accounts (seeded when `SEED_DEMO_USERS=true`):

| Role | Email | Password | Can |
|---|---|---|---|
| Admin | admin@readmit.demo | Admin@12345 (dev) / from `.env` (Docker) | everything, plus users, model activation, audit log |
| Clinician | clinician@readmit.demo | Demo@12345 | score patients, batch scoring, view everything |
| Analyst | analyst@readmit.demo | Demo@12345 | view models, explainability, fairness, data; what-if |

To populate the dashboard for a presentation with real held-out test encounters, run `cd backend && .venv/bin/python -m app.cli seed-demo --rows 400`.

## Production deployment (Docker Compose)

```bash
make env            # creates .env with generated DB password, JWT secret and admin password
make train          # the image bakes in backend/models/registry
docker compose up -d --build
open http://localhost:8080
```

The stack:
- **db**: PostgreSQL 16 with a named volume.
- **backend**: non-root image with locked dependencies (`uv.lock`). It runs `alembic upgrade head` on start, then uvicorn with `WEB_CONCURRENCY` workers. It has a readiness health check and JSON logs, and its port is bound to localhost only.
- **frontend**: nginx serving the Vite build, proxying `/api` to the backend, with gzip, immutable asset caching and security headers.
- **trainer** (profile `train`): retrains inside the container with `docker compose --profile train run --rm trainer`.

Operations:

| Task | Command |
|---|---|
| Health / readiness | `GET /api/v1/health`, `GET /api/v1/health/ready` (503 until the DB and model are ready) |
| Metrics | `GET /metrics` (requests, latency, predictions by tier, batch jobs, active model) |
| Create or reset an admin | `docker compose exec backend python -m app.cli create-admin --email ... --password ...` |
| Register newly trained models | restart the backend, or `python -m app.cli sync-registry` |
| Switch the active model | Models page → *Activate* (admin), or `POST /api/v1/models/{id}/activate` |
| Migrations | `alembic upgrade head` (runs automatically in the container) |

Production checklist: put TLS in front (reverse proxy or load balancer), set `CORS_ORIGINS` to your domain, set `SEED_DEMO_USERS=false`, back up the Postgres volume, and keep real patient data out of the system unless you have the approvals and safeguards that requires.

## API overview

Interactive docs at `/api/v1/docs`. Main endpoints:

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` · `/auth/token` | JWT sign-in (JSON / OAuth2 form) |
| POST | `/predict` | Score one encounter: probability, tier, percentile, SHAP drivers, recommendations (stored + audited) |
| POST | `/predict/what-if` | Compare an encounter with modified values (not stored) |
| POST | `/predict/batch` | Upload a CSV (≤ 10k rows) → background job; `GET /predict/batch/{id}`, `/results`, `/download` |
| GET | `/predictions`, `/patients/{ref}` | History with filters; patient risk timeline |
| GET | `/models`, `/models/compare`, `/models/{id}/curves`, `/thresholds`, `/card` | Registry, comparison, ROC/PR/calibration, confusion matrix per threshold, model card |
| POST | `/models/{id}/activate` | Switch the serving model (admin) |
| GET | `/explain/global/{id}`, `/analytics/fairness/{id}` | SHAP importance, odds ratios, subgroup audit |
| GET | `/analytics/summary`, `/analytics/eda`, `/analytics/experiments` | Dashboard KPIs, EDA, experiments |
| GET | `/meta/schema`, `/meta/icd9`, `/meta/examples`, `/meta/about` | Form definition, ICD-9 search, demo examples, governance facts |
| GET/POST/PATCH | `/admin/users`, `/admin/audit`, `/admin/system` | User management, audit trail, runtime info |

## Testing and quality

```bash
make test     # backend: 101 pytest tests (unit, ML behaviour, API); frontend: 31 Vitest tests
make lint     # ruff + oxlint + tsc
```

The backend tests train a small registry on a committed 3,000-patient sample (`backend/tests/fixtures`), so CI needs no download. They cover:
- the ICD-9 grouping and feature contract
- cohort rules and leakage checks (no patient overlap)
- calibration preserving AUC
- threshold strategies
- directional behaviour (more prior admissions → higher risk)
- train/serve parity (API output equals the saved pipeline's prediction)
- auth, roles and rate limiting
- validation errors and the full batch lifecycle
- model activation, admin and audit
- production config guards

To run the suite against PostgreSQL, point `TEST_DATABASE_URL` at an empty database. CI (`.github/workflows/ci.yml`) runs lint and tests, runs the migrations against a Postgres service, and lints, tests and builds the frontend.

## Repository layout

```
├── BACKEND_ARCHITECTURE.md / FRONTEND_ARCHITECTURE.md   design documents (capstone plan)
├── docs/RESULTS.md                    generated results for the report
├── docker-compose.yml  Makefile  .env.example  .github/workflows/ci.yml
├── backend/
│   ├── readmission_ml/                ML package: ingest, clean, features, preprocess, models,
│   │                                  calibration, evaluate, explain, fairness, eda, figures,
│   │                                  train, experiments, report, registry
│   ├── app/                           FastAPI: core (config, security, logging, metrics), db, schemas,
│   │                                  services (model manager, batch, analytics), api/v1, cli
│   ├── alembic/                       database migrations
│   ├── models/registry/               versioned models, model cards, curves, SHAP, fairness, figures
│   ├── tests/                         unit, ml, api tests + fixture sample
│   └── Dockerfile
└── frontend/                          React + TypeScript app, Dockerfile, nginx.conf
```

## Limitations

- Diabetic inpatients from US hospitals in 1999–2008. Performance will differ in other populations and eras, and the model must be re-validated locally before any use.
- Administrative fields only: no vitals, detailed labs, social determinants or clinical notes. That caps discrimination (ROC-AUC ≈ 0.68, in line with published work on this dataset).
- Readmissions to hospitals outside the network are not observed.
- Subgroup performance varies (see the fairness tables). Groups with fewer than 100 encounters are too small to judge.

## Citation

Strack B, DeShazo JP, Gennings C, et al. *Impact of HbA1c Measurement on Hospital Readmission Rates: Analysis of 70,000 Clinical Database Patient Records.* BioMed Research International, 2014: 781670. Data: UCI Machine Learning Repository, Diabetes 130-US Hospitals for Years 1999–2008 (CC BY 4.0).

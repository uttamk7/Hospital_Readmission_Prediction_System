# Hospital Readmission Prediction System
## Part 1 of 2 — Backend, Data & Machine-Learning Architecture

> **Companion file:** [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) covers the web UI.
> This file covers everything else: capstone context, prior work, datasets, the ML pipeline (Logistic Regression, Random Forest, Gradient Boosting), the FastAPI backend, the database, testing, deployment and the full phase-by-phase plan.

> **As built (Nov 2026).** The system in `backend/` and `frontend/` implements this plan. See [README.md](README.md) to run it and [docs/RESULTS.md](docs/RESULTS.md) for the generated results. Differences from the plan below:
> - **Library versions:** scikit-learn 1.9 / pandas 3.1 / Python 3.12. Logistic regression uses `l1_ratio` (the `penalty` argument is deprecated). The search covers L2 via `lbfgs` and L1 via `liblinear`.
> - **Calibration:** Platt scaling is fitted on *out-of-fold* training predictions (`readmission_ml/calibration.py`) instead of `CalibratedClassifierCV`. This keeps grouped folds and preserves ROC-AUC exactly.
> - **Threshold and tiers:** the threshold is Youden's J on out-of-fold predictions. Low = below the threshold, medium = above it, high = top decile of out-of-fold risk. Each value is stored in the model card.
> - **No notebooks:** EDA, statistical tests and all report figures are produced reproducibly by `readmission_ml/eda.py` and `figures.py` during `make train`. `readmission_ml/report.py` writes `docs/RESULTS.md`.
> - **Extra endpoints:** `POST /predict/what-if`, `GET /predict/sample-batch`, `GET /analytics/experiments`, `GET /analytics/figures/{name}`, `GET /meta/about`, `GET /admin/system`, and the `/metrics` Prometheus endpoint. There is also an operations CLI (`python -m app.cli`).
> - **Experiments** X2–X5 (imbalance handling, first-encounter design, utilisation and race ablations) are in `readmission_ml/experiments.py`.

---

## Table of Contents

**Part A — Context**
1. [Capstone context and what is graded](#1-capstone-context-and-what-is-graded)
2. [Problem statement, research questions, objectives](#2-problem-statement-research-questions-objectives)
3. [Prior work: verified reference projects and literature](#3-prior-work-verified-reference-projects-and-literature)
4. [Dataset strategy](#4-dataset-strategy)

**Part B — Architecture**
5. [System architecture](#5-system-architecture)
6. [Technology stack](#6-technology-stack)
7. [Repository structure](#7-repository-structure)

**Part C — Phase-by-phase build plan**
8. [Master timeline (5 weeks)](#8-master-timeline-5-weeks)
9. [Phase 0 — Setup and admin](#phase-0--setup-and-admin)
10. [Phase 1 — Problem framing and literature review](#phase-1--problem-framing-and-literature-review)
11. [Phase 2 — Data acquisition and EDA](#phase-2--data-acquisition-and-exploratory-data-analysis)
12. [Phase 3 — Cleaning and feature engineering](#phase-3--cleaning-and-feature-engineering)
13. [Phase 4 — Modelling: LR, RF, GB](#phase-4--modelling-logistic-regression-random-forest-gradient-boosting)
14. [Phase 5 — Evaluation, calibration, explainability, fairness](#phase-5--evaluation-calibration-explainability-fairness)
15. [Phase 6 — Model packaging and registry](#phase-6--model-packaging-and-registry)
16. [Phase 7 — Backend API](#phase-7--backend-api-fastapi)
17. [Phase 8 — Integration, testing, Docker, deployment](#phase-8--integration-testing-docker-deployment)
18. [Phase 9 — Report and reflection video](#phase-9--report-and-reflection-video)

**Part D — Reference**
19. [API specification](#19-api-specification)
20. [Database schema](#20-database-schema)
21. [Configuration and environment variables](#21-configuration-and-environment-variables)
22. [Testing strategy](#22-testing-strategy)
23. [Security, privacy and ethics](#23-security-privacy-and-ethics)
24. [Risk register](#24-risk-register)
25. [Final submission checklist](#25-final-submission-checklist)
26. [References](#26-references)

---

# PART A — CONTEXT

## 1. Capstone context and what is graded

This problem statement comes **word for word** from the MAHE MDS capstone guidelines (the PDF in this folder), **Annexure-5B, Health sub-domain**:

> **Hospital Readmission Prediction System** — Build predictive ML models to identify patients at risk of readmission within 30 days. Apply Logistic Regression, Random Forest, and Gradient Boosting. Dataset: Hospital EHRs or open datasets like MIMIC-III.

Annexure-5B is the **Track 2 (Coursera Capstone)** problem list. That fixes several constraints:

| Item | Rule from guidelines | What it means for us |
|---|---|---|
| Duration | **5 weeks** for Step 2B | Plan in Section 8 fits 5 weeks with a buffer |
| Coursera course (mandatory) | Pick ONE from Annexure-5A that is linked to this problem: **"Build Decision Trees, SVMs, and Artificial Neural Networks" (CertNexus)** or **"Data Science in Stratified Healthcare and Precision Medicine" (University of Edinburgh)** | **20 marks.** No certificate → **zero for Step 2B and FAIL**. Start it in Week 1. Certificate must show the student's name. |
| Final Project Report | Annexure-6 format | **30 marks.** Sections: Introduction · Problem Statement · Methodology · Analysis and Results · Conclusion · References · Annexures · Declaration (signed) |
| Reflection video | Recorded **inside the LMS**, **≤ 10 minutes**, video only | **20 marks.** Three questions: motivation, approach/methodology, real-world application |
| GenAI declaration | Report's Declaration asks which GenAI tools were used and for what | Keep a running log of AI tool use from Day 1 (see Phase 0) |
| Submission window | Hard start and end dates; no late uploads | Aim to submit 3 days before the end date |

> **Note on the report template:** the Annexure-6 cover page says "MASTER OF BUSINESS ADMINISTRATION". That looks like a template carry-over. Confirm with the University Project Mentor (via "Ask Project Mentor" on the LMS) what degree name to print.

> **Note on teamwork:** the guidelines and the Declaration are written for an individual ("carried out by me"). If several of you are building this together, confirm with the mentor how individual reports should differ. A common approach is a shared codebase, with each person's report describing their own analysis and contribution.

**The marks are on the report, the certificate and the video, not on the web app.** The full-stack system is what makes the project stand out, but the ML methodology and the results chapter are what the evaluator grades. Sequence the work so the ML results are final by the end of Week 3, whatever happens to the UI.

---

## 2. Problem statement, research questions, objectives

### 2.1 Problem statement (draft for the report)

Unplanned hospital readmissions within 30 days of discharge are common, costly and often preventable. In the US, roughly one in five Medicare patients is readmitted within 30 days (Jencks et al., 2009), and the CMS Hospital Readmissions Reduction Program has penalised hospitals with excess readmissions since 2012. Hospitals have limited transitional-care resources (follow-up calls, early clinic visits, medication reconciliation, home visits), so they need a reliable way to identify **which patients, at the moment of discharge, carry the highest risk of returning within 30 days**.

This project builds and compares three supervised classifiers — **Logistic Regression, Random Forest and Gradient Boosting** — on de-identified EHR data. The best model is deployed behind a REST API and a clinician-facing web dashboard that shows each patient's calibrated risk, the factors driving it and suggested follow-up actions.

### 2.2 Research questions

| # | Research question |
|---|---|
| RQ1 | How accurately can 30-day readmission be predicted from information available at discharge (demographics, admission details, diagnoses, labs, medications, prior utilisation)? |
| RQ2 | Do ensemble tree methods (Random Forest, Gradient Boosting) significantly outperform a regularised Logistic Regression baseline on discrimination (ROC-AUC, PR-AUC) and calibration (Brier score)? |
| RQ3 | Which patient factors contribute most to predicted readmission risk, and are they consistent across models (LR coefficients vs. SHAP values)? |
| RQ4 | How does handling class imbalance (class weighting vs. SMOTE) affect recall of readmitted patients? |
| RQ5 | Is model performance consistent across demographic subgroups (age, gender, race)? |

### 2.3 Objectives (SMART)

1. Build a reproducible data pipeline that turns raw EHR records into a model-ready dataset with a correctly defined 30-day readmission label and **no patient-level leakage**.
2. Train and tune LR, RF and GB with patient-grouped, stratified 5-fold cross-validation, and evaluate on a held-out patient-disjoint test set.
3. Report ROC-AUC, PR-AUC, recall, precision, F1, Brier score and calibration, each with 95% bootstrap confidence intervals.
4. Explain predictions globally (feature importance, SHAP summary) and locally (per-patient top drivers).
5. Audit subgroup performance for fairness.
6. Deploy the selected model as a FastAPI service with a React dashboard for single and batch risk scoring.
7. Document everything in the Annexure-6 report format.

### 2.4 Success criteria (realistic)

Most published work on the open UCI diabetes dataset reports **ROC-AUC between about 0.64 and 0.70** for `<30`-day readmission. Readmission is hard to predict from administrative data alone. Set targets accordingly:

| Metric (held-out test) | Minimum | Good |
|---|---|---|
| ROC-AUC (best model) | ≥ 0.64 | ≥ 0.68 |
| PR-AUC (base rate ≈ 0.11) | ≥ 0.20 | ≥ 0.25 |
| Recall at chosen threshold | ≥ 0.60 | ≥ 0.70 |
| Brier score (calibrated) | < 0.10 | < 0.095 |

> **Never report accuracy as the headline metric.** Predicting "not readmitted" for everyone already gives about 89% accuracy on this data. Evaluators know this trap.

---

## 3. Prior work: verified reference projects and literature

### 3.1 GitHub projects (each one checked to exist via the GitHub API on 25 Nov 2026)

| Repository | Data | What it actually contains | What to borrow | Caveat found on inspection |
|---|---|---|---|---|
| [YaronBlinder/MIMIC-III_readmission](https://github.com/YaronBlinder/MIMIC-III_readmission) (≈90★) | MIMIC-III | Udacity capstone. `all_data.sql` materialized view, notebooks, `Report.pdf`, XGBoost + ROC/feature-importance figures | SQL cohort extraction; report structure; figure ideas | Predicts **ICU** readmission (not all-hospital); last updated 2018 |
| [apakbin/ICU72hReadmissionMIMICIII](https://github.com/apakbin/ICU72hReadmissionMIMICIII) | MIMIC-III | Modular SQL feature scripts (lab events, chart events), SOFA/SAPS-II/OASIS scores, XGBoost (Python) + LR/calibration (R) | Severity-score SQL if you use MIMIC; calibration plots | Target is **72-hour ICU** readmission, not 30-day |
| [ziyuan-shen/30-Day-Readmission-Prediction](https://github.com/ziyuan-shen/30-Day-Readmission-Prediction) | MIMIC-III | Notebooks split into diagnosis features vs. vitals/labs; Lasso feature selection; Keras model | Feature-family separation; Lasso selection | Small project, 2019 |
| [naveenyadu/Hospital_Readmission_Prediction](https://github.com/naveenyadu/Hospital_Readmission_Prediction) | MIMIC-III notes | SJSU capstone using ClinicalBERT / ClinicalXLNet on clinical notes | Ideas for a "future scope" NLP section | README claims FastAPI + React + AWS, but **the repo only contains notebooks and a JSON file**; no backend or frontend code |
| [logeshkannan19/Hospital-Readmission-Predictor](https://github.com/logeshkannan19/Hospital-Readmission-Predictor) | UCI Diabetes 130 | Packaged project: `src/`, `configs/`, `tests/`, `docker/`, Makefile, Streamlit `app.py`; XGBoost/LightGBM/RF + SMOTE | **Project layout, tests, Docker**; Streamlit as a fallback UI | Uses SMOTE; check whether it is applied inside CV folds (it must be) |
| [omarzain27/Hospital-Readmission-Prediction](https://github.com/omarzain27/Hospital-Readmission-Prediction) | Readmission data | Clean baseline notebook: EDA, encoding, LR + RF, confusion matrix, ROC | Baseline notebook structure | No gradient boosting; notebook only |
| [chaitra-satheesh/hospital-readmission-prediction](https://github.com/chaitra-satheesh/hospital-readmission-prediction) | UCI Diabetes 130 | LR vs. RF comparison; LR chosen (CV ROC-AUC 0.646 vs 0.640) | A realistic benchmark: LR can match ensembles here | Notebook only |
| [laurenemilyto/predicting-hospital-readmission](https://github.com/laurenemilyto/predicting-hospital-readmission) | UCI Diabetes 130 | Early-readmission classifier | Extra EDA ideas | Notebook only |
| [koutilyaY/readmitguard](https://github.com/koutilyaY/readmitguard) | Synthetic FHIR | FastAPI risk API + Streamlit, LACE + Charlson, FHIR RiskAssessment output | **Architecture reference** for API design and clinical scores | Synthetic data; heavy stack (Kafka/Spark), far beyond what we need |
| [MIT-LCP/mimic-code](https://github.com/MIT-LCP/mimic-code) | MIMIC-III/IV | Official build scripts and derived "concepts" (Charlson, SOFA, etc.) | **Mandatory** if you use MIMIC | — |

Write-ups worth reading (not repos):
- [Diabetic Readmission Prediction (solvin-it)](https://solvin-it.github.io/projects/diabetic-readmission/): UCI data + SHAP + FastAPI. The closest match to our backend design.
- [ICU readmission MSc capstone on MIMIC-IV (Lattanzi)](https://jlattanzi4.github.io/icu-readmission.html): LR 0.655 vs RF 0.660 AUC, with XGBoost selected. Useful as a realistic MIMIC benchmark.
- [30-day readmission after cardiac surgery on MIMIC-IV (Budi)](https://fauzanbudi.github.io/cardiac_surgery_readmission.html): LR / RF / XGBoost in R tidymodels.
- [From Jupyter Notebook to Live API (Towards AI)](https://pub.towardsai.net/from-jupyter-notebook-to-live-api-building-a-production-grade-ml-system-for-hospital-readmission-c5a7dae286f1): notebook-to-API walkthrough.

**Gap our project fills:** none of the verified repos combines (a) all three required algorithms compared rigorously with patient-grouped CV, calibration and confidence intervals, (b) explainability and a fairness audit, and (c) a real API plus a React dashboard. Most are a single notebook or a Streamlit page. This is the "contribution" paragraph for the Introduction.

### 3.2 Key literature (for the Literature Review chapter)

| Theme | Source | Takeaway to use |
|---|---|---|
| Scale of the problem | Jencks, Williams & Coleman (2009), *NEJM* | ~19.6% of Medicare patients readmitted within 30 days |
| Risk-model landscape | Kansagara et al. (2011), *JAMA* systematic review | Most readmission models have modest discrimination (C ≈ 0.6–0.7); utilisation history matters |
| Classic clinical scores | van Walraven et al. (2010) LACE index, *CMAJ*; Donzé et al. (2013) HOSPITAL score, *JAMA Intern Med* | Simple baselines to compare against: Length of stay, Acuity, Comorbidity, ED visits |
| The UCI dataset | Strack et al. (2014), *BioMed Research International* | Dataset origin; HbA1c measurement is associated with lower readmission; ICD-9 grouping scheme we reuse |
| MIMIC | Johnson et al. (2016) MIMIC-III; Johnson et al. (2023) MIMIC-IV, *Scientific Data* | Dataset description and citation requirements |
| ML vs. LR | PMC11335098 (2024), comparison of ML and LR for 30-day unplanned readmission | Ensembles often give only small gains over well-specified LR, which supports RQ2 |
| Imbalance | Chawla et al. (2002), SMOTE, *JAIR* | Oversampling method; must be applied only to training folds |
| Explainability | Lundberg & Lee (2017), SHAP, *NeurIPS* | Local and global feature attribution |
| Gradient boosting | Chen & Guestrin (2016), XGBoost, *KDD* | GB algorithm reference |
| Reporting standard | Collins et al. (2015), TRIPOD statement | Checklist for reporting prediction models; cite it in Methodology |
| NLP (future scope) | Huang, Altosaar & Ranganath (2019), ClinicalBERT, arXiv | Clinical notes improve readmission prediction; future work |

---

## 4. Dataset strategy

### 4.1 Decision

| Option | Access | Size | Fit for a 5-week capstone | Use it for |
|---|---|---|---|---|
| **UCI "Diabetes 130-US Hospitals 1999–2008"** | Open, instant download | 101,766 encounters, ~71.5k patients, 50 columns | **Excellent** | **Primary dataset**: all modelling and the deployed model |
| MIMIC-IV Clinical Database **Demo** (v2.2) | Open (ODbL), 15 MB | 100 patients, a few hundred admissions | Too small to train on | Show the MIMIC cohort/label SQL works; one Annexure appendix |
| MIMIC-III Clinical Database **Demo** (v1.4) | Open | 100 patients | Same as above | Alternative to the IV demo |
| Full MIMIC-III / MIMIC-IV | **Credentialed**: PhysioNet account + CITI "Data or Specimens Only Research" course + signed DUA; approval can take days to weeks | ~60k ICU stays (III); ~430k admissions (IV) | Risky in 5 weeks | Optional extension, only if access arrives by end of Week 2 |

**Recommendation:** commit to **UCI as primary**. The problem statement allows "Hospital EHRs or open datasets like MIMIC-III", and the UCI data is real de-identified EHR data from 130 hospitals. Apply for MIMIC credentialing on Day 1 anyway. If it arrives in time, run the same pipeline on MIMIC-IV as an external-validation chapter. If not, demonstrate the MIMIC cohort SQL on the open demo and list full MIMIC under Future Scope.

**Downloads**
- UCI: https://archive.ics.uci.edu/dataset/296/diabetes+130-us+hospitals+for+years+1999-2008. The zip contains `diabetic_data.csv` and `IDS_mapping.csv`. Alternative: `pip install ucimlrepo` → `fetch_ucirepo(id=296)`. Prefer the raw zip so you keep `encounter_id` and `patient_nbr`.
- MIMIC-IV demo: https://physionet.org/content/mimic-iv-demo/2.2/
- MIMIC-III demo: https://physionet.org/content/mimiciii-demo/1.4/
- Full MIMIC-IV: https://physionet.org/content/mimiciv/ (credentialed)

### 4.2 UCI data dictionary (what each column is and what we do with it)

| Column(s) | Type | Notes | Action |
|---|---|---|---|
| `encounter_id` | ID | Unique per admission | Drop (keep only for tracing) |
| `patient_nbr` | ID | Same patient appears multiple times | **Use as CV group key**, then drop |
| `race` | Cat | ~2% `?` | Fill `Missing` |
| `gender` | Cat | 3 rows `Unknown/Invalid` | Drop those rows |
| `age` | Ordinal bracket `[70-80)` | 10 bins | Map to midpoint (`age_num`) |
| `weight` | Cat | **~97% missing** | Drop |
| `admission_type_id`, `discharge_disposition_id`, `admission_source_id` | Coded IDs | Meanings in `IDS_mapping.csv` | Treat as categorical; **remove expired/hospice dispositions** (see 4.3) |
| `time_in_hospital` | Int 1–14 | Length of stay (days) | Keep |
| `payer_code` | Cat | ~40% missing | Drop (or keep with `Missing` as an experiment) |
| `medical_specialty` | Cat, 70+ levels | ~49% missing | Keep with `Missing`; rare levels pooled by the encoder |
| `num_lab_procedures`, `num_procedures`, `num_medications`, `number_diagnoses` | Int | — | Keep |
| `number_outpatient`, `number_emergency`, `number_inpatient` | Int | Visits in the prior year. **`number_inpatient` is usually the strongest predictor** | Keep + `total_visits` |
| `diag_1`, `diag_2`, `diag_3` | ICD-9 codes (≈700+ distinct) | Primary + secondary diagnoses | Map to 9 clinical groups |
| `max_glu_serum` | `None/Norm/>200/>300` | `None` = not measured | Keep as category |
| `A1Cresult` | `None/Norm/>7/>8` | `None` = not measured | Keep + `a1c_tested` flag |
| 23 medication columns (`metformin` … `metformin-pioglitazone`) | `No/Steady/Up/Down` | `examide`, `citoglipton` are constant | Drop the constants; keep the common ones; derive counts |
| `change` | `No/Ch` | Any diabetic-med change | Keep |
| `diabetesMed` | `Yes/No` | Any diabetic med prescribed | Keep |
| `readmitted` | `NO` (~54%), `>30` (~35%), `<30` (~11%) | Target source | **`target = 1 if "<30" else 0`** |

> **Pandas gotcha:** `pd.read_csv` treats the literal string `"None"` as NaN by default. In this dataset `"None"` in `A1Cresult` / `max_glu_serum` means "test not performed", which is a meaningful category. Read with `keep_default_na=False, na_values=["?"]`.

### 4.3 Label definition and cohort rules

1. **Positive class:** readmitted in `<30` days. Both `>30` and `NO` are negatives. State this explicitly in the report.
2. **Exclude encounters where readmission is impossible**: discharge disposition = expired or hospice (IDs **11, 13, 14, 19, 20, 21**). Leaving them in teaches the model that "dead patients don't come back".
3. **Multiple encounters per patient:** ~30% of patients have more than one encounter. Two valid designs:
   - **Main analysis:** keep all encounters, split train/test and CV folds **by `patient_nbr`** (`GroupShuffleSplit`, `StratifiedGroupKFold`), so the same patient never appears in both train and test.
   - **Sensitivity analysis:** keep only each patient's first encounter, as Strack et al. did, and report whether the conclusions change.
4. **Leakage check:** every feature must be known **at or before discharge**. All UCI columns satisfy this. For MIMIC, never use anything timestamped after `dischtime`.

### 4.4 MIMIC-IV cohort and label (for the demo appendix or full MIMIC extension)

You can query the demo CSVs directly with **DuckDB** (no Postgres needed): `duckdb.read_csv("hosp/admissions.csv.gz")`. On a mimic-code Postgres build, the schema is `mimiciv_hosp`.

```sql
-- 30-day unplanned readmission label, one row per index admission
WITH adm AS (
  SELECT
    a.subject_id, a.hadm_id, a.admittime, a.dischtime,
    a.admission_type, a.discharge_location, a.hospital_expire_flag,
    LEAD(a.admittime)      OVER w AS next_admittime,
    LEAD(a.admission_type) OVER w AS next_admission_type
  FROM mimiciv_hosp.admissions a
  WINDOW w AS (PARTITION BY a.subject_id ORDER BY a.admittime)
)
SELECT
  adm.*,
  EXTRACT(EPOCH FROM (dischtime - admittime)) / 86400.0 AS los_days,
  CASE
    WHEN next_admittime IS NOT NULL
     AND next_admittime - dischtime <= INTERVAL '30 days'
     AND next_admission_type NOT IN ('ELECTIVE', 'SURGICAL SAME DAY ADMISSION')
    THEN 1 ELSE 0
  END AS readmit_30d
FROM adm
WHERE hospital_expire_flag = 0                          -- died in hospital
  AND COALESCE(discharge_location, '') NOT IN ('HOSPICE', 'DIED');
```

Features to join for MIMIC (all must be at or before `dischtime`):
- `hosp.patients`: `anchor_age`, `gender`
- `hosp.diagnoses_icd`: count of diagnoses; Charlson comorbidity index (from `mimic-code/concepts`)
- `hosp.labevents`: last value before discharge for creatinine, haemoglobin, sodium, potassium, glucose, WBC
- `hosp.prescriptions`: number of distinct drugs at discharge
- Prior utilisation: admissions and ED visits in the previous 6/12 months (window over `admissions`)
- `icu.icustays`: any ICU stay during the admission, ICU length of stay
- **LACE score** as an extra baseline: L (LOS points) + A (3 if emergent) + C (Charlson points) + E (ED visits in prior 6 months)

---

# PART B — ARCHITECTURE

## 5. System architecture

### 5.1 High-level view

```mermaid
flowchart LR
    subgraph Offline["Offline ML pipeline (Python package: readmission_ml)"]
        RAW[(Raw data<br/>UCI CSV / MIMIC)] --> ING[Ingest & validate]
        ING --> CLEAN[Clean & cohort rules]
        CLEAN --> FE[Feature engineering]
        FE --> TRAIN[Train LR / RF / GB<br/>grouped CV + tuning]
        TRAIN --> EVAL[Evaluate · calibrate ·<br/>SHAP · fairness]
        EVAL --> REG[(Model registry<br/>artifacts + model_card.json)]
        TRAIN -. params, metrics .-> MLF[(MLflow tracking)]
    end

    subgraph Online["Online serving"]
        FEUI[React SPA<br/>see FRONTEND_ARCHITECTURE.md] -->|HTTPS JSON / JWT| API[FastAPI service]
        API --> SVC[Prediction service<br/>loads active model]
        SVC --> REG
        API --> DB[(PostgreSQL<br/>users · patients · predictions ·<br/>model_versions · audit_log)]
    end
```

### 5.2 Key design decisions

| Decision | Choice | Why |
|---|---|---|
| **One shared ML package** | `readmission_ml` is imported by both the training scripts and the API | The *same* `engineer()` function runs at training and serving time, which removes train/serve skew (the most common bug in student ML apps) |
| **Serialize the whole pipeline** | `sklearn.Pipeline([features → preprocess → classifier])` saved with `joblib` | The API sends raw fields; no preprocessing is duplicated in the API code |
| **Model registry on disk + DB row** | `models/registry/<algo>/<version>/` + `model_versions` table | Simple, versioned, lets the UI compare and switch models |
| **Metrics precomputed at training** | ROC/PR/calibration points, confusion matrices on a threshold grid, global SHAP, fairness tables saved as JSON | The UI loads them instantly; the API never recomputes heavy analytics |
| **Explainability at request time** | SHAP `TreeExplainer` / `LinearExplainer` on one row | Fast (milliseconds) and gives per-patient drivers |
| **Sync API** | FastAPI with sync endpoints for single prediction; background task for batch CSV | Enough for capstone scale; no Celery or Redis needed |
| **Database** | PostgreSQL (prod) / SQLite (local dev) via SQLAlchemy 2.0 + Alembic | Same code works for both |
| **Auth** | JWT bearer tokens; roles `admin`, `clinician`, `analyst` | Shows awareness of health-data access control |

### 5.3 Request flow: single prediction

```mermaid
sequenceDiagram
    participant UI as React UI
    participant API as FastAPI /api/v1/predict
    participant V as Pydantic validation
    participant M as Active model pipeline
    participant X as SHAP explainer
    participant DB as PostgreSQL

    UI->>API: POST encounter JSON (+ JWT)
    API->>V: validate types, ranges, enums
    V-->>API: EncounterIn object (or 422 with field errors)
    API->>M: predict_proba(DataFrame[1 row])
    M-->>API: calibrated probability
    API->>X: local SHAP on transformed row
    X-->>API: top-k signed contributions
    API->>API: risk tier + rule-based recommendations
    API->>DB: INSERT prediction + audit_log
    API-->>UI: {probability, tier, drivers[], recommendations[], model_version}
```

---

## 6. Technology stack

| Layer | Tool | Version guidance | Purpose |
|---|---|---|---|
| Language | Python | 3.11 | Everything backend/ML |
| Data | pandas, NumPy | pandas 2.x | Wrangling |
| Validation of raw data | pandera *(optional)* | — | Schema checks on the raw CSV |
| ML | scikit-learn | **pin 1.5.x** (APIs below are written for it) | LR, RF, HistGradientBoosting, pipelines, CV, calibration |
| Extra GB | XGBoost *(optional)* | 2.x | Second gradient-boosting implementation for comparison |
| Imbalance | imbalanced-learn | matching sklearn | SMOTENC inside CV pipelines |
| Tuning | scikit-learn `RandomizedSearchCV` (or Optuna) | — | Hyperparameter search |
| Explainability | shap | latest stable | TreeExplainer / LinearExplainer |
| Fairness | fairlearn | — | `MetricFrame` by subgroup |
| Tracking | MLflow *(optional but recommended)* | — | Log runs, params, metrics, artifacts |
| Plots | matplotlib, seaborn | — | Report figures |
| API | FastAPI + Uvicorn | FastAPI 0.11x | REST API, auto OpenAPI docs at `/docs` |
| Schemas | Pydantic v2, pydantic-settings | — | Request/response validation, config |
| DB | PostgreSQL 16; SQLAlchemy 2.0; Alembic | — | Persistence + migrations |
| Auth | PyJWT + pwdlib[argon2] | — | Tokens + password hashing |
| Testing | pytest, httpx (TestClient), coverage | — | Unit + API tests |
| Quality | ruff (lint + format), mypy *(optional)*, pre-commit | — | Code hygiene |
| Packaging | `pyproject.toml` (uv or pip) | — | Dependencies |
| Containers | Docker, docker-compose | — | Reproducible run |
| CI | GitHub Actions | — | Lint + test on every push |

---

## 7. Repository structure

One monorepo with two top-level apps:

```
hospital-readmission/
├── README.md                      # quick start, screenshots, results table
├── docker-compose.yml             # db + backend + frontend
├── .github/workflows/ci.yml
├── docs/
│   ├── BACKEND_ARCHITECTURE.md    # this file
│   ├── FRONTEND_ARCHITECTURE.md
│   ├── report/                    # report drafts, figures exported for Word
│   └── ai_usage_log.md            # GenAI declaration evidence
├── backend/
│   ├── pyproject.toml
│   ├── Dockerfile
│   ├── alembic.ini
│   ├── alembic/versions/
│   ├── data/                      # gitignored
│   │   ├── raw/                   # diabetic_data.csv, IDS_mapping.csv
│   │   ├── interim/
│   │   └── processed/             # train.parquet, test.parquet
│   ├── models/registry/           # gitignored except small model cards
│   │   └── grad_boost/v1/
│   │       ├── pipeline.joblib
│   │       ├── model_card.json
│   │       ├── curves.json        # ROC, PR, calibration points
│   │       ├── thresholds.json    # confusion matrix at each threshold 0.01..0.99
│   │       ├── shap_global.json
│   │       ├── fairness.json
│   │       └── figures/*.png
│   ├── notebooks/
│   │   ├── 01_eda.ipynb
│   │   ├── 02_feature_checks.ipynb
│   │   ├── 03_model_comparison.ipynb
│   │   └── 04_mimic_demo_cohort.ipynb
│   ├── readmission_ml/            # shared ML package (installed with pip -e)
│   │   ├── __init__.py
│   │   ├── config.py              # paths, seeds, feature lists
│   │   ├── ingest.py              # download + load raw
│   │   ├── clean.py               # cohort rules, target
│   │   ├── features.py            # engineer(), icd9_group(), column lists
│   │   ├── preprocess.py          # ColumnTransformer builders
│   │   ├── models.py              # model + search-space definitions
│   │   ├── train.py               # CLI: python -m readmission_ml.train
│   │   ├── evaluate.py            # metrics, bootstrap CIs, curves
│   │   ├── calibrate.py
│   │   ├── explain.py             # global + local SHAP helpers
│   │   ├── fairness.py
│   │   ├── recommend.py           # rule-based follow-up suggestions
│   │   └── registry.py            # save/load versioned models
│   ├── app/                       # FastAPI application
│   │   ├── main.py
│   │   ├── core/{config.py, security.py, logging.py}
│   │   ├── db/{base.py, session.py, models.py}
│   │   ├── schemas/{encounter.py, prediction.py, model.py, auth.py, patient.py}
│   │   ├── services/{predictor.py, batch.py, analytics.py}
│   │   ├── api/deps.py
│   │   └── api/v1/{auth.py, predict.py, models.py, explain.py,
│   │               patients.py, analytics.py, meta.py, health.py}
│   ├── scripts/{seed_users.py, register_model.py, export_figures.py}
│   └── tests/
│       ├── unit/{test_features.py, test_clean.py, test_recommend.py}
│       ├── ml/{test_no_leakage.py, test_model_quality.py, test_invariance.py}
│       └── api/{test_predict.py, test_auth.py, test_models.py}
└── frontend/                      # see FRONTEND_ARCHITECTURE.md
```

---

# PART C — PHASE-BY-PHASE BUILD PLAN

## 8. Master timeline (5 weeks)

The ML track finishes first because it carries the marks. Backend and frontend overlap in Weeks 3–4.

| Week | Phases | Backend/ML deliverables | Frontend deliverables (see other file) | Admin |
|---|---|---|---|---|
| **Week 0** (before start) | 0 | Repo, environment, data downloaded | Vite scaffold | Enrol in the Coursera course; apply for PhysioNet credentialing; start the AI-usage log |
| **Week 1** | 1, 2 | Literature notes, problem statement, **EDA notebook complete** | Design system, layout shell, routing | Coursera ≥ 30% |
| **Week 2** | 3, 4 | Clean + features package with tests; **LR, RF, GB trained with grouped CV** | Assessment form with mocked API | Coursera ≥ 70%; decide go/no-go on full MIMIC |
| **Week 3** | 5, 6, 7 (start) | **Final metrics, calibration, SHAP, fairness frozen**; model registry; `/predict` live | Result panel, dashboard, models page wired to real API | **Coursera certificate done**; report Ch. 1–3 drafted |
| **Week 4** | 7, 8 | All endpoints, DB, auth, batch; tests; Docker; deployment | Batch, patients, explainability, data pages; e2e test | Report Ch. 4 (Results) drafted |
| **Week 5** | 8, 9 | Bug fixes only (code freeze mid-week) | Polish, screenshots | Report finalised and signed; **video recorded in LMS (≤ 10 min)**; submit everything |

**Plan B (time pressure):** if the React UI is behind by the end of Week 3, ship a Streamlit front end that calls the same FastAPI endpoints (one day of work) and keep React as "in progress / future work". The report marks don't depend on React.

---

## Phase 0 — Setup and admin

**Goal:** everyone can run the code; nothing administrative can fail the project later.

Tasks
1. Enrol in **one** Annexure-5A course linked to this problem: *Build Decision Trees, SVMs, and ANNs* (CertNexus) **or** *Data Science in Stratified Healthcare and Precision Medicine* (Edinburgh). Make sure the certificate will carry the student's name.
2. Create the GitHub repo (private until submission) with the structure in Section 7, plus `.gitignore` covering `data/`, `models/registry/**/*.joblib`, `.env` and `node_modules/`.
3. Create the Python environment:
   ```bash
   cd backend
   python3.11 -m venv .venv && source .venv/bin/activate
   pip install -e ".[dev]"        # installs readmission_ml + app + dev tools
   pre-commit install
   ```
4. Download the UCI data into `backend/data/raw/`.
5. Apply for PhysioNet credentialing (CITI course + DUA), if you want the MIMIC extension.
6. Start `docs/ai_usage_log.md` with columns: date · tool · what for · what you changed. This makes the Declaration easy and honest.

`pyproject.toml` dependencies (core):
```toml
[project]
name = "readmission"
requires-python = ">=3.11"
dependencies = [
  "pandas>=2.1", "numpy>=1.26", "scikit-learn==1.5.*", "imbalanced-learn",
  "shap", "fairlearn", "joblib", "matplotlib", "seaborn", "pyarrow",
  "fastapi", "uvicorn[standard]", "pydantic>=2", "pydantic-settings",
  "sqlalchemy>=2", "alembic", "psycopg[binary]", "pyjwt", "pwdlib[argon2]",
  "python-multipart",
]
[project.optional-dependencies]
dev = ["pytest", "pytest-cov", "httpx", "ruff", "pre-commit", "mlflow", "xgboost", "jupyter", "duckdb"]
```

**Done when:** `pytest` runs (even with zero tests), the data loads in a notebook, and the course enrolment is confirmed.

---

## Phase 1 — Problem framing and literature review

**Goal:** the report's Introduction, Problem Statement and the start of Methodology are written from day one, not at the end.

Tasks
1. Write the problem statement (Section 2.1), research questions (2.2) and objectives (2.3) into `docs/report/`.
2. Read and summarise 8–12 sources from Section 3.2. For each: aim, data, model, metric, result, limitation.
3. Build a comparison table of prior results (dataset, model, AUC). It goes straight into the report.
4. Define the **intended use**: "Decision support to prioritise transitional-care resources at discharge; not a diagnostic device." This scopes the ethics section.

**Output:** report chapters 1–2 in draft; literature table.

---

## Phase 2 — Data acquisition and exploratory data analysis

**Goal:** understand the data well enough to justify every cleaning and feature decision.

Notebook `01_eda.ipynb`: each item produces a figure or table you will reuse in the report and in the frontend Data Explorer page.

| # | Analysis | Report figure/table |
|---|---|---|
| E1 | Shape, dtypes, unique counts, `?` counts per column | Table: data overview |
| E2 | Missingness bar chart | Fig: missing values by column |
| E3 | Target distribution (`NO`/`>30`/`<30`) and binary target | Fig: class imbalance |
| E4 | Encounters per patient histogram | Fig: justifies grouped CV |
| E5 | Readmission rate by age bracket, gender, race | Fig: demographic readmission rates |
| E6 | Readmission rate vs. `number_inpatient`, `number_emergency`, `time_in_hospital` | Fig: utilisation vs. risk |
| E7 | Readmission rate by `A1Cresult` and `change` | Fig: links to Strack et al. finding |
| E8 | Readmission rate by `discharge_disposition_id` (mapped names) | Fig: discharge destination vs. risk |
| E9 | Readmission rate by primary diagnosis group | Fig |
| E10 | Correlation heatmap of numeric features | Fig |
| E11 | Chi-square tests (categorical) and Mann-Whitney U tests (numeric) vs. target | Table: univariate associations with p-values |

Also export `eda_summary.json` (counts, rates by group) so the backend can serve it to the frontend Data Explorer page via `GET /analytics/eda`.

**Done when:** every column has a written decision (keep / drop / transform) with a one-line reason; that table becomes the Methodology "data preparation" subsection.

---

## Phase 3 — Cleaning and feature engineering

**Goal:** deterministic, tested functions in `readmission_ml` that turn raw rows into model inputs.

### 3.1 `clean.py`

```python
import pandas as pd

EXPIRED_OR_HOSPICE = {11, 13, 14, 19, 20, 21}

def load_raw(path: str) -> pd.DataFrame:
    # "None" in A1Cresult / max_glu_serum means "not measured" -> keep it as a string
    return pd.read_csv(path, keep_default_na=False, na_values=["?"], low_memory=False)

def apply_cohort_rules(df: pd.DataFrame) -> pd.DataFrame:
    out = df[~df["discharge_disposition_id"].isin(EXPIRED_OR_HOSPICE)]
    out = out[out["gender"] != "Unknown/Invalid"]
    out = out.copy()
    out["target"] = (out["readmitted"] == "<30").astype("int8")
    return out
```

### 3.2 `features.py`

```python
import numpy as np
import pandas as pd

MED_COLS = [
    "metformin", "repaglinide", "nateglinide", "chlorpropamide", "glimepiride",
    "acetohexamide", "glipizide", "glyburide", "tolbutamide", "pioglitazone",
    "rosiglitazone", "acarbose", "miglitol", "troglitazone", "tolazamide",
    "insulin", "glyburide-metformin", "glipizide-metformin",
    "glimepiride-pioglitazone", "metformin-rosiglitazone", "metformin-pioglitazone",
]  # examide & citoglipton dropped: constant columns

NUMERIC = [
    "time_in_hospital", "num_lab_procedures", "num_procedures", "num_medications",
    "number_outpatient", "number_emergency", "number_inpatient", "number_diagnoses",
    "age_num", "total_visits", "n_med_changes", "n_meds_active",
]
CATEGORICAL = [
    "race", "gender", "admission_type_id", "discharge_disposition_id",
    "admission_source_id", "medical_specialty", "diag_1_grp", "diag_2_grp",
    "diag_3_grp", "max_glu_serum", "A1Cresult", "metformin", "insulin",
    "glipizide", "glyburide", "change", "diabetesMed",
]
FEATURES = NUMERIC + CATEGORICAL


def icd9_group(code) -> str:
    """Strack et al. (2014) ICD-9 grouping."""
    if code is None or (isinstance(code, float) and np.isnan(code)) or code in ("", "?"):
        return "Missing"
    s = str(code)
    if s[0] in ("V", "E"):
        return "Other"
    iv = int(float(s))
    if 390 <= iv <= 459 or iv == 785: return "Circulatory"
    if 460 <= iv <= 519 or iv == 786: return "Respiratory"
    if 520 <= iv <= 579 or iv == 787: return "Digestive"
    if iv == 250:                     return "Diabetes"
    if 800 <= iv <= 999:              return "Injury"
    if 710 <= iv <= 739:              return "Musculoskeletal"
    if 580 <= iv <= 629 or iv == 788: return "Genitourinary"
    if 140 <= iv <= 239:              return "Neoplasms"
    return "Other"


def engineer(df: pd.DataFrame) -> pd.DataFrame:
    """Pure, row-wise feature derivation. Used identically in training and in the API."""
    out = df.copy()
    out["age_num"] = out["age"].str.extract(r"\[(\d+)-", expand=False).astype(int) + 5
    out["total_visits"] = out[["number_outpatient", "number_emergency", "number_inpatient"]].sum(axis=1)
    for c in ("diag_1", "diag_2", "diag_3"):
        out[f"{c}_grp"] = out[c].map(icd9_group)
    meds = out[MED_COLS].fillna("No")
    out["n_med_changes"] = meds.isin(["Up", "Down"]).sum(axis=1)
    out["n_meds_active"] = (meds != "No").sum(axis=1)
    out[CATEGORICAL] = out[CATEGORICAL].fillna("Missing").astype(str)
    return out[FEATURES]
```

Notes
- `engineer` is **row-wise only** (no statistics learned from data), so it is safe to run before the train/test split. Anything learned from data (imputation medians, encoder categories, scaling) goes into the sklearn `ColumnTransformer`, which is fitted on training folds only.
- Rare categories in `medical_specialty` are pooled by `OneHotEncoder(min_frequency=...)` inside the pipeline. Never pool by hand on the whole dataset, because that leaks test frequencies.

### 3.3 `preprocess.py`

```python
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler, FunctionTransformer
from .features import NUMERIC, CATEGORICAL, engineer

def build_preprocessor(scale_numeric: bool) -> ColumnTransformer:
    num_steps = [("impute", SimpleImputer(strategy="median"))]
    if scale_numeric:
        num_steps.append(("scale", StandardScaler()))
    cat = OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=50,
                        sparse_output=False)
    return ColumnTransformer([("num", Pipeline(num_steps), NUMERIC),
                              ("cat", cat, CATEGORICAL)])

def build_pipeline(estimator, scale_numeric: bool) -> Pipeline:
    return Pipeline([
        ("features", FunctionTransformer(engineer, validate=False)),
        ("prep", build_preprocessor(scale_numeric)),
        ("clf", estimator),
    ])
```

### 3.4 Splits (done once, saved to disk)

```python
from sklearn.model_selection import GroupShuffleSplit
gss = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=42)
train_idx, test_idx = next(gss.split(df, df["target"], groups=df["patient_nbr"]))
df.iloc[train_idx].to_parquet("data/processed/train.parquet")
df.iloc[test_idx].to_parquet("data/processed/test.parquet")
```
Check that the positive rate is similar in both files (≈ 11%) and that `set(train.patient_nbr) ∩ set(test.patient_nbr) == ∅`. That check becomes a unit test.

**Done when:** `tests/unit/test_features.py` passes (ICD grouping edge cases such as `"250.83"`, `"V57"`, `"?"`, `"459.9"`) and `tests/ml/test_no_leakage.py` confirms the patient-disjoint split.

---

## Phase 4 — Modelling: Logistic Regression, Random Forest, Gradient Boosting

**Goal:** three tuned models, compared fairly with the same folds, same features, same metric.

### 4.1 Protocol

- **Cross-validation:** `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)` on the training set, groups = `patient_nbr`.
- **Search:** `RandomizedSearchCV`, 30–50 iterations per model, multi-metric scoring `{"roc_auc", "average_precision"}`, `refit="roc_auc"`.
- **Imbalance:** default is **class weighting**. Run SMOTENC as a separate experiment (RQ4) inside an `imblearn.pipeline.Pipeline`, so oversampling happens **only on training folds**.
- **Test set:** touched **once**, after all choices are frozen.
- **Seeds:** fixed everywhere (`random_state=42`).

### 4.2 Model definitions and search spaces (`models.py`)

```python
from scipy.stats import loguniform, randint, uniform
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier

MODEL_SPECS = {
    "logreg": dict(
        estimator=LogisticRegression(solver="saga", max_iter=5000, class_weight="balanced"),
        scale=True,
        params={"clf__C": loguniform(1e-3, 1e1), "clf__penalty": ["l1", "l2"]},
    ),
    "random_forest": dict(
        estimator=RandomForestClassifier(n_estimators=500, class_weight="balanced_subsample",
                                         n_jobs=-1, random_state=42),
        scale=False,
        params={
            "clf__max_depth": [None, 8, 12, 16, 24],
            "clf__min_samples_leaf": randint(5, 60),
            "clf__max_features": ["sqrt", 0.2, 0.35, 0.5],
        },
    ),
    "grad_boost": dict(
        estimator=HistGradientBoostingClassifier(class_weight="balanced", early_stopping=True,
                                                 validation_fraction=0.1, random_state=42),
        scale=False,
        params={
            "clf__learning_rate": loguniform(0.02, 0.2),
            "clf__max_iter": randint(200, 800),
            "clf__max_leaf_nodes": randint(15, 64),
            "clf__min_samples_leaf": randint(20, 200),
            "clf__l2_regularization": loguniform(1e-3, 10),
        },
    ),
    # Optional 4th: XGBClassifier(scale_pos_weight≈7.9, tree_method="hist", eval_metric="aucpr")
}
```

`scale_pos_weight ≈ 7.9` comes from the class ratio (≈ 88.8 / 11.2).

### 4.3 Training script (`train.py`, sketch)

```python
from sklearn.model_selection import StratifiedGroupKFold, RandomizedSearchCV, cross_val_predict
from .preprocess import build_pipeline
from .models import MODEL_SPECS

def train_one(name, train_df):
    spec = MODEL_SPECS[name]
    X, y, groups = train_df, train_df["target"], train_df["patient_nbr"]
    cv = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
    search = RandomizedSearchCV(
        build_pipeline(spec["estimator"], spec["scale"]),
        spec["params"], n_iter=40, cv=cv, n_jobs=-1, random_state=42,
        scoring={"roc_auc": "roc_auc", "pr_auc": "average_precision"},
        refit="roc_auc", return_train_score=True, verbose=1,
    )
    search.fit(X, y, groups=groups)
    # Out-of-fold probabilities of the best config -> threshold selection & calibration diagnostics
    oof = cross_val_predict(search.best_estimator_, X, y, groups=groups, cv=cv,
                            method="predict_proba", n_jobs=-1)[:, 1]
    return search, oof
```

Run:
```bash
python -m readmission_ml.train --model all --n-iter 40 --track-mlflow
```

### 4.4 Threshold selection (on out-of-fold predictions, never on test)

Choose one documented rule:
- **Recall-targeted (recommended for a screening tool):** the highest threshold that still gives recall ≥ 0.70.
- **F1-optimal:** the threshold that maximises F1.
- **Capacity-based:** flag the top *k*% (e.g., 20%) of patients, matching follow-up capacity.

Risk tiers for the UI (stored in `model_card.json`; calibrated-probability cut-offs, tune on OOF data):

| Tier | Example rule | UI meaning |
|---|---|---|
| Low | p < 0.10 (below base rate) | Standard discharge |
| Medium | 0.10 ≤ p < t_high | Phone follow-up within 7 days |
| High | p ≥ t_high (the chosen threshold, e.g., ≈ 0.20–0.25) | Transitional-care bundle |

### 4.5 Experiments to run and log

| ID | Experiment | Answers |
|---|---|---|
| X1 | LR / RF / GB, class-weighted, all encounters, grouped CV | RQ1, RQ2 |
| X2 | Same with SMOTENC instead of class weights | RQ4 |
| X3 | First encounter per patient only | Sensitivity of RQ1 |
| X4 | Drop `number_inpatient` and other utilisation features | How much prior utilisation carries the model |
| X5 | Add `payer_code` with `Missing` category | Does insurance proxy add signal? (fairness discussion) |
| X6 | *(Optional)* XGBoost | Second GB implementation |
| X7 | *(Optional)* LACE-style baseline score (LOS + emergent admission + comorbidity proxy + ED visits) | Compare against a clinical score |

**Done when:** a single `results/cv_summary.csv` holds mean ± sd CV ROC-AUC and PR-AUC for every experiment, and the best configuration per algorithm is frozen.

---

## Phase 5 — Evaluation, calibration, explainability, fairness

**Goal:** produce every number, table and figure the Analysis and Results chapter needs, and freeze them.

### 5.1 Test-set metrics (with 95% bootstrap CIs, 1,000 resamples)

ROC-AUC · PR-AUC · Brier score · at the chosen threshold: recall (sensitivity), specificity, precision (PPV), NPV, F1, confusion matrix · plus **lift in the top decile** (how many times the base rate the model's top 10% has).

Model comparison: paired bootstrap on the ROC-AUC difference (or DeLong's test) between GB vs LR and RF vs LR. This answers RQ2 statistically, not just by eyeballing.

### 5.2 Calibration

- Reliability diagram (10 bins) + Brier score for each model.
- RF and class-weighted models are typically **mis-calibrated** (class weighting inflates probabilities). Fix with `CalibratedClassifierCV(best_pipeline, method="isotonic", cv=5)`, or `"sigmoid"` if the curve is noisy. Fit it on the training data only.
- The UI shows **calibrated** probabilities, so "23% risk" means roughly 23 of 100 similar patients were readmitted.

### 5.3 Explainability

| Model | Global | Local (per patient, served by API) |
|---|---|---|
| LR | Coefficients → **odds ratios** with 95% CI (from a statsmodels refit on the same design matrix) | `shap.LinearExplainer` |
| RF | Impurity importance + **permutation importance** on test | `shap.TreeExplainer` |
| GB | Permutation importance + **SHAP summary (beeswarm)** + dependence plots for top 3 features | `shap.TreeExplainer` |

Implementation notes
- Transform the row with `pipe[:-1].transform(X)` and explain `pipe[-1]`. Feature names come from `pipe.named_steps["prep"].get_feature_names_out()`.
- **Aggregate one-hot columns back to the original feature** (sum SHAP values of `cat__medical_specialty_*` into `medical_specialty`), so the UI shows "Medical specialty" rather than 15 dummy columns.
- With `CalibratedClassifierCV`, compute SHAP on the underlying uncalibrated estimator (calibration is monotonic, so the ranking of drivers is preserved) and report the calibrated probability. State this in the Methodology.
- Precompute `shap_global.json` (mean |SHAP| per original feature) from 2,000 test rows during training.

### 5.4 Fairness audit (RQ5)

Use `fairlearn.metrics.MetricFrame` on the test set, grouped by `gender`, `race`, age band (`<40`, `40–64`, `65–79`, `80+`):
- Per group: n, base rate, ROC-AUC, recall (TPR), FPR, precision.
- Summary: **equal-opportunity difference** (max TPR gap) and FPR gap.
- Discuss, don't over-fix: report the gaps, explain likely causes (sample size, base-rate differences), and recommend monitoring.

### 5.5 Outputs saved per model version

`curves.json` (ROC, PR, calibration points), `thresholds.json` (confusion matrix at every threshold 0.01–0.99, which drives the UI's threshold slider), `metrics.json`, `shap_global.json`, `fairness.json`, `figures/*.png` (300 dpi for the report).

**Report tables and figures checklist** (Analysis and Results chapter):

| Type | Title |
|---|---|
| Table | Dataset summary after cohort rules |
| Table | Cross-validation results (mean ± sd) for LR / RF / GB |
| Table | Test-set metrics with 95% CI for LR / RF / GB |
| Table | Statistical comparison of AUCs |
| Table | Top 15 LR odds ratios |
| Table | Fairness metrics by subgroup |
| Table | SMOTE vs class-weighting comparison |
| Figure | System architecture diagram |
| Figure | Class distribution; encounters per patient |
| Figure | ROC curves (3 models overlaid) |
| Figure | Precision-Recall curves (3 models overlaid) |
| Figure | Calibration curves before/after calibration |
| Figure | Confusion matrix at the chosen threshold (best model) |
| Figure | SHAP beeswarm (best model) |
| Figure | SHAP waterfall for one high-risk and one low-risk example patient |
| Figure | Web app screenshots: assessment, dashboard, model comparison |

**Done when:** the numbers are frozen in `results/final_metrics.json` and the figures are exported. **From here on, the model does not change**; only engineering work continues.

---

## Phase 6 — Model packaging and registry

**Goal:** a versioned artifact that the API can load and the UI can describe.

`model_card.json` example:
```json
{
  "name": "grad_boost",
  "version": "v1",
  "algorithm": "HistGradientBoostingClassifier + isotonic calibration",
  "trained_at": "2026-12-14T10:22:00Z",
  "sklearn_version": "1.5.2",
  "dataset": {"name": "UCI Diabetes 130-US Hospitals", "sha256": "…", "n_train": 79231, "n_test": 19808, "positive_rate": 0.113},
  "features": {"numeric": ["…"], "categorical": ["…"]},
  "hyperparameters": {"learning_rate": 0.05, "max_iter": 420, "max_leaf_nodes": 31},
  "threshold": 0.22,
  "risk_tiers": {"low_max": 0.10, "high_min": 0.22},
  "metrics_test": {"roc_auc": 0.0, "roc_auc_ci": [0.0, 0.0], "pr_auc": 0.0, "brier": 0.0, "recall": 0.0, "precision": 0.0},
  "intended_use": "Decision support for prioritising post-discharge follow-up. Not for diagnosis.",
  "limitations": ["Diabetic inpatients only, 1999–2008, US hospitals", "No lab values beyond A1C/glucose", "…"]
}
```
(Metric values are placeholders until Phase 5 is done; the counts shown are illustrative.)

`registry.py` responsibilities: `save(pipeline, card, artifacts)`, `load(name, version)`, `list_versions()`, plus a checksum check that refuses to load an artifact if its `sklearn_version` differs from the installed one.

`scripts/register_model.py` inserts a `model_versions` row and can set `is_active=true` (only one active at a time).

---

## Phase 7 — Backend API (FastAPI)

**Goal:** a documented, tested API that the React app (and Swagger UI at `/docs`) can use.

### 7.1 App entry (`app/main.py`)

```python
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.services.predictor import PredictorService
from app.api.v1 import auth, predict, models, explain, patients, analytics, meta, health

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.predictor = PredictorService.from_registry(settings.MODEL_REGISTRY_DIR)
    yield

app = FastAPI(title="Readmission Risk API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS,
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

for r in (health, auth, predict, models, explain, patients, analytics, meta):
    app.include_router(r.router, prefix="/api/v1")
```

### 7.2 Request schema (`schemas/encounter.py`)

These field names match the raw dataset columns exactly, so the saved pipeline accepts them directly.

```python
from typing import Literal
from pydantic import BaseModel, Field

AgeBracket = Literal["[0-10)", "[10-20)", "[20-30)", "[30-40)", "[40-50)",
                     "[50-60)", "[60-70)", "[70-80)", "[80-90)", "[90-100)"]
Med = Literal["No", "Steady", "Up", "Down"]

class EncounterIn(BaseModel):
    patient_ref: str | None = Field(None, description="Optional hospital patient ID (never a name)")
    race: Literal["Caucasian", "AfricanAmerican", "Hispanic", "Asian", "Other", "Missing"] = "Missing"
    gender: Literal["Male", "Female"]
    age: AgeBracket
    admission_type_id: int = Field(ge=1, le=8)
    discharge_disposition_id: int = Field(ge=1, le=30)
    admission_source_id: int = Field(ge=1, le=26)
    time_in_hospital: int = Field(ge=1, le=14)
    medical_specialty: str = "Missing"
    num_lab_procedures: int = Field(ge=0, le=150)
    num_procedures: int = Field(ge=0, le=10)
    num_medications: int = Field(ge=0, le=100)
    number_outpatient: int = Field(ge=0, le=60)
    number_emergency: int = Field(ge=0, le=80)
    number_inpatient: int = Field(ge=0, le=30)
    diag_1: str = Field(pattern=r"^(\d{3}(\.\d{1,2})?|[VE]\d{2,3}(\.\d{1,2})?|\?)$")
    diag_2: str = "?"
    diag_3: str = "?"
    number_diagnoses: int = Field(ge=1, le=16)
    max_glu_serum: Literal["None", "Norm", ">200", ">300"] = "None"
    A1Cresult: Literal["None", "Norm", ">7", ">8"] = "None"
    metformin: Med = "No"; repaglinide: Med = "No"; nateglinide: Med = "No"
    chlorpropamide: Med = "No"; glimepiride: Med = "No"; acetohexamide: Med = "No"
    glipizide: Med = "No"; glyburide: Med = "No"; tolbutamide: Med = "No"
    pioglitazone: Med = "No"; rosiglitazone: Med = "No"; acarbose: Med = "No"
    miglitol: Med = "No"; troglitazone: Med = "No"; tolazamide: Med = "No"
    insulin: Med = "No"
    glyburide_metformin: Med = Field("No", alias="glyburide-metformin")
    glipizide_metformin: Med = Field("No", alias="glipizide-metformin")
    glimepiride_pioglitazone: Med = Field("No", alias="glimepiride-pioglitazone")
    metformin_rosiglitazone: Med = Field("No", alias="metformin-rosiglitazone")
    metformin_pioglitazone: Med = Field("No", alias="metformin-pioglitazone")
    change: Literal["No", "Ch"] = "No"
    diabetesMed: Literal["Yes", "No"] = "No"

    model_config = {"populate_by_name": True}

    def to_frame_row(self) -> dict:
        return self.model_dump(by_alias=True, exclude={"patient_ref"})
```

Note that the diag codes are strings; the `icd9_group` function in `features.py` handles mapping.

### 7.3 Response schema (`schemas/prediction.py`)

```python
class Driver(BaseModel):
    feature: str            # "number_inpatient"
    label: str              # "Inpatient visits (past year)"
    value: str              # "3"
    contribution: float     # signed SHAP value (log-odds space)
    direction: Literal["increases", "decreases"]

class PredictionOut(BaseModel):
    id: int
    probability: float      # calibrated, 0..1
    risk_tier: Literal["low", "medium", "high"]
    threshold: float
    drivers: list[Driver]   # top 5 by |contribution|
    recommendations: list[str]
    model: dict             # {"name": "grad_boost", "version": "v1"}
    created_at: datetime
```

### 7.4 Prediction service (`services/predictor.py`, core logic)

```python
class PredictorService:
    def __init__(self, pipeline, card, explainer, feature_map):
        self.pipeline, self.card = pipeline, card
        self.explainer, self.feature_map = explainer, feature_map   # one-hot col -> original feature

    def predict_one(self, row: dict) -> dict:
        X = pd.DataFrame([row])
        p = float(self.pipeline.predict_proba(X)[0, 1])
        tier = ("high" if p >= self.card["risk_tiers"]["high_min"]
                else "medium" if p >= self.card["risk_tiers"]["low_max"] else "low")
        drivers = self._local_drivers(X, top_k=5)
        return {"probability": p, "risk_tier": tier, "threshold": self.card["threshold"],
                "drivers": drivers, "recommendations": recommend(tier, drivers, row)}

    def _local_drivers(self, X, top_k):
        base = self._uncalibrated_pipeline()
        Z = base[:-1].transform(X)
        sv = self.explainer(Z).values[0]                      # per transformed column
        agg = aggregate_by_original(sv, self.feature_map)     # sum one-hot parts
        top = sorted(agg.items(), key=lambda kv: abs(kv[1]), reverse=True)[:top_k]
        return [to_driver(f, v, X) for f, v in top]
```

### 7.5 Recommendations (`readmission_ml/recommend.py`)

Rule-based and transparent. **Label them in the UI as illustrative, not clinical guidance.**

| Condition | Suggested action |
|---|---|
| Tier = high | "Enrol in transitional-care programme; schedule follow-up within 7 days of discharge" |
| Tier = medium | "Follow-up phone call within 72 hours" |
| `number_inpatient ≥ 2` among top drivers | "Frequent prior admissions: consider case-manager referral" |
| `A1Cresult` in (`>7`, `>8`) and `change == "No"` | "Elevated HbA1c without medication change: review diabetes regimen before discharge" |
| `A1Cresult == "None"` | "HbA1c not measured this admission: consider testing" |
| `n_meds_active ≥ 3` or `num_medications ≥ 20` | "Polypharmacy: medication reconciliation and pharmacist review" |
| Discharged home (ID 1) and age ≥ 75 | "Assess home support / home-health referral" |

### 7.6 Endpoint behaviour rules

- Validation errors → **422** with field-level messages (FastAPI default), which the frontend maps to form fields.
- No active model → **503** `{"detail": "No active model"}`.
- All prediction calls write `predictions` and `audit_log` rows.
- Batch CSV: max 10,000 rows and 5 MB; validates every row; returns a per-row error list for invalid rows and scores valid rows.
- Pagination: `?page=1&size=20`, response `{items, total, page, size}`.
- Every response includes the `X-Model-Version` header.

**Done when:** all endpoints in Section 19 are implemented, `/docs` shows them, and the API test suite passes.

---

## Phase 8 — Integration, testing, Docker, deployment

### 8.1 Backend Dockerfile

```dockerfile
FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
COPY readmission_ml ./readmission_ml
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./
RUN pip install --no-cache-dir .
COPY models/registry ./models/registry
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
```

### 8.2 `docker-compose.yml`

```yaml
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: readmit
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: readmit
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U readmit"]
      interval: 5s
      retries: 10
  backend:
    build: ./backend
    env_file: ./backend/.env
    depends_on:
      db: {condition: service_healthy}
    ports: ["8000:8000"]
  frontend:
    build: ./frontend
    depends_on: [backend]
    ports: ["8080:80"]
volumes:
  pgdata:
```

### 8.3 CI (`.github/workflows/ci.yml`)

Jobs: `backend` (ruff check → pytest with a tiny fixture model) and `frontend` (npm ci → lint → typecheck → vitest → build). The real model artifact isn't committed; tests use a small model trained on 2,000 fixture rows inside `conftest.py`.

### 8.4 Deployment options (pick one)

| Option | Backend | DB | Frontend | Effort |
|---|---|---|---|---|
| **Local demo only** | docker-compose | Postgres container | nginx container | Lowest; fine for the video |
| Free-tier cloud | Render / Railway / Fly.io (Docker) | Neon or Supabase Postgres | Vercel / Netlify | Medium; gives a public URL for the report |
| Single VM | Docker Compose on any small VM | Same compose | Same compose | Medium |

Whichever you pick, put **only synthetic or dataset rows** into the deployed app, never real patient data.

### 8.5 Smoke test before recording the video

1. `docker compose up --build` from a clean clone.
2. Log in as `clinician@demo` → assess a high-risk example → see drivers and recommendations.
3. Upload `samples/batch_50.csv` → download scored results.
4. Models page shows all three models with curves.
5. `GET /api/v1/health` returns the model version.

---

## Phase 9 — Report and reflection video

### 9.1 Map the work to Annexure-6 chapters

| Report chapter (Annexure-6) | Source in this project |
|---|---|
| Title page, TOC, List of Tables/Figures, Abbreviations | Tables/figures list from Phase 5; abbreviations: EHR, ICD-9, LR, RF, GB, ROC-AUC, PR-AUC, SHAP, SMOTE, CV, API, JWT, CMS, HRRP |
| **1. Introduction** | Background on the chosen Coursera course + healthcare context + project overview and contribution (Section 3.1 gap) |
| **2. Problem Statement** | Section 2: statement, research questions, objectives |
| **3. Methodology** | Data source and cohort (4.2–4.3), cleaning and features (Phase 3), models and tuning (Phase 4), evaluation design (Phase 5), system architecture (Section 5). Justify each choice. Cite TRIPOD. Fold the literature review into Methodology or the Introduction, because Annexure-6 has no separate literature chapter |
| **4. Analysis and Results** | EDA findings → CV results → test results with CIs → statistical comparison → calibration → explainability → fairness → deployed system screenshots → **reflection on how the Coursera course informed the approach** (explicitly asked for) |
| **5. Conclusion** | Answer RQ1–RQ5 one by one; recommendations for hospitals; limitations; future scope (MIMIC-IV, clinical notes/ClinicalBERT, prospective validation, EHR/FHIR integration) |
| 6. References | Section 26 (use one consistent style, e.g., Harvard as in the template) |
| 7. Annexures | Data dictionary, hyperparameter grids, API endpoint list, MIMIC demo cohort SQL, extra figures, GitHub link |
| 8. Declaration | Signed; list GenAI tools and purposes from `docs/ai_usage_log.md` |

### 9.2 Reflection video (≤ 10 min, recorded in the LMS)

| Segment | Time | Content |
|---|---|---|
| Q1 Motivation | 0:00–2:00 | Why readmission: patient harm, cost, HRRP penalties; why this matched the chosen Coursera course |
| Q2 Approach | 2:00–6:30 | Data and label, leakage-safe grouped CV, three models, imbalance handling, calibration, SHAP; **short live demo** of the web app (assessment → drivers → model comparison) |
| Q3 Real-world application | 6:30–9:30 | Discharge planning workflow, capacity-based thresholds, fairness monitoring, what a hospital would need to adopt it |
| Close | 9:30–10:00 | Key result in one sentence |

Rehearse once with a timer. The LMS recorder is the only accepted method.

---

# PART D — REFERENCE

## 19. API specification

Base path: `/api/v1`. Auth: `Authorization: Bearer <JWT>` on all routes except `/health` and `/auth/login`.

| Method | Path | Role | Purpose | Request | Response |
|---|---|---|---|---|---|
| GET | `/health` | public | Liveness + active model | — | `{status, model: {name, version}, db: "ok"}` |
| POST | `/auth/login` | public | Get token | `{email, password}` | `{access_token, token_type, user}` |
| GET | `/auth/me` | any | Current user | — | `{id, email, full_name, role}` |
| GET | `/meta/schema` | any | Form options so the UI doesn't hard-code them | — | `{fields: [{name, label, type, options?, min?, max?, group, help}]}` |
| GET | `/meta/lookups` | any | ID → label maps from `IDS_mapping.csv` | — | `{admission_type: {1: "Emergency", …}, …}` |
| POST | `/predict` | clinician, admin | Score one encounter | `EncounterIn` | `PredictionOut` |
| POST | `/predict/batch` | clinician, admin | Upload CSV | multipart `file` | `{job_id, status}` |
| GET | `/predict/batch/{job_id}` | owner, admin | Poll job | — | `{status, total, scored, failed, errors[], summary}` |
| GET | `/predict/batch/{job_id}/download` | owner, admin | Scored CSV | — | `text/csv` |
| GET | `/predict/template` | any | Blank CSV template with headers | — | `text/csv` |
| GET | `/predictions` | any | History (filters: tier, date range, model, patient_ref) | query | paginated `PredictionOut[]` |
| GET | `/predictions/{id}` | any | One prediction with full input | — | `PredictionOut + input` |
| GET | `/patients` | any | List / search patients | `?q=` | paginated |
| GET | `/patients/{ref}` | any | Patient with prediction history | — | `{patient, predictions[]}` |
| GET | `/models` | any | All versions | — | `[{id, name, version, algorithm, is_active, metrics_test}]` |
| GET | `/models/compare` | any | Side-by-side metrics for active candidates | `?ids=1,2,3` | `{models: [...], metrics: [...]}` |
| GET | `/models/{id}` | any | Model card | — | `model_card.json` |
| GET | `/models/{id}/curves` | any | ROC, PR, calibration points | — | `{roc: [{fpr,tpr,thr}], pr: [...], calibration: [...]}` |
| GET | `/models/{id}/thresholds` | any | Confusion matrix per threshold | — | `[{t, tp, fp, tn, fn, precision, recall, f1}]` |
| POST | `/models/{id}/activate` | admin | Switch active model | — | `{ok: true}` |
| GET | `/explain/global/{model_id}` | any | Global importance | — | `[{feature, label, mean_abs_shap}]` + LR odds ratios when LR |
| GET | `/explain/figures/{model_id}/{name}` | any | Static PNGs (beeswarm, dependence) | — | `image/png` |
| GET | `/analytics/summary` | any | Dashboard KPIs | `?days=30` | `{total, by_tier, mean_prob, daily: [...], recent_high: [...]}` |
| GET | `/analytics/eda` | any | Precomputed EDA aggregates | — | `{class_balance, by_age, by_inpatient, by_a1c, missingness, …}` |
| GET | `/analytics/fairness/{model_id}` | any | Subgroup metrics | — | `{groups: [...], gaps: {...}}` |
| GET | `/admin/audit` | admin | Audit log | query | paginated |
| POST | `/admin/users` | admin | Create user | `{email, full_name, role, password}` | user |

Example `POST /predict` response:
```json
{
  "id": 1042,
  "probability": 0.31,
  "risk_tier": "high",
  "threshold": 0.22,
  "drivers": [
    {"feature": "number_inpatient", "label": "Inpatient visits (past year)", "value": "4", "contribution": 0.62, "direction": "increases"},
    {"feature": "discharge_disposition_id", "label": "Discharge destination", "value": "Skilled nursing facility", "contribution": 0.21, "direction": "increases"},
    {"feature": "number_emergency", "label": "Emergency visits (past year)", "value": "2", "contribution": 0.14, "direction": "increases"},
    {"feature": "A1Cresult", "label": "HbA1c result", "value": "Norm", "contribution": -0.05, "direction": "decreases"},
    {"feature": "age_num", "label": "Age", "value": "75", "contribution": 0.04, "direction": "increases"}
  ],
  "recommendations": [
    "Enrol in transitional-care programme; schedule follow-up within 7 days of discharge",
    "Frequent prior admissions: consider case-manager referral"
  ],
  "model": {"name": "grad_boost", "version": "v1"},
  "created_at": "2026-12-20T09:14:03Z"
}
```
(Values are illustrative.)

---

## 20. Database schema

```mermaid
erDiagram
    users ||--o{ predictions : creates
    users ||--o{ batch_jobs : submits
    users ||--o{ audit_log : performs
    patients ||--o{ predictions : has
    model_versions ||--o{ predictions : produced
    batch_jobs ||--o{ predictions : contains

    users {
        int id PK
        string email UK
        string full_name
        string password_hash
        string role "admin|clinician|analyst"
        bool is_active
        timestamptz created_at
    }
    patients {
        int id PK
        string patient_ref UK "pseudonymous ID, never a name"
        string gender
        string age_bracket
        timestamptz created_at
    }
    model_versions {
        int id PK
        string name
        string version
        string algorithm
        string artifact_path
        jsonb card
        jsonb metrics_test
        float threshold
        bool is_active
        timestamptz trained_at
    }
    predictions {
        bigint id PK
        int patient_id FK "nullable"
        int model_version_id FK
        int user_id FK
        int batch_job_id FK "nullable"
        jsonb input
        float probability
        string risk_tier
        jsonb drivers
        jsonb recommendations
        timestamptz created_at
    }
    batch_jobs {
        int id PK
        int user_id FK
        string filename
        string status "queued|running|done|failed"
        int total_rows
        int scored_rows
        int failed_rows
        jsonb errors
        string result_path
        timestamptz created_at
        timestamptz finished_at
    }
    audit_log {
        bigint id PK
        int user_id FK
        string action
        string entity
        string entity_id
        jsonb meta
        string ip
        timestamptz created_at
    }
```

Indexes: `predictions(created_at)`, `predictions(risk_tier)`, `predictions(patient_id)`, partial unique index `model_versions(is_active) WHERE is_active`.

---

## 21. Configuration and environment variables

`backend/.env.example`:
```dotenv
APP_ENV=development
DATABASE_URL=postgresql+psycopg://readmit:change_me@db:5432/readmit
# DATABASE_URL=sqlite:///./dev.db          # local without Docker
JWT_SECRET=change_me_to_a_long_random_string
JWT_EXPIRE_MINUTES=480
CORS_ORIGINS=["http://localhost:5173","http://localhost:8080"]
MODEL_REGISTRY_DIR=./models/registry
ACTIVE_MODEL=grad_boost:v1                 # fallback if DB has no active row
BATCH_MAX_ROWS=10000
LOG_LEVEL=INFO
POSTGRES_PASSWORD=change_me
```

Rules: `.env` is never committed; `JWT_SECRET` is generated with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

---

## 22. Testing strategy

| Layer | Tests | Examples |
|---|---|---|
| Unit (features) | Pure functions | `icd9_group("250.83") == "Diabetes"`, `"V57"→"Other"`, `"459.9"→"Circulatory"`, `"?"→"Missing"`; `engineer` output columns equal `FEATURES`; age `"[70-80)"→75` |
| Unit (cleaning) | Cohort rules | Expired/hospice rows removed; target only 1 for `<30` |
| ML: leakage | Splits | No `patient_nbr` in both train and test; OOF predictions use grouped folds |
| ML: quality gate | Fixture model | Test ROC-AUC on the fixture is > 0.60 (catches broken pipelines) |
| ML: invariance / directional | Behaviour | Raising `number_inpatient` 0 → 5 increases mean predicted risk across 200 sampled rows; changing `patient_ref` doesn't change the output |
| ML: train/serve parity | Consistency | `pipeline.predict_proba(raw_test_rows)` equals the API `/predict` output for the same rows |
| API | `TestClient` | 401 without a token; 422 on `time_in_hospital=0`; 200 with a valid payload and `probability ∈ [0,1]`; batch with 3 bad rows reports exactly those 3 |
| Contract | OpenAPI | Frontend TypeScript types generated from `/openapi.json` (see the frontend file) so drift shows up as a type error |

Coverage target: ≥ 80% on `readmission_ml/` and `app/services/`.

---

## 23. Security, privacy and ethics

- **Data licence:** cite the UCI dataset (CC BY 4.0). If you use MIMIC, follow the PhysioNet DUA: **never upload MIMIC data to GitHub, cloud APIs or GenAI tools**, and never deploy a MIMIC-trained model on a public URL with MIMIC rows.
- **No PHI in the app:** the patient identifier is a pseudonymous `patient_ref`; no names or dates of birth.
- **Auth:** hashed passwords (argon2), JWT expiry, role checks on every route, audit log of every prediction and model switch.
- **Transport:** HTTPS in any deployed version; CORS limited to the frontend origin.
- **Disclaimer** on every screen and in the API docs: *"Research prototype for an academic capstone. Not a medical device. Not for clinical decision-making."*
- **Fairness:** report subgroup gaps (Phase 5.4); discuss `race` and `payer_code` as sensitive attributes. Run an ablation without `race` and report the effect.
- **Automation bias:** the UI always shows drivers and uncertainty alongside the score, never a bare "high risk".

---

## 24. Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Coursera certificate not completed | Medium | **Fail** | Start Week 0; target done by end of Week 3; check the name on the certificate |
| MIMIC credentialing delayed | High | Low (with this plan) | UCI is primary; MIMIC demo appendix; full MIMIC is optional |
| Data leakage (same patient in train and test, SMOTE before split) | Medium | High (invalid results) | Grouped splits; imblearn pipeline; leakage unit tests |
| Low AUC (≈ 0.65) seen as "bad" | High | Medium | Frame with literature benchmarks (Section 2.4, 3.2); emphasise PR-AUC, calibration, lift |
| Frontend overruns | Medium | Low for marks | Freeze ML by Week 3; Plan B Streamlit |
| Train/serve skew | Medium | High | Shared `readmission_ml` package; parity test |
| sklearn version mismatch when loading the model | Medium | Medium | Pin version; check in registry loader; build the Docker image from the same lockfile |
| Report deviates from Annexure-6 format | Low | Medium | Use the chapter map in Phase 9.1 as the skeleton |
| Video over 10 min or not recorded in the LMS | Low | High | Script and rehearse; use the LMS recorder only |
| GenAI use not declared | Low | High (integrity) | Keep `ai_usage_log.md` from Day 1 |

---

## 25. Final submission checklist

**Mandatory submissions**
- [ ] Coursera course certificate (Annexure-5A course linked to this problem), showing the student's name
- [ ] Final Project Report in Annexure-6 format, **signed** Declaration including GenAI usage
- [ ] Reflection video recorded **in the LMS**, ≤ 10 minutes, answering the three questions
- [ ] (Formative, Step 1) earlier Coursera set + reflection video, if not already done

**Technical**
- [ ] Data pipeline reproducible from raw CSV with one command
- [ ] LR, RF, GB trained with grouped stratified 5-fold CV; held-out patient-disjoint test set
- [ ] Metrics with 95% CI; statistical comparison; calibration; SHAP; fairness tables
- [ ] Model registry with `model_card.json`
- [ ] FastAPI with auth, single + batch prediction, models, explainability and analytics endpoints
- [ ] React frontend (or Streamlit Plan B) connected to the API
- [ ] Tests passing in CI; Docker Compose runs from a clean clone
- [ ] README with setup steps, results table and screenshots

---

## 26. References

1. Jencks, S.F., Williams, M.V. and Coleman, E.A. (2009) 'Rehospitalizations among patients in the Medicare fee-for-service program', *New England Journal of Medicine*, 360(14), pp. 1418–1428.
2. Kansagara, D. et al. (2011) 'Risk prediction models for hospital readmission: a systematic review', *JAMA*, 306(15), pp. 1688–1698.
3. van Walraven, C. et al. (2010) 'Derivation and validation of an index to predict early death or unplanned readmission after discharge from hospital to the community', *CMAJ*, 182(6), pp. 551–557.
4. Donzé, J. et al. (2013) 'Potentially avoidable 30-day hospital readmissions in medical patients: derivation and validation of a prediction model', *JAMA Internal Medicine*, 173(8), pp. 632–638.
5. Strack, B. et al. (2014) 'Impact of HbA1c measurement on hospital readmission rates: analysis of 70,000 clinical database patient records', *BioMed Research International*, 2014, Article ID 781670.
6. Johnson, A.E.W. et al. (2016) 'MIMIC-III, a freely accessible critical care database', *Scientific Data*, 3, 160035.
7. Johnson, A.E.W. et al. (2023) 'MIMIC-IV, a freely accessible electronic health record dataset', *Scientific Data*, 10, 1.
8. Chawla, N.V. et al. (2002) 'SMOTE: synthetic minority over-sampling technique', *Journal of Artificial Intelligence Research*, 16, pp. 321–357.
9. Lundberg, S.M. and Lee, S.-I. (2017) 'A unified approach to interpreting model predictions', *Advances in Neural Information Processing Systems*, 30.
10. Chen, T. and Guestrin, C. (2016) 'XGBoost: a scalable tree boosting system', *Proceedings of the 22nd ACM SIGKDD*, pp. 785–794.
11. Pedregosa, F. et al. (2011) 'Scikit-learn: machine learning in Python', *Journal of Machine Learning Research*, 12, pp. 2825–2830.
12. Collins, G.S. et al. (2015) 'Transparent reporting of a multivariable prediction model for individual prognosis or diagnosis (TRIPOD)', *Annals of Internal Medicine*, 162(1), pp. 55–63.
13. Huang, K., Altosaar, J. and Ranganath, R. (2019) 'ClinicalBERT: modeling clinical notes and predicting hospital readmission', arXiv:1904.05342.
14. Comparison of machine-learning and logistic regression models for prediction of 30-day unplanned readmission in electronic health records (2024). Available at: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11335098/
15. UCI Machine Learning Repository: Diabetes 130-US Hospitals for Years 1999–2008. https://archive.ics.uci.edu/dataset/296
16. PhysioNet: MIMIC-IV Clinical Database Demo v2.2. https://physionet.org/content/mimic-iv-demo/2.2/

> Check every reference's details (volume, pages) against the original source before final submission.

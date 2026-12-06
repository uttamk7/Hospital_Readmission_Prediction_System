# Hospital Readmission Prediction System
## Part 2 of 2 — Frontend Architecture (React Web Application)

> **Companion file:** [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) covers capstone rules, prior work, datasets, the ML pipeline, the FastAPI backend, the database and the report.
> This file covers the clinician-facing web app: what each page does, how it talks to the API, how it is built, tested and deployed, and the frontend phase plan.

---

## Table of Contents

1. [Where the frontend fits](#1-where-the-frontend-fits)
2. [All project phases at a glance](#2-all-project-phases-at-a-glance)
3. [Users and what they need](#3-users-and-what-they-need)
4. [Technology stack](#4-technology-stack)
5. [Application architecture](#5-application-architecture)
6. [Folder structure](#6-folder-structure)
7. [Routing and access control](#7-routing-and-access-control)
8. [Page-by-page specification (with wireframes)](#8-page-by-page-specification)
9. [Component library](#9-component-library)
10. [Charts catalogue](#10-charts-catalogue)
11. [Data layer: API client, types, queries](#11-data-layer-api-client-types-queries)
12. [Forms and validation](#12-forms-and-validation)
13. [Design system](#13-design-system)
14. [Accessibility, responsiveness, UX states](#14-accessibility-responsiveness-ux-states)
15. [Frontend phase plan](#15-frontend-phase-plan)
16. [Testing strategy](#16-testing-strategy)
17. [Build, Docker and deployment](#17-build-docker-and-deployment)
18. [Plan B: Streamlit fallback](#18-plan-b-streamlit-fallback)
19. [Screenshots for the report and demo script for the video](#19-screenshots-for-the-report-and-demo-script-for-the-video)
20. [Frontend checklist](#20-frontend-checklist)

---

## 1. Where the frontend fits

```mermaid
flowchart LR
    U[Clinician / Analyst / Admin<br/>browser] --> SPA[React SPA<br/>Vite build served by nginx]
    SPA -->|/api/v1/* JSON + JWT| API[FastAPI backend]
    API --> MODEL[Active ML pipeline<br/>LR · RF · GB]
    API --> DB[(PostgreSQL)]
    API --> REG[(Model registry:<br/>curves, SHAP, fairness JSON)]
```

The frontend has **no ML logic**. It:
1. Collects encounter data through a validated form (or a CSV upload).
2. Sends it to `POST /api/v1/predict` (or `/predict/batch`).
3. Shows the calibrated probability, risk tier, top drivers and recommendations.
4. Visualises model performance, explainability, fairness and EDA from precomputed JSON served by the API.

This keeps the frontend simple and guarantees that what the UI shows comes from the same model and analysis as the report.

---

## 2. All project phases at a glance

Full detail for the backend/ML phases is in the backend file; frontend phases are detailed in [Section 15](#15-frontend-phase-plan). Total window: **5 weeks** (Track 2 Coursera Capstone).

| Phase | Name | Owner | Week | Key output | Frontend dependency |
|---|---|---|---|---|---|
| 0 | Setup and admin | All | 0 | Repo, environments, data, Coursera enrolment | Scaffold the Vite app (F0) |
| 1 | Problem framing and literature | ML | 1 | Report Ch. 1–2 draft | — |
| 2 | Data acquisition and EDA | ML | 1 | EDA notebook + `eda_summary.json` | Data Explorer page (F8) |
| 3 | Cleaning and feature engineering | ML | 2 | `readmission_ml` package + tests | Form fields = raw dataset columns (F3) |
| 4 | Modelling LR / RF / GB | ML | 2 | Tuned models, CV results | — |
| 5 | Evaluation, calibration, SHAP, fairness | ML | 3 | Frozen metrics + curve/SHAP/fairness JSON | Models, Explainability, Fairness pages (F5, F8) |
| 6 | Model packaging and registry | ML/BE | 3 | `model_card.json`, registry | Model badge, model switcher (F5) |
| 7 | Backend API | BE | 3–4 | All endpoints, `/docs` | Every page |
| 8 | Integration, testing, Docker, deploy | All | 4–5 | CI green, `docker compose up` works | F9 |
| 9 | Report + reflection video | All | 5 | Annexure-6 report, ≤ 10 min LMS video | Screenshots and live demo (Section 19) |

**Golden rule:** the frontend never blocks the ML results. Build it against **mock data (MSW)** from Week 1, so it doesn't wait for the backend, and switch to the real API in Week 3.

---

## 3. Users and what they need

| Persona | Goal | Primary pages |
|---|---|---|
| **Clinician / discharge nurse** (`clinician`) | "Before this patient goes home, how likely are they to come back within 30 days, why, and what should I do?" | Assess, Patient detail, Dashboard |
| **Care-coordination manager** (`clinician`) | "Which of today's discharges need follow-up calls?" | Batch scoring, Dashboard, Predictions history |
| **Data analyst / examiner** (`analyst`) | "How good is the model, is it fair, and what drives it?" | Models, Explainability, Fairness, Data Explorer, About |
| **Admin** (`admin`) | Manage users, activate model versions, view the audit log | Admin |

Core user stories (acceptance tests in Section 16):
1. *As a clinician*, I fill in an encounter and within 2 seconds see the risk %, tier, the 5 factors that drove it and suggested actions.
2. *As a coordinator*, I upload a CSV of today's discharges, see them ranked by risk, and download the scored file.
3. *As an analyst*, I compare LR, RF and GB on ROC/PR/calibration, and move a threshold slider to see the precision/recall trade-off.
4. *As an analyst*, I see which features matter globally and whether recall differs by age, gender or race.
5. *As an admin*, I activate a different model version, and new predictions use it.

---

## 4. Technology stack

| Concern | Choice | Why |
|---|---|---|
| Framework | **React 18 + TypeScript** | Industry standard, strong typing for API contracts |
| Build tool | **Vite 5** | Fast dev server, simple config |
| Styling | **Tailwind CSS 3.4** | Utility classes, consistent spacing/colours |
| UI primitives | **shadcn/ui** (Radix UI under the hood) | Accessible dialogs, selects, tabs, tooltips; code lives in your repo |
| Icons | lucide-react | Clean, consistent |
| Routing | React Router 6 | Nested layouts, protected routes |
| Server state | **TanStack Query 5** | Caching, loading/error states, retries, polling (batch jobs) |
| Client state | React context (auth) + URL search params (filters) | No Redux needed at this scale |
| HTTP | axios (or `fetch` wrapper) | Interceptors for JWT and 401 handling |
| Forms | **React Hook Form + Zod** | Fast forms, schema validation mirroring the backend Pydantic model |
| Charts | **Recharts 2** | ROC/PR lines, bars, donut, area, radial gauge |
| CSV | PapaParse | Client-side preview and header validation before upload |
| Dates | date-fns | Formatting |
| API types | **openapi-typescript** | Generate TS types from FastAPI's `/openapi.json`, so backend changes show up as type errors |
| Mock API | **MSW (Mock Service Worker)** | Build the UI before the backend is ready; reuse the mocks in tests |
| Unit/component tests | Vitest + React Testing Library | Fast, Vite-native |
| E2E tests | Playwright | Real browser flows: login → assess → result |
| Lint/format | ESLint + Prettier | Consistency |

Pin exact versions in `package-lock.json`; run `npm ci` in CI and Docker.

---

## 5. Application architecture

### 5.1 Layers

```
┌─────────────────────────────────────────────────────────────┐
│ Pages (routes)          AssessPage, DashboardPage, ...      │  composition only
├─────────────────────────────────────────────────────────────┤
│ Feature components      EncounterForm, RiskResultCard,      │  domain UI
│                         ModelComparisonTable, RocChart ...  │
├─────────────────────────────────────────────────────────────┤
│ Shared UI (shadcn)      Button, Card, Tabs, Dialog, Table   │  generic, no domain
├─────────────────────────────────────────────────────────────┤
│ Hooks (TanStack Query)  usePredict, useModels, useCurves... │  server state
├─────────────────────────────────────────────────────────────┤
│ API client              apiClient (axios) + generated types │  HTTP + auth header
└─────────────────────────────────────────────────────────────┘
```

Rules:
- Pages never call axios directly; they call hooks.
- Hooks never contain JSX; components never contain URLs.
- All API types come from `src/api/schema.d.ts` (generated), re-exported with friendly names in `src/api/types.ts`.

### 5.2 Single-prediction data flow

```mermaid
sequenceDiagram
    participant F as EncounterForm (RHF + Zod)
    participant H as usePredict (useMutation)
    participant C as apiClient
    participant API as FastAPI
    participant R as RiskResultCard

    F->>F: client-side validation (Zod)
    F->>H: mutate(values)
    H->>C: POST /api/v1/predict
    C->>API: JSON + Bearer token
    API-->>C: 200 PredictionOut | 422 field errors
    C-->>H: data / error
    H-->>F: on 422: setError(field, msg)
    H-->>R: on 200: render gauge, tier, drivers, recommendations
    H->>H: invalidate ["predictions"], ["analytics","summary"]
```

---

## 6. Folder structure

```
frontend/
├── index.html
├── package.json
├── vite.config.ts             # dev proxy /api -> http://localhost:8000
├── tailwind.config.ts
├── tsconfig.json
├── Dockerfile
├── nginx.conf
├── .env.example               # VITE_API_BASE_URL=/api/v1
├── public/
│   ├── favicon.svg
│   └── samples/
│       ├── batch_template.csv
│       └── batch_example_50.csv
├── src/
│   ├── main.tsx               # QueryClientProvider, RouterProvider, AuthProvider
│   ├── app/
│   │   ├── router.tsx
│   │   ├── queryClient.ts
│   │   └── providers.tsx
│   ├── api/
│   │   ├── client.ts          # axios instance + interceptors
│   │   ├── schema.d.ts        # GENERATED by openapi-typescript (do not edit)
│   │   ├── types.ts           # friendly aliases: Encounter, Prediction, ModelVersion...
│   │   └── endpoints.ts       # typed functions: predict(), getModels(), ...
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── usePredict.ts
│   │   ├── useBatch.ts
│   │   ├── useModels.ts
│   │   ├── useExplain.ts
│   │   ├── useAnalytics.ts
│   │   └── usePatients.ts
│   ├── features/
│   │   ├── auth/              # LoginForm, ProtectedRoute, RoleGate
│   │   ├── assess/            # EncounterForm, steps/*, RiskResultCard, DriversChart,
│   │   │                      # RecommendationsList, RiskGauge, presets.ts, fieldConfig.ts
│   │   ├── dashboard/         # KpiCards, TierDonut, TrendChart, HighRiskTable, TopDriversBar
│   │   ├── batch/             # CsvDropzone, CsvPreview, JobProgress, BatchResultsTable
│   │   ├── patients/          # PatientsTable, PatientHeader, RiskHistoryChart
│   │   ├── models/            # ModelComparisonTable, RocChart, PrChart, CalibrationChart,
│   │   │                      # ConfusionMatrix, ThresholdSlider, ModelCardDrawer
│   │   ├── explain/           # GlobalImportanceBar, OddsRatioTable, ShapFigure
│   │   ├── fairness/          # SubgroupMetricsTable, TprGapChart
│   │   ├── data/              # ClassBalanceChart, RateByGroupChart, MissingnessChart
│   │   └── admin/             # UsersTable, AuditLogTable, ActivateModelDialog
│   ├── components/
│   │   ├── ui/                # shadcn generated: button, card, tabs, dialog, select...
│   │   ├── layout/            # AppShell, Sidebar, Topbar, PageHeader, DisclaimerBanner
│   │   └── common/            # RiskBadge, EmptyState, ErrorState, LoadingSkeleton,
│   │                          # ChartCard (with "view as table"), Pagination
│   ├── pages/                 # one file per route, thin
│   ├── lib/
│   │   ├── format.ts          # pct(), num(), date()
│   │   ├── risk.ts            # tier colours/labels/icons
│   │   └── featureLabels.ts   # "number_inpatient" -> "Inpatient visits (past year)"
│   ├── mocks/                 # MSW handlers + fixtures (used in dev + tests)
│   └── styles/globals.css
└── tests/
    ├── unit/                  # Vitest + RTL
    └── e2e/                   # Playwright
```

---

## 7. Routing and access control

| Path | Page | Roles | In sidebar |
|---|---|---|---|
| `/login` | Login | public | — |
| `/` | Dashboard | all | ✔ Dashboard |
| `/assess` | New risk assessment | clinician, admin | ✔ Assess patient |
| `/batch` | Batch scoring | clinician, admin | ✔ Batch scoring |
| `/predictions` | Predictions history | all | ✔ History |
| `/patients` | Patients list | all | ✔ Patients |
| `/patients/:ref` | Patient detail | all | — |
| `/models` | Model comparison and performance | all | ✔ Models |
| `/explainability` | Global explainability | all | ✔ Explainability |
| `/fairness` | Fairness audit | all | ✔ Fairness |
| `/data` | Data explorer (EDA) | all | ✔ Data explorer |
| `/about` | Methodology, dataset, limitations, references | all | ✔ About |
| `/admin` | Users, model activation, audit log | admin | ✔ Admin |
| `*` | 404 | — | — |

```tsx
// src/features/auth/ProtectedRoute.tsx
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import type { Role } from "@/api/types";

export function ProtectedRoute({ roles }: { roles?: Role[] }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return null;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}
```

The backend enforces roles too. The frontend check is for UX only.

---

## 8. Page-by-page specification

Every authenticated page uses `AppShell`: a left sidebar, a top bar (active model badge, user menu) and a **persistent disclaimer banner**: *"Research prototype for an academic capstone. Not a medical device. Not for clinical decision-making."*

### 8.1 Login (`/login`)

```
┌──────────────────────────────────────────┐
│        ⚕  Readmission Risk               │
│   30-day readmission prediction          │
│                                          │
│   Email     [______________________]     │
│   Password  [______________________]     │
│             [        Sign in        ]    │
│                                          │
│   Demo accounts: clinician@demo / analyst@demo
└──────────────────────────────────────────┘
```
- `POST /auth/login` → store the token (Section 11.4) → redirect to `state.from` or `/`.
- Errors: "Email or password is incorrect" (never reveal which one).

### 8.2 Dashboard (`/`)

```
┌ Dashboard ───────────────────────────── Last 30 days ▾ ┐
│ ┌Assessments┐ ┌High risk ┐ ┌Mean risk ┐ ┌Active model ─────┐ │
│ │   412     │ │ 18.2%    │ │ 13.4%    │ │ Grad Boost v1    │ │
│ │ +12% wk   │ │ 75 pts   │ │          │ │ ROC-AUC 0.6x     │ │
│ └───────────┘ └──────────┘ └──────────┘ └──────────────────┘ │
│ ┌ Risk tier mix (donut) ─┐ ┌ Assessments per day (stacked area) ┐│
│ │   Low / Med / High     │ │  ▁▂▃▅▃▂▄▆ ...                     ││
│ └────────────────────────┘ └───────────────────────────────────┘│
│ ┌ Top global risk drivers (bar) ┐ ┌ Recent high-risk patients ─┐ │
│ │ Inpatient visits  ██████████  │ │ ref  | risk | date | view  │ │
│ │ Discharge dest.   ██████      │ │ P-102| 41%  | ...  |  →    │ │
│ └───────────────────────────────┘ └────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```
- Data: `GET /analytics/summary?days=30`, `GET /explain/global/{activeModelId}`, `GET /models` (active badge).
- Empty state: "No assessments yet. Start with **Assess patient** or **Batch scoring**."

### 8.3 Assess patient (`/assess`), the core page

Layout: **form on the left (multi-step), result on the right** (stacked on mobile).

```
┌ New risk assessment ───────────────────────────── [Load example ▾] ┐
│ Steps: ① Patient  ② Admission  ③ Utilisation  ④ Diagnoses  ⑤ Labs & meds │
│ ┌ Form ─────────────────────────────┐ ┌ Result ──────────────────────┐ │
│ │ ① Patient                          │ │      ╭───────╮               │ │
│ │ Patient ref  [P-000123        ]    │ │     │  31 %  │  HIGH RISK ▲  │ │
│ │ Age          [ 70–80        ▾]     │ │      ╰───────╯               │ │
│ │ Gender       (•) Female ( ) Male   │ │ Threshold 22% · Grad Boost v1 │ │
│ │ Race         [ Caucasian    ▾]     │ │                               │ │
│ │                                    │ │ Why this score (top factors)  │ │
│ │          [ Back ]  [ Next → ]      │ │ Inpatient visits = 4  ████▶ +│ │
│ │                                    │ │ Discharge = SNF       ██▶   +│ │
│ │ (last step: [ Predict risk ])      │ │ ED visits = 2         █▶    +│ │
│ └────────────────────────────────────┘ │ HbA1c = Norm        ◀█      −│ │
│                                        │                               │ │
│                                        │ Suggested actions (illustrative)│
│                                        │ • Transitional care, f/u ≤7 d │ │
│                                        │ • Case-manager referral       │ │
│                                        │ [Save to patient] [Print] [New]│ │
│                                        └───────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────┘
```

Form steps and fields (names match the raw dataset columns; see backend Section 7.2):

| Step | Fields | Input type |
|---|---|---|
| ① Patient | `patient_ref` (optional), `age` (bracket), `gender`, `race` | text, select, radio, select |
| ② Admission | `admission_type_id`, `admission_source_id`, `discharge_disposition_id`, `medical_specialty`, `time_in_hospital` (1–14) | selects with labels from `/meta/lookups`; number stepper |
| ③ Utilisation | `number_outpatient`, `number_emergency`, `number_inpatient` (past year), `num_lab_procedures`, `num_procedures`, `num_medications` | number inputs with min/max |
| ④ Diagnoses | `diag_1` (required), `diag_2`, `diag_3` (ICD-9), `number_diagnoses` | ICD-9 combobox with search over common codes + free text matching the regex; the group label (e.g., "Circulatory") is shown live |
| ⑤ Labs and meds | `A1Cresult`, `max_glu_serum`, `change`, `diabetesMed`, then a **medication grid**: rows = drugs, segmented control `No / Steady / Up / Down`; only `insulin`, `metformin`, `glipizide`, `glyburide` are shown by default; "Show all 21 medications" expands the rest | selects, segmented controls |

Behaviour
- **Load example** menu: "High-risk example", "Low-risk example", "Random row from test set" (from `/predict/examples`, if added). This is great for the demo video.
- A review summary appears before submit (collapsible).
- `usePredict` mutation; while pending the button shows a spinner and the form is locked.
- On 422, map `detail[].loc` to fields and jump to the step containing the first error.
- The result card uses `aria-live="polite"` so screen readers announce the score.
- **Save to patient** attaches the prediction to `patient_ref` (already persisted by the API; this button just navigates to the patient page).
- **Print** uses a print stylesheet: one-page summary with the disclaimer.
- The form state persists in `sessionStorage` (draft) so a refresh doesn't lose input.

### 8.4 Batch scoring (`/batch`)

```
┌ Batch scoring ─────────────────────────────────────────────┐
│ 1. Download template  [⬇ batch_template.csv]               │
│ 2. Upload file        ┌───────────────────────────────┐    │
│                       │  Drag & drop CSV or click     │    │
│                       └───────────────────────────────┘    │
│    Preview: 50 rows · 47 columns · ✔ headers valid         │
│    [ Start scoring ]                                       │
│ 3. Progress  ███████████░░░░ 34 / 50                       │
│ 4. Results  Filter: [All tiers ▾]  Search: [____]  [⬇ CSV] │
│    ref    | age   | risk ▼ | tier | top driver        |    │
│    P-0042 | 80–90 | 47%    | HIGH | Inpatient visits  | →  │
│    ...                                                      │
│    ⚠ 3 rows failed validation  [view errors]               │
└────────────────────────────────────────────────────────────┘
```
- Client-side checks with PapaParse before upload: required headers present, ≤ 10,000 rows, ≤ 5 MB.
- `POST /predict/batch` → `job_id` → `useQuery` polling `GET /predict/batch/{id}` every 1.5 s (`refetchInterval` stops when status is `done` or `failed`).
- Results table: sortable by risk by default (descending), with a tier filter and a row click that opens the full prediction drawer.
- Errors dialog: row number, field, message.

### 8.5 Predictions history (`/predictions`)

Table of all predictions with filters in the **URL** (`?tier=high&from=2026-12-01&model=3`), so views are shareable. Columns: date, patient ref, risk %, tier, model version, user. Row → drawer with the full input and drivers.

### 8.6 Patients (`/patients`, `/patients/:ref`)

- List: search by `patient_ref`, last risk, last assessed, number of assessments.
- Detail: header (ref, age bracket, gender) → **risk history line chart** (probability over time with tier bands) → table of encounters/predictions → "New assessment for this patient" (pre-fills `patient_ref` and demographics).

### 8.7 Models (`/models`): the examiner's favourite page

```
┌ Model comparison ───────────────────────────────────────────────┐
│ ┌ Metrics (held-out test, 95% CI) ────────────────────────────┐ │
│ │ Model         ROC-AUC        PR-AUC       Brier   Recall  F1 │ │
│ │ Logistic Reg  0.6x [..,..]   0.2x [..]    0.09x   0.6x   .. │ │
│ │ Random Forest 0.6x [..,..]   ...                            │ │
│ │ Grad Boosting 0.6x [..,..]   ...          ★ active          │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ Tabs: [ ROC ] [ Precision-Recall ] [ Calibration ] [ Confusion ] │
│ ┌ ROC curves (3 lines + diagonal) ────────────────────────────┐ │
│ │                                                             │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ ┌ Threshold explorer ─────────────────────────────────────────┐ │
│ │ Threshold  ●────────────○──────────  0.22                    │ │
│ │ ┌ TP 1,412 │ FN   826 ┐  Recall 0.63  Precision 0.21         │ │
│ │ │ FP 5,301 │ TN 12,269┘  Flagged 34% of patients            │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ [ View model card ]   (admin) [ Set as active ]                   │
└──────────────────────────────────────────────────────────────────┘
```
(Numbers are placeholders.)
- Data: `GET /models`, `GET /models/compare`, `GET /models/{id}/curves`, `GET /models/{id}/thresholds`.
- **Threshold explorer**: slider from 0.01 to 0.99 in 0.01 steps; reads the precomputed confusion matrix for that threshold (no recompute). It shows recall, precision, specificity, % flagged and "patients needing follow-up per 1,000 discharges". This makes the precision/recall trade-off concrete in the video.
- Calibration tab: reliability curve per model + diagonal + Brier score in the legend.
- Model card drawer: renders `model_card.json` (hyperparameters, training data, intended use, limitations).

### 8.8 Explainability (`/explainability`)

- Model selector (defaults to active).
- **Global importance bar** (mean |SHAP| per original feature, top 15) from `/explain/global/{id}`.
- **SHAP beeswarm** and **dependence plots** as images from `/explain/figures/{id}/{name}` (generated in Phase 5; SHAP's own plots are more faithful than re-drawing them).
- For LR: **odds-ratio table** with 95% CI and a forest-plot style chart.
- Text box: "How to read SHAP values" (two sentences).

### 8.9 Fairness (`/fairness`)

- Group selector: Gender | Race | Age band.
- Table: group, n, base rate, ROC-AUC, recall (TPR), FPR, precision.
- Bar chart of recall by group with a reference line at the overall recall; the **equal-opportunity gap** shown as a KPI.
- Interpretation note written by the team (from the report's discussion).

### 8.10 Data explorer (`/data`)

Charts from `GET /analytics/eda` (precomputed in Phase 2):
class balance · encounters per patient · readmission rate by age · by `number_inpatient` · by `A1Cresult` · by discharge destination · by primary diagnosis group · missingness by column · numeric correlation heatmap (image).

Each chart has a one-line insight caption ("Patients with ≥ 2 prior inpatient visits are readmitted at about 2× the base rate"). Write these captions from your actual EDA results.

### 8.11 About (`/about`)

Static content (MDX or TSX): problem, dataset (with licence and citation), label definition, methodology summary, the three models, evaluation design, limitations, ethics and disclaimer, team, GitHub link, references. This page doubles as a mini-report for the video.

### 8.12 Admin (`/admin`)

Tabs: **Users** (create, deactivate, change role) · **Models** (list versions, activate with a confirm dialog) · **Audit log** (filterable table).

### 8.13 404 and error boundary

- 404 page with a link home.
- A top-level React error boundary with a "Something went wrong — reload" message, plus a console log of the error in dev.

---

## 9. Component library

| Component | Props (key) | Notes |
|---|---|---|
| `RiskBadge` | `tier: "low" \| "medium" \| "high"` | Colour **plus** icon (●/▲/◆) **plus** text, never colour alone |
| `RiskGauge` | `probability: number; threshold: number` | Recharts `RadialBarChart`; centre text "31%"; threshold tick |
| `DriversChart` | `drivers: Driver[]` | Horizontal diverging bars; red to the right = increases risk; blue to the left = decreases; value labels; screen-reader table |
| `RecommendationsList` | `items: string[]` | Header "Suggested actions (illustrative, not clinical guidance)" |
| `RiskResultCard` | `prediction: Prediction` | Composes gauge + badge + drivers + recommendations + model info |
| `EncounterForm` | `defaultValues?, onResult` | Multi-step, RHF + Zod, step validation |
| `MedicationGrid` | `control` | Segmented control per drug; "show all" toggle |
| `Icd9Combobox` | `name, control` | Searchable list of common ICD-9 codes + free entry; shows the group live |
| `KpiCard` | `label, value, delta?, hint?` | Dashboard tiles |
| `ChartCard` | `title, caption?, children, table?` | Wraps every chart; "View as table" toggle for accessibility and copy-paste |
| `RocChart` / `PrChart` / `CalibrationChart` | `series: {name, points}[]` | Recharts `LineChart`, numeric axes 0–1, `ReferenceLine` diagonal |
| `ConfusionMatrix` | `tp, fp, tn, fn` | CSS grid heatmap (Recharts has no heatmap) |
| `ThresholdSlider` | `rows: ThresholdRow[]; value; onChange` | Binary search on rows by `t` |
| `CsvDropzone` | `onFile` | Drag-and-drop, type/size checks |
| `DataTable` | `columns, data, pagination` | Built on shadcn Table; sorting; sticky header |
| `DisclaimerBanner` | — | Always visible; cannot be dismissed permanently |
| `EmptyState` / `ErrorState` / `LoadingSkeleton` | — | Used by every data component |

Example: `DriversChart`

```tsx
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Driver } from "@/api/types";

export function DriversChart({ drivers }: { drivers: Driver[] }) {
  const data = drivers.map((d) => ({ name: `${d.label} = ${d.value}`, value: d.contribution }));
  return (
    <ResponsiveContainer width="100%" height={40 * data.length + 20}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24 }}>
        <XAxis type="number" hide domain={["dataMin", "dataMax"]} />
        <YAxis type="category" dataKey="name" width={220} tick={{ fontSize: 12 }} />
        <ReferenceLine x={0} stroke="currentColor" strokeOpacity={0.4} />
        <Tooltip formatter={(v: number) => (v > 0 ? `+${v.toFixed(2)} (raises risk)` : `${v.toFixed(2)} (lowers risk)`)} />
        <Bar dataKey="value" radius={4}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.value >= 0 ? "var(--risk-up)" : "var(--risk-down)"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
```

---

## 10. Charts catalogue

| # | Chart | Page | Recharts type | Endpoint |
|---|---|---|---|---|
| C1 | Risk gauge | Assess | `RadialBarChart` | `/predict` |
| C2 | Top drivers (diverging bar) | Assess, Prediction drawer | `BarChart` vertical | `/predict` |
| C3 | Tier mix donut | Dashboard | `PieChart` (innerRadius) | `/analytics/summary` |
| C4 | Assessments per day by tier | Dashboard | `AreaChart` stacked | `/analytics/summary` |
| C5 | Top global drivers | Dashboard, Explainability | `BarChart` horizontal | `/explain/global/{id}` |
| C6 | ROC overlay (3 models) | Models | `LineChart` numeric x | `/models/{id}/curves` |
| C7 | PR overlay + base-rate line | Models | `LineChart` | `/models/{id}/curves` |
| C8 | Calibration (reliability) | Models | `LineChart` + `ReferenceLine` | `/models/{id}/curves` |
| C9 | Confusion matrix | Models | CSS grid | `/models/{id}/thresholds` |
| C10 | Precision/recall vs threshold | Models | `LineChart` 2 series + cursor | `/models/{id}/thresholds` |
| C11 | Odds ratios (forest plot) | Explainability (LR) | `ScatterChart` + `ErrorBar` | `/explain/global/{id}` |
| C12 | SHAP beeswarm / dependence | Explainability | `<img>` | `/explain/figures/...` |
| C13 | Recall by subgroup | Fairness | `BarChart` + `ReferenceLine` | `/analytics/fairness/{id}` |
| C14 | Class balance | Data | `BarChart` | `/analytics/eda` |
| C15 | Readmission rate by group (age, inpatient, A1C, discharge, diagnosis) | Data | `BarChart` with base-rate line | `/analytics/eda` |
| C16 | Missingness | Data | `BarChart` horizontal | `/analytics/eda` |
| C17 | Patient risk history | Patient detail | `LineChart` + `ReferenceArea` tier bands | `/patients/{ref}` |

Chart rules: axes labelled with units, probabilities shown as %, consistent model colours across all charts (LR, RF, GB each get one fixed colour), a legend whenever there is more than one series, and a "View as table" option on each.

---

## 11. Data layer: API client, types, queries

### 11.1 Generate types from the backend

```bash
# backend running on :8000
npx openapi-typescript http://localhost:8000/openapi.json -o src/api/schema.d.ts
```
Add `"gen:api": "openapi-typescript http://localhost:8000/openapi.json -o src/api/schema.d.ts"` to `package.json` scripts, and re-run it whenever the backend schemas change.

```ts
// src/api/types.ts
import type { components } from "./schema";
export type Encounter = components["schemas"]["EncounterIn"];
export type Prediction = components["schemas"]["PredictionOut"];
export type Driver = components["schemas"]["Driver"];
export type ModelVersion = components["schemas"]["ModelVersionOut"];
export type Role = "admin" | "clinician" | "analyst";
export type RiskTier = Prediction["risk_tier"];
```

### 11.2 API client

```ts
// src/api/client.ts
import axios from "axios";
import { tokenStore } from "@/features/auth/tokenStore";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? "/api/v1",
  timeout: 20_000,
});

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error.response?.status === 401) {
      tokenStore.clear();
      window.location.assign("/login");
    }
    return Promise.reject(error);
  },
);
```

### 11.3 Query hooks and cache keys

```ts
// src/hooks/usePredict.ts
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Encounter, Prediction } from "@/api/types";

export function usePredict() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Encounter) => (await api.post<Prediction>("/predict", body)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["predictions"] });
      qc.invalidateQueries({ queryKey: ["analytics", "summary"] });
    },
  });
}
```

| Query key | Endpoint | `staleTime` |
|---|---|---|
| `["me"]` | `/auth/me` | 5 min |
| `["meta","schema"]`, `["meta","lookups"]` | `/meta/*` | ∞ (static per session) |
| `["models"]` | `/models` | 5 min |
| `["models", id, "curves"]`, `["models", id, "thresholds"]` | `/models/{id}/*` | ∞ (immutable per version) |
| `["explain", id]` | `/explain/global/{id}` | ∞ |
| `["analytics","summary", days]` | `/analytics/summary` | 30 s |
| `["analytics","eda"]` | `/analytics/eda` | ∞ |
| `["predictions", filters]` | `/predictions` | 30 s |
| `["batch", jobId]` | `/predict/batch/{id}` | polling 1.5 s until done |

### 11.4 Auth token storage

- For the capstone: keep the JWT in memory, mirrored to `sessionStorage` so a refresh doesn't log the user out, but closing the tab does.
- Document in the report that production would use **httpOnly secure cookies** plus CSRF protection instead of web storage.

### 11.5 Mocking with MSW (build before the backend exists)

```ts
// src/mocks/handlers.ts
import { http, HttpResponse, delay } from "msw";
import prediction from "./fixtures/prediction_high.json";
export const handlers = [
  http.post("/api/v1/predict", async () => { await delay(400); return HttpResponse.json(prediction); }),
  http.get("/api/v1/models", () => HttpResponse.json([/* fixture */])),
];
```
Enable it in dev with `VITE_USE_MOCKS=true`. The same handlers power the Vitest tests.

---

## 12. Forms and validation

The Zod schema **mirrors** the backend Pydantic `EncounterIn` (backend Section 7.2). The backend remains the source of truth; the client schema exists only for instant feedback.

```ts
// src/features/assess/schema.ts
import { z } from "zod";

const med = z.enum(["No", "Steady", "Up", "Down"]);
const icd9 = z.string().regex(/^(\d{3}(\.\d{1,2})?|[VE]\d{2,3}(\.\d{1,2})?|\?)$/, "Enter a valid ICD-9 code, e.g. 428.0, 250.83, V57");

export const encounterSchema = z.object({
  patient_ref: z.string().max(40).optional(),
  age: z.enum(["[0-10)","[10-20)","[20-30)","[30-40)","[40-50)","[50-60)","[60-70)","[70-80)","[80-90)","[90-100)"]),
  gender: z.enum(["Male", "Female"]),
  race: z.enum(["Caucasian","AfricanAmerican","Hispanic","Asian","Other","Missing"]).default("Missing"),
  admission_type_id: z.coerce.number().int().min(1).max(8),
  admission_source_id: z.coerce.number().int().min(1).max(26),
  discharge_disposition_id: z.coerce.number().int().min(1).max(30),
  medical_specialty: z.string().default("Missing"),
  time_in_hospital: z.coerce.number().int().min(1, "Minimum 1 day").max(14, "Dataset covers stays up to 14 days"),
  num_lab_procedures: z.coerce.number().int().min(0).max(150),
  num_procedures: z.coerce.number().int().min(0).max(10),
  num_medications: z.coerce.number().int().min(0).max(100),
  number_outpatient: z.coerce.number().int().min(0).max(60),
  number_emergency: z.coerce.number().int().min(0).max(80),
  number_inpatient: z.coerce.number().int().min(0).max(30),
  diag_1: icd9,
  diag_2: icd9.default("?"),
  diag_3: icd9.default("?"),
  number_diagnoses: z.coerce.number().int().min(1).max(16),
  A1Cresult: z.enum(["None", "Norm", ">7", ">8"]).default("None"),
  max_glu_serum: z.enum(["None", "Norm", ">200", ">300"]).default("None"),
  change: z.enum(["No", "Ch"]).default("No"),
  diabetesMed: z.enum(["Yes", "No"]).default("No"),
  metformin: med.default("No"), insulin: med.default("No"),
  glipizide: med.default("No"), glyburide: med.default("No"),
  // ...remaining medications default "No" (same names as backend, incl. hyphenated aliases)
});
export type EncounterForm = z.infer<typeof encounterSchema>;
```

Step-by-step validation: each step declares its field names; "Next" calls `trigger(stepFields)`.

```ts
// src/features/assess/fieldConfig.ts
export const STEPS = [
  { id: "patient",     title: "Patient",       fields: ["patient_ref", "age", "gender", "race"] },
  { id: "admission",   title: "Admission",     fields: ["admission_type_id", "admission_source_id", "discharge_disposition_id", "medical_specialty", "time_in_hospital"] },
  { id: "utilisation", title: "Utilisation",   fields: ["number_outpatient", "number_emergency", "number_inpatient", "num_lab_procedures", "num_procedures", "num_medications"] },
  { id: "diagnoses",   title: "Diagnoses",     fields: ["diag_1", "diag_2", "diag_3", "number_diagnoses"] },
  { id: "labs_meds",   title: "Labs & meds",   fields: ["A1Cresult", "max_glu_serum", "change", "diabetesMed", "metformin", "insulin", "glipizide", "glyburide"] },
] as const;
```

Dropdown labels (e.g., `discharge_disposition_id: 1 → "Discharged to home"`) come from `GET /meta/lookups`, which the backend builds from `IDS_mapping.csv`. Don't hard-code them in two places. **Hide the expired/hospice discharge IDs** (11, 13, 14, 19, 20, 21) in the dropdown, because those patients are excluded from the model's population.

Server errors: FastAPI 422 → `detail: [{loc: ["body","time_in_hospital"], msg}]` → `setError("time_in_hospital", {message: msg})`.

---

## 13. Design system

### 13.1 Tokens (CSS variables in `globals.css`, used through Tailwind)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f8fafc` | `#0b1220` | Page background |
| `--surface` | `#ffffff` | `#111a2e` | Cards |
| `--text` | `#0f172a` | `#e2e8f0` | Body text |
| `--muted` | `#64748b` | `#94a3b8` | Secondary text |
| `--primary` | `#0f766e` (teal-700) | `#2dd4bf` | Buttons, links, active nav |
| `--risk-low` | `#15803d` | `#4ade80` | Low tier |
| `--risk-med` | `#b45309` | `#fbbf24` | Medium tier |
| `--risk-high` | `#b91c1c` | `#f87171` | High tier |
| `--risk-up` | `#dc2626` | `#f87171` | SHAP increases risk |
| `--risk-down` | `#2563eb` | `#60a5fa` | SHAP decreases risk |
| `--model-lr` / `--model-rf` / `--model-gb` | `#6366f1` / `#0891b2` / `#ea580c` | lighter variants | Fixed per-model colours in every chart |

Check all text/background pairs for **WCAG AA contrast (≥ 4.5:1)**.

### 13.2 Typography and spacing

- Font: Inter (Google Fonts) or the system UI stack. Sizes: 12 / 14 (body) / 16 / 20 / 24 / 30.
- Numbers in tables and KPIs use `font-variant-numeric: tabular-nums`.
- 4-px spacing grid (Tailwind default); cards `rounded-xl`, `p-4 md:p-6`; max content width 1280 px.

### 13.3 Risk presentation rules

- Always show **probability %, tier text, icon and colour together**.
- Show the threshold and model version next to every score.
- Round to whole percent in the UI (31%, not 0.3127) to avoid false precision.
- Wording: "Estimated 30-day readmission risk", never "will be readmitted".

---

## 14. Accessibility, responsiveness, UX states

**Accessibility (WCAG 2.2 AA target)**
- All inputs have visible labels; errors are linked with `aria-describedby`.
- Full keyboard navigation (Radix handles focus traps in dialogs and selects).
- Charts: `role="img"` + `aria-label` summary + "View as table".
- The result region uses `aria-live="polite"`.
- Respects `prefers-reduced-motion` (disable chart animations).

**Responsive**
- ≥ 1024 px: sidebar + two-column Assess layout.
- 640–1023 px: collapsible sidebar; Assess stacks the result under the form.
- < 640 px: bottom-sheet navigation; tables scroll horizontally inside their card, never the page.

**Every data view has four states:** loading (skeleton), empty (explanation + call to action), error (message + retry), success.

**Performance budget:** initial JS < 300 KB gzipped (lazy-load the Models, Explainability, Fairness, Data and Admin routes with `React.lazy`); Lighthouse performance ≥ 85 and accessibility ≥ 95.

---

## 15. Frontend phase plan

| Phase | Week | Scope | Depends on | Done when |
|---|---|---|---|---|
| **F0 Scaffold** | 0 | `npm create vite@latest frontend -- --template react-ts`; Tailwind, shadcn init, ESLint/Prettier, path alias `@/`, Vitest, MSW | — | `npm run dev`, `test`, `lint`, `build` all pass |
| **F1 Design system + shell** | 1 | Tokens, `AppShell`, sidebar, top bar, `DisclaimerBanner`, `RiskBadge`, `ChartCard`, empty/error/loading components, router with all routes as placeholders | F0 | Every route renders inside the shell; dark mode toggle works |
| **F2 Auth** | 1 | Login page, `tokenStore`, `ProtectedRoute`, `RoleGate`, `/auth/me`, 401 handling (mocked) | F1 | Can't reach `/assess` without logging in; analyst can't see Assess |
| **F3 Assess (MVP)** | 2 | Multi-step `EncounterForm`, Zod schema, `MedicationGrid`, `Icd9Combobox`, presets, `RiskResultCard`, `RiskGauge`, `DriversChart`, `RecommendationsList`, all against MSW | F2; backend schema agreed (backend 7.2) | High-risk preset → result appears; validation errors show on the correct step |
| **F4 Real API switch-over** | 3 | `gen:api` types; replace mocks for auth, predict, meta | Backend Phase 7 started | Assess works end-to-end against FastAPI locally |
| **F5 Models page** | 3 | Comparison table, ROC/PR/calibration charts, confusion matrix, threshold explorer, model card drawer | Backend Phase 5/6 JSON | Slider updates the matrix instantly; all 3 models visible |
| **F6 Dashboard** | 3–4 | KPI cards, donut, trend, top drivers, recent high-risk table | `/analytics/summary` | Numbers match the DB after 10 test predictions |
| **F7 Batch + History + Patients** | 4 | Dropzone, preview, polling, results table, CSV download; predictions table with URL filters; patient list/detail with history chart | `/predict/batch`, `/predictions`, `/patients` | 50-row sample scores; 3 bad rows reported correctly |
| **F8 Explainability, Fairness, Data, About, Admin** | 4 | Global SHAP bar + figures + odds ratios; subgroup table + chart; EDA charts with captions; About content; admin tabs | Backend analytics endpoints | All pages populated with real data; captions written from real results |
| **F9 Quality, Docker, deploy** | 4–5 | Playwright e2e, a11y pass (axe), Lighthouse, print stylesheet, Dockerfile + nginx, compose integration, optional cloud deploy | Backend Phase 8 | CI green; `docker compose up` serves the app on :8080 |
| **F10 Report assets** | 5 | Screenshots (Section 19), demo rehearsal | All | Screenshots in `docs/report/figures/` |

**Code freeze:** middle of Week 5. After that, only bug fixes.

---

## 16. Testing strategy

| Level | Tool | What | Examples |
|---|---|---|---|
| Unit | Vitest | Pure helpers | `pct(0.3127) === "31%"`; tier → colour/icon mapping; threshold row lookup |
| Component | Vitest + RTL + MSW | Behaviour from the user's view | Submitting the form with `time_in_hospital = 0` shows "Minimum 1 day"; the high-risk fixture renders "HIGH RISK" and 5 drivers; analyst role does not see the "Assess patient" nav item |
| Integration | RTL + MSW | Page-level flows | Batch: upload fixture CSV → poll → table shows 50 rows sorted by risk |
| E2E | Playwright (against docker-compose) | Real stack | Login → load high-risk example → Predict → result visible → appears in History → Models page shows 3 models |
| Accessibility | `@axe-core/playwright` | Automated checks on each route | Zero serious/critical violations |
| Visual (optional) | Playwright screenshots | Regression on key pages | — |

Coverage target: ≥ 70% on `src/features/**` and `src/lib/**`.

---

## 17. Build, Docker and deployment

### 17.1 Dev proxy (`vite.config.ts`)

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: { proxy: { "/api": "http://localhost:8000" } },
});
```

### 17.2 Production image (`frontend/Dockerfile`)

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

### 17.3 `nginx.conf` (SPA fallback + API proxy)

```nginx
server {
  listen 80;
  root /usr/share/nginx/html;
  index index.html;

  location /api/ {
    proxy_pass http://backend:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 6m;          # batch CSV limit (5 MB) + headroom
  }

  location / {
    try_files $uri $uri/ /index.html;  # client-side routing
  }

  location ~* \.(js|css|svg|png|woff2)$ {
    expires 30d;
    add_header Cache-Control "public, immutable";
  }
}
```

The same-origin `/api` proxy means **no CORS problems** in Docker. For a split deployment (e.g., frontend on Vercel, backend on Render), set `VITE_API_BASE_URL=https://<backend-host>/api/v1` and add the frontend origin to the backend's `CORS_ORIGINS`.

### 17.4 CI job (frontend part of `.github/workflows/ci.yml`)

```yaml
frontend:
  runs-on: ubuntu-latest
  defaults: { run: { working-directory: frontend } }
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with: { node-version: 20, cache: npm, cache-dependency-path: frontend/package-lock.json }
    - run: npm ci
    - run: npm run lint
    - run: npx tsc --noEmit
    - run: npm test -- --run
    - run: npm run build
```

---

## 18. Plan B: Streamlit fallback

If the React app is not usable by **the end of Week 3**, build a Streamlit UI in about a day so the video still has a working demo. It calls **the same FastAPI endpoints**, so the backend work isn't wasted:

| Streamlit page | Equivalent React page | Calls |
|---|---|---|
| Assess (form in `st.form`, result with `st.metric` + Plotly bar for drivers) | `/assess` | `POST /predict` |
| Batch (`st.file_uploader`, `st.dataframe`, `st.download_button`) | `/batch` | `POST /predict/batch` |
| Models (Plotly ROC/PR/calibration, `st.slider` for threshold) | `/models` | `/models/*` |
| Explainability + Fairness | `/explainability`, `/fairness` | `/explain/*`, `/analytics/fairness/*` |

Keep the React code in the repo and describe it in Future Scope as "production front end (in progress)".

---

## 19. Screenshots for the report and demo script for the video

### 19.1 Screenshots (save to `docs/report/figures/`, 1440×900, light mode)

| Figure | Screen | State to capture |
|---|---|---|
| UI-1 | Assess | High-risk example: gauge, tier, drivers, recommendations visible |
| UI-2 | Assess | Low-risk example for contrast |
| UI-3 | Dashboard | After about 50 batch predictions so the charts are populated |
| UI-4 | Models | ROC tab with all 3 models + metrics table |
| UI-5 | Models | Threshold explorer at the chosen threshold |
| UI-6 | Explainability | Global SHAP bar + beeswarm |
| UI-7 | Fairness | Recall by age band |
| UI-8 | Batch | Results table sorted by risk |
| UI-9 | Swagger `/docs` | Backend API list (shows engineering depth) |

### 19.2 Live demo inside the reflection video (≈ 3 minutes of the 10)

1. **(0:00)** Log in as clinician → Dashboard: "this is what a discharge team sees each morning".
2. **(0:20)** Assess → *Load high-risk example* → Predict → read the score, the top 3 drivers and one recommendation.
3. **(1:00)** Change `number_inpatient` from 4 to 0 → Predict again → the risk drops, showing the model responds sensibly.
4. **(1:30)** Models page → ROC overlay of LR/RF/GB → "Gradient Boosting was best by X, but LR was close (as the literature predicts)".
5. **(2:00)** Drag the threshold slider → "at this threshold we catch 70% of readmissions and flag 35% of patients; a hospital picks this based on follow-up capacity".
6. **(2:30)** Fairness page → one sentence on subgroup recall.
7. **(2:50)** Point at the disclaimer → "research prototype; next steps are prospective validation and EHR integration".

Record the screen at 1080p with browser zoom at 110% so text is readable, and pre-load the pages to avoid spinners.

---

## 20. Frontend checklist

- [ ] All routes in Section 7 implemented with loading/empty/error states
- [ ] Assess flow: multi-step form, client validation, server 422 mapping, presets, result card with gauge, tier, drivers and recommendations
- [ ] Batch: template download, preview, upload, polling, results table, CSV download, error report
- [ ] Models: metrics with CI, ROC/PR/calibration, confusion matrix, threshold explorer, model card
- [ ] Explainability, Fairness, Data Explorer and About populated with **real** results
- [ ] Admin: users, model activation, audit log
- [ ] Types generated from OpenAPI; no `any` in the API layer
- [ ] Disclaimer visible on every page and in print output
- [ ] Risk never shown by colour alone; charts have table views; axe shows no serious issues
- [ ] Vitest + Playwright passing in CI
- [ ] Docker image builds; nginx serves the SPA and proxies `/api`
- [ ] Screenshots UI-1 … UI-9 captured; demo rehearsed within time

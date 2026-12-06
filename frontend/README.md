# Thirty — Frontend

**Thirty** · *Readmission risk, explained.* React 19 + TypeScript + Vite single-page app for the 30-day readmission risk API (`../backend`). Light and dark themes (following the system by default), a ⌘K command menu, `g`-key navigation, a `?` shortcut sheet and full mobile support.

## Pages
Login · Overview (KPIs with sparklines and period deltas, assessments per day by tier, needs-follow-up worklist) · Assess patient (stepper form from `/meta/schema` with units, Enter to continue and a review step; result with a written narrative, risk scale, percentile, waterfall of drivers, follow-up checklist, what-if explorer and a one-page printable summary) · Batch scoring · History (URL-synced filters, sortable, detail drawer) · Patients and patient timeline · Models (metrics with 95% CIs, ROC / PR / calibration / CV, threshold explorer, paired AUC tests, experiments, model cards, admin activation) · Explainability · Fairness · Data · Method · Admin · 404.

Role gating mirrors the API: analysts are read-only; clinicians and admins can score; only admins see Admin and can activate models.

## Run (development)
```bash
# backend on :8000 first (see ../backend), then:
npm install
npm run dev            # http://localhost:5173  (proxies /api -> http://localhost:8000)
```
Demo users: `clinician@readmit.demo` / `Demo@12345`, `analyst@readmit.demo` / `Demo@12345`, `admin@readmit.demo` / `Admin@12345`.

## Scripts
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with API proxy |
| `npm run build` | Type-check + production build to `dist/` |
| `npm run preview` | Serve the build locally (also proxies `/api`) |
| `npm run typecheck` | `tsc -b --noEmit` |
| `npm run lint` | oxlint (correctness, React, a11y, import rules; `.oxlintrc.json`) |
| `npm test -- --run` | Vitest + Testing Library unit tests |

## Production
`Dockerfile` builds with Node 20 and serves `dist/` from nginx 1.27. `nginx.conf` provides the SPA fallback, proxies `/api/` and `/metrics` to `http://backend:8000`, gzip, immutable caching for hashed assets, no-cache `index.html`, security headers + CSP, a 6 MB upload limit and `/healthz`.

```bash
docker build -t readmit-frontend .
docker run -p 8080:80 --add-host backend:<backend-ip> readmit-frontend
```
For split hosting set `VITE_API_BASE_URL` at build time (see `.env.example`) and add the site origin to the backend's `CORS_ORIGINS`.

## Design system

The interface is meant to read like a clinical instrument, not a marketing page: flat surfaces, hairlines and whitespace for grouping, one accent colour, and numbers that line up.

**Type.** IBM Plex Sans for the interface; IBM Plex Mono (tabular) for numbers, IDs and codes; Newsreader, a text serif, only for page titles, the result narrative and the login statement. Scale: 12 / 13 / 14 / 16 / 20 / 28 / 36 px (`text-xs` … `text-2xl` in `@theme`), tight tracking on large sizes, sentence case throughout.

**Colour tokens** (`src/index.css`, light / dark; dark is never pure black):

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F7F6F2` warm paper | `#0E1116` deep ink | page |
| `surface` | `#FFFFFF` | `#151920` | cards, inputs |
| `line` | `#E4E2DC` | `#262B34` | 1px hairlines |
| `fg` / `muted` | `#16181D` / `#676B73` | `#E8E6E1` / `#8F939A` | text |
| `accent` | `#0F766E` | `#4FAE9F` | the single accent: active nav, links, focus, risk-lowering factors |
| `low` | `#4B8577` sage-teal | `#6AA898` | low tier |
| `med` | `#B7791F` ochre | `#D2A04A` | medium tier |
| `high` | `#B4432F` brick | `#D77A64` | high tier, risk-raising factors |
| `m-logreg` / `m-random_forest` / `m-grad_boost` | slate-blue / teal / terracotta | lifted equivalents | per-model series |

Each risk colour has an `-ink` variant (AA text on tinted fills) and a `-soft` variant (pill background). Tiers are never shown by colour alone: pills carry a hollow, half or solid glyph plus text.

**Surfaces and motion.** Radius 4–8px. Cards only where the content is one unit (a chart, a form, a result); lists and tables sit on hairlines. Shadows only on overlays (drawers, menus, the command menu). Transitions are 120–180ms and only respond to user action; there is no ambient animation. Icons are lucide at 16px with a 1.5 stroke, used sparingly.

**Charts.** No gradient fills; 1.5px lines; muted gridlines; axis titles with units; labelled reference lines for the threshold, base rate and chance; consistent formats (percent to one decimal, AUC to three). Model series always use the three model hues.

**Logo.** The mark is a dial of 30 short radial ticks, one for each day after discharge, with day 1 drawn longer like 12 o’clock on a clock face. The first nine days are emphasised in the accent colour, and a solid dot sits where that arc ends: a patient coming back inside the window. Ticks are uniform in length so the mark reads as a dial rather than a loading spinner. It is `currentColor`-aware (`mono` renders it in one colour). Below 20px it simplifies to a ring with a gap and the dot (`public/favicon.svg`, which also adapts to dark browser chrome). Components live in `src/components/brand/` (`LogoMark`, `Logo` wordmark, `EmptyDial` for empty states), with the geometry shared in `geometry.ts`. Also generated: `apple-touch-icon.png` (180px), `site.webmanifest`, and light/dark `theme-color` meta. Every route sets `document.title` (“Assess patient · Thirty”).

## Structure
```
src/
  lib/          api client, auth, React Query hooks, types, formatters, theme, risk maths (scale, waterfall, narrative), plain-language driver labels
  components/   brand (logo), ui primitives (Button, Panel, Field, Modal, Tabs, Segmented, Table, InfoTip…), layout (AppShell, command menu, shortcut sheet), risk (badge, scale, waterfall, checklist), charts
  features/     assess (schema, ICD-9 combobox, result, what-if), prediction drawer, experiments panel
  pages/        one lazy-loaded file per route
  test/         Vitest specs
docs/screenshots/  verified screenshots: 1440px light + dark, 390px light, print summary (PNG + PDF), logo sizes
```

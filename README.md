<div align="center">

<img src="frontend/public/shield-logo.svg" alt="YDU-Shield Logo" width="76" />

# YDU-Shield

### *Your Data, Yours — with our Shield.*

A browser-first personal finance app where **raw financial numbers never leave your device** — the server only ever sees a minimized, banded 5-field *"shadow"* of your profile.

[![Live App](https://img.shields.io/badge/live%20demo-Vercel-06b6d4.svg)](https://ydu-shield.vercel.app/)
[![Backend Tests](https://img.shields.io/badge/backend%20pytest-115%20passed-10b981.svg)](#verification)
[![Frontend Unit](https://img.shields.io/badge/frontend%20vitest-70%20passed-10b981.svg)](#verification)
[![Playwright E2E](https://img.shields.io/badge/playwright%20E2E-49%20passed-10b981.svg)](#verification)
[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](LICENSE)

[Live Demo](https://ydu-shield.vercel.app/) · [Quick Local Demo (3 min)](#-quick-demo-about-3-minutes) · [Architecture](#%EF%B8%8F-architecture) · [Screenshots](#-screenshots) · [Verification](#-verification) · [Scope & threat model](#-scope--threat-model)

</div>

---

> **Live Deployment:** [https://ydu-shield.vercel.app/](https://ydu-shield.vercel.app/) (Frontend on Vercel, Backend on Render) — built for the **SNH-WD-03 "DataShadow Web"** challenge with a seeded 50,000-row synthetic cohort. A 20-day keep-warm cron (`cron-job.org` 10-min ping + `.github/workflows/keep-warm.yml`, expiring `2026-12-26`) keeps the Render backend responsive; reload once after first visit for Service Worker activation. See [Scope & threat model](#-scope--threat-model).

## Why YDU-Shield?

Most personal-finance apps ship raw salary, bank balances, EMIs, and identity numbers to a backend just to run basic arithmetic. **YDU-Shield flips that default:**

| Data Category | Where It Runs & Lives | What Leaves Your Browser |
| --- | --- | --- |
| **PAN, Account No., Aadhaar, UPI** | Encrypted local vault (`AES-GCM-256` + AAD) | **Never transmitted** (blocked by Classifier, Gate & `403` SW) |
| **Exact Income, Expenses, EMI, Savings, Tax** | Local Web Worker, no network calls (`computeWorker.ts`) | **Never transmitted** (5 local operations run in a Web Worker, with a main-thread fallback) |
| **Cohort Benchmarks, Eligibility & Rates** | Policy Decision Point → 5-Field Minimizer | **Only 5 coarse buckets (`~243 B` JSON)** via same-origin `/api/v1/*` |
| **Bypassed Raw `POST` Attempts** | Egress Gate + Service Worker + FastAPI (`extra="forbid"`) | **Rejected (`HTTP 403` in SW / redacted `HTTP 422` in API)** |

### How it works in 60 seconds

1. **Fail-Closed Classification:** Every field is labeled `PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, or `PUBLIC`. Unknown fields default to `PROHIBITED`.
2. **Policy Routing:** A deterministic Policy Decision Point (PDP) picks `LOCAL_ONLY`, `TRANSFORM_AND_SEND`, `REMOTE_SAFE`, `QUEUED`, or `BLOCKED`.
3. **Isolated Local Math:** Budget, savings rate, DTI, FY2024-25 tax estimate, and credit utilization run in a Trusted-Types-guarded Web Worker whose code makes no network requests (with a main-thread fallback).
4. **Minimized Wire Firewall:** Cohort lookups emit only five categorical bands (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`), enforced by the client gate, a default-deny production Service Worker firewall (`403`), and FastAPI Pydantic schemas (`extra="forbid"`).
5. **Verifiable Trail:** Every decision is logged value-free in a SHA-256 hash chain with HMAC-SHA-256 signatures and exportable Merkle proofs, alongside measured session egress counters.

Built with explicit consent controls, a repeated-query lock (heuristic), optional $\varepsilon$-LDP budgets, encrypted local storage, offline queuing, and production-build browser security controls (CSP, Trusted Types, security headers). Data coarsening is minimization, not anonymity.

---

## 📸 Screenshots

![YDU-Shield Home](docs/screenshots/home.png)

| Raw-vs-Wire Inspector (`243 B` JSON proof) | Adversarial Simulator (G7 & Service Worker `403`) |
| --- | --- |
| ![Inspector](docs/screenshots/inspector.png) | ![Adversarial Simulator](docs/screenshots/adversarial-simulator.png) |
| *Side-by-side local raw inputs vs. the exact 5-field payload sent.* | *Live raw-field injection blocked at HTTP `403` by `sw.js`.* |

| Workspace Dashboard (Measured Egress) | Policy-Routed Insights |
| --- | --- |
| ![Workspace Dashboard](docs/screenshots/dashboard.png) | ![Insights](docs/screenshots/insights.png) |
| *Tracks measured session outbound bytes and blocked raw attempts.* | *Routes between local Web Worker math and minimized cohort calls.* |

| Data Vault (`AES-GCM-256`) | Tamper-Evident Audit Log |
| --- | --- |
| ![Data Vault](docs/screenshots/data-vault.png) | ![Audit Log](docs/screenshots/audit-log.png) |
| *Non-extractable IndexedDB key with live 5-field vector preview.* | *Verified SHA-256 hash chain, HMAC signatures, and Merkle roots.* |

| LDP Research Panel (Clipped & Gated) | Privacy Controls & Settings |
| --- | --- |
| ![LDP Demonstration](docs/screenshots/ldp-demo.png) | ![Settings](docs/screenshots/settings.png) |
| *Synthetic randomized-response debiasing with `n < 200` noise gating.* | *Strict Local-Only switch, $\varepsilon$-LDP toggle, and 2-step vault wipe.* |

<details>
<summary>📱 Mobile responsive view (390×844)</summary>

![Mobile Dashboard](docs/screenshots/mobile-dashboard.png)

</details>

---

## ⚡ Quick demo (about 3 minutes)

> **Important:** `npm run dev` does not register the production Service Worker or preview CSP headers. Use the production build and preview commands below (matching `frontend/playwright.config.ts`) to see the `403` Service Worker firewall in action.

1. **Start the backend and production preview** in two terminals from the repository root:

   **Terminal 1 — Backend (`http://127.0.0.1:8000`):**
   ```powershell
   backend\.venv\Scripts\python.exe -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8000
   ```

   **Terminal 2 — Frontend production build + preview (`http://127.0.0.1:4173`):**
   ```powershell
   Set-Location frontend
   npm run build
   npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
   ```

2. **Open `http://127.0.0.1:4173`**, then **reload once** so the production service worker takes control (`SW Active` in Settings).
3. In **Data Vault**, click **Load Sample** (or enter: monthly income `85000`, expenses `52000`, account balance `18000`, EMI `12000`, credit limit `60000`, credit outstanding `12000`, deductions `50000`, city tier `metro`, loan purpose `personal`).
4. Open **Insights** and run **Tax Estimate** or **Credit Utilization** — computes locally in the Web Worker with zero network calls.
5. Run **Market Benchmark**, then open **Inspector** to inspect the exact `243 B` serialized JSON payload and raw-to-derived mapping (and check **Dashboard** for measured session outbound bytes).
6. Open **Adversarial Simulator**, click **Attack the firewall** (seven attacks with a made-up secret), then **Fire Live Network Attack** to watch the service-worker firewall block a bypassed `exact_income` `POST` with **HTTP `403`**.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph Client["1. Browser Origin (Raw Data Stays Here)"]
    direction TB
    UI["React UI & Data Vault\nPages.tsx, App.tsx"]
    Vault["Encrypted Vault\nAES-GCM-256 + optional PBKDF2"]
    PDP["Classifier & Fail-Closed PDP\nclassifier.ts, policy.ts"]
    Worker["Web Worker Math\ncomputeWorker.ts (5 local ops)"]
    Queue["Offline Queue\nJittered backoff + SW auto-drain"]
    Min["5-Field Minimizer & ε-LDP\nKeyed memo + Cover Traffic"]
    Ledger["Audit Ledger & Budgets\nSHA-256, HMAC, Merkle, ε & Query Lock"]

    UI --> Vault
    UI --> PDP
    PDP -->|"LOCAL_ONLY"| Worker
    PDP -->|"QUEUED"| Queue
    Queue -->|"Reconnect / controllerchange"| PDP
    PDP -->|"TRANSFORM_AND_SEND"| Min
    PDP --> Ledger
  end

  subgraph Boundary["2. Wire Firewall"]
    direction TB
    Gate["Egress Gate (egress.ts)\nAllowlist + SW-ready guard"]
    SW["Service Worker (sw.js)\nDefault-deny + JSON re-serialize"]
    Gate -->|"Validated JSON (~243 B)"| SW
  end

  subgraph Server["3. FastAPI Backend (No PII)"]
    direction TB
    API["Middleware & Routes\nQuery 400 + Pydantic + 45/min"]
    Cohort["Synthetic Cohort Engine\n50k rows, k >= 50 (0 raw stored)"]
    LDP["LDP Marginal Estimator\nClipped + reliable gating"]
    API --> Cohort
    API --> LDP
  end

  Min --> Gate
  Gate --> Ledger
  SW -->|"Same-origin /api/v1/*"| API
  Cohort -.->|"Cohort bands (local reconstruct)"| UI
```

Deep-dive docs: [architecture.md](docs/architecture.md) · [api-contract.md](docs/api-contract.md) · [data-flow.md](docs/data-flow.md) · [threat-model.md](docs/threat-model.md) · [privacy-audit.md](docs/privacy-audit.md) · [ledger-verification.md](docs/ledger-verification.md) · [v2-roadmap.md](docs/v2-roadmap.md)

---

## 🧩 What is implemented

<details open>
<summary><strong>1. Local Compute, Vault & Classification</strong></summary>

- Deterministically classifies `PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, and `PUBLIC` fields; unknown keys fail closed.
- Runs 5 sensitive operations (`monthly_budget`, `savings_rate`, `dti_calculation`, `tax_estimate`, `utilization_check`) inside a local Web Worker that makes no network calls.
- Encrypts the local profile in IndexedDB using `AES-GCM-256` with authenticated additional data and either a non-extractable IndexedDB `CryptoKey` (`v2`, migrating `v1` on read) or an optional memory-only `PBKDF2-SHA-256` passphrase lock (`v3`, `210,000` iterations, deleting the stored IndexedDB vault key).

</details>

<details open>
<summary><strong>2. Minimized Egress, Cohort Generalization & Offline Queue</strong></summary>

- Sends only a validated five-field `CohortVector` (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`) to the synthetic-cohort API; raw values and identifiers are forbidden by both client and Pydantic schemas.
- Represents missing credit utilization as `unknown` (never inferred from savings) and generalizes across credit tiers in the backend cohort engine rather than silently falling back to the full population.
- Reconstructs personalized rates locally from cohort curve parameters and renders the exact serialized request body, byte count, and raw-to-derived transformation in the **Inspector**, plus measured session `outboundBytes` and `blockedRawAttempts` on the **Dashboard**.
- Queues minimized cohort requests while offline or on transient failures, re-checking consent and policy before replay with capped, `±20%` jittered backoff and automatic queue drain on Service Worker `controllerchange`.

</details>

<details open>
<summary><strong>3. Privacy Accounting, LDP Demo & Browser Hardening</strong></summary>

- **Repeated-query lock (heuristic):** Records truthful cohort vectors in IndexedDB before they are sent, displays plain distinct-vector lock status, and refuses a disjoint truthful shift. Randomized releases are limited by $\varepsilon$ instead. Clearing browser storage resets it.
- **Try to break me & G7 Simulator:** Fires preset/custom schema probes (`ALLOWED` for safe `city_tier`, `PASS` for blocked raw/prohibited fields) plus seven real HTTP attacks carrying a made-up secret (`BreakShield`) to verify Service Worker `403` blocking and re-serialization.
- **What can the server guess?:** An exact best-guesser model of the randomized response (uniform prior), with a live 20,000-run check of the sampler against theory.
- **Privacy receipt:** The Inspector states where each operation ran, why, what left the device and how the result was built.
- **Memoized $\varepsilon$-LDP, Cover Traffic & Research Panel:** Supports local $k$-ary randomized response memoized per `(field, value)` under a keyed HMAC in IndexedDB (`storage/ldpMemo.ts` — repeat clicks cost `0 ε` and stop majority-vote averaging across tabs), opt-in decoy Cover Traffic (`core/cover.ts`, `0 ε` and no query-lock charge), and server-side marginal debiasing (`n < 200` / boundary gating, clipped/renormalized to `[0, n]`).
- **Tamper-Evident Ledger:** Records value-free entries in a SHA-256 hash chain with non-extractable HMAC-SHA-256 signatures and exportable `v2` Merkle inclusion proofs (with offline verification steps in [ledger-verification.md](docs/ledger-verification.md)).
- **Browser & Backend Controls:** Default-deny Service Worker routing (`4` `POST` routes, `3` `GET` API routes, JSON re-serialization), uncontrolled-page blocking, CSP (`style-src 'self'`, `require-trusted-types-for 'script'`), static-host `_headers`, FastAPI `HTTP 400` query-string rejection without echo, `GET /api/v1/privacy/policy`, security response headers, and `TRUSTED_PROXY_HOPS` rate limiting (`45 req/min`).

</details>

---

## 🛠️ Development

For hot-reload development, use two terminals from the repository root (note: use **Quick demo** above to test the production service worker and CSP headers):

```powershell
# Terminal 1 — Backend
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
backend\.venv\Scripts\python.exe -m uvicorn app:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

```powershell
# Terminal 2 — Frontend
Set-Location frontend
npm ci
npm run dev
```

The Vite dev server proxies `/api` to `127.0.0.1:8000`. No `.env` file is required for local runs because all settings have safe local defaults and `VITE_API_URL` should remain unset for same-origin routing.

---

## ✅ Verification

```powershell
Set-Location backend
& .\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider

Set-Location ..\frontend
npm run typecheck
npm test
$env:CI = '1'
npm run test:e2e
```

Verified suite counts:
- **Backend (`pytest`):** 115 passed (`115 passed, 1 warning in 17.31s`)
- **Frontend unit (`vitest`):** 70 passed across 16 test files (`917ms`, plus `tsc --noEmit` across `src/` + `e2e/` and `vite build`)
- **Production browser E2E (`playwright`):** 49 passed across 9 spec files (`22.7s`)

`npm run test:e2e` builds the production bundle, starts the API and preview servers, then runs the Chromium privacy checks. Install Playwright Chromium once with `npx playwright install chromium` if missing.

<details open>
<summary><strong>Output proof (verified test suites, live HTTP endpoints & LDP vs. truthful check)</strong></summary>

Run on `2026-12-06` against code baseline `19a232d`; re-run the commands above to reproduce.

```text
# Test suites (verified directly against current codebase)
backend pytest -q -p no:cacheprovider   -> 115 passed, 1 warning in 17.31s
frontend npm run typecheck              -> tsc --noEmit && tsc -p tsconfig.e2e.json --noEmit (0 errors)
frontend npm test                       -> Test Files 16 passed (16), Tests 70 passed (70) in 917ms
frontend npm run test:e2e (CI=1)        -> 49 passed (22.7s) across 9 spec files (Chromium production preview + SW)

# Live Vercel + Render checks
GET  https://ydu-shield.vercel.app/                      -> 200 OK (CSP style-src 'self', require-trusted-types-for 'script', HSTS)
GET  https://ydu-shield.vercel.app/sw.js                 -> 200 OK (Service-Worker-Allowed: /, Cache-Control: no-cache, no-store, must-revalidate)
GET  https://ydu-shield-api.onrender.com/api/v1/health   -> 200 OK {"status":"ready","scope":"synthetic-cohort","version":"2.0.0","synthetic_profiles":50000}
GET  https://ydu-shield-api.onrender.com/docs            -> 404 Not Found (ENV=production)
GET  https://ydu-shield-api.onrender.com/api/v1/health?x=85000
                                                         -> 400 Bad Request {"detail":"Query parameters are not accepted by this API."}
POST https://ydu-shield-api.onrender.com/api/v1/insights/benchmark (5-key vector)
                                                         -> 200 OK (percentile_band="top 50%", benchmark_band="20–30%", cohort_size=80)
POST https://ydu-shield-api.onrender.com/api/v1/insights/benchmark (with exact_income: 85000)
                                                         -> 422 extra_forbidden (redacted, "85000" never echoed)

# Privacy vs. usefulness measurement (sample profile: 10-20L / low / prime / metro / personal)
In-app Market Benchmark (20 fresh-storage Chromium runs each):
  LDP OFF -> 20/20 truthful savings band (100% match, 20–30%), 20/20 standing (100% match, above benchmark)
  LDP ON  -> 11/20 truthful savings band (55% match), 14/20 standing (70% match)
Backend simulation (N = 1,000 trials against SyntheticCohort + ldp.py):
  LDP OFF (truthful 5-bin shadow) -> 100.0% exact vector match, top 50% standing (k=80), 9.05% base rate (0.00 pp MAE)
  LDP ON  (ε=1.00, 0.20/field)    -> 0.1% exact 5D match (22.7%-38.4% per field), 51.6% benchmark standing match, 2.69 pp rate MAE (7.73 pp max)
```

*Note: the in-app figures are 20 automated fresh-storage Chromium runs per setting; the backend simulation uses 1,000 trials. LDP is optional and off by default: the default path is minimization-only. Turning LDP on trades accuracy for stronger per-release protection (`ε=1.00` split across five fields).*

</details>

---

## 🚀 Deployment

- **Live Frontend (Vercel):** [https://ydu-shield.vercel.app/](https://ydu-shield.vercel.app/) *(same-origin `/api/*` rewrite, strict CSP, HSTS, `/sw.js` default-deny firewall)*
- **Live Backend API (Render):** [https://ydu-shield-api.onrender.com/api/v1/health](https://ydu-shield-api.onrender.com/api/v1/health) *(`ENV=production`, `TRUSTED_PROXY_HOPS=1`, `ALLOWED_ORIGINS=https://ydu-shield.vercel.app`, `45 req/min` IP rate limit)*
- **Keep-Warm Health Cron (20 days):** 10-minute `GET /api/v1/health` ping via [cron-job.org](https://cron-job.org) (paired with [keep-warm.yml](.github/workflows/keep-warm.yml), auto-stopping after `2026-12-26` UTC). `/api/v1/health` is exempt from IP rate limiting and rejects query strings (`HTTP 400`).
- **Cold start:** the free-tier backend may take about 30–60 s to wake after idle; if the first benchmark is slow, retry once.

The repository includes a Render Blueprint in `render.yaml`, Vercel headers/rewrites in `vercel.json`, static-host fallback headers in `frontend/public/_headers`, and a verification checklist in [ledger-verification.md](docs/ledger-verification.md). Keep `VITE_API_URL` unset in production so all API requests remain same-origin and traverse the Service Worker firewall.

---

## 🗺️ Project map

- `docs/` — [architecture.md](docs/architecture.md), [api-contract.md](docs/api-contract.md), [data-flow.md](docs/data-flow.md), [threat-model.md](docs/threat-model.md), [privacy-audit.md](docs/privacy-audit.md), [ledger-verification.md](docs/ledger-verification.md), [v2-roadmap.md](docs/v2-roadmap.md), and UI captures in `docs/screenshots/`.
- `frontend/src/core/` — classification, policy, minimization, privacy, finance, egress, LDP, cover traffic (`cover.ts`), ledger, adversarial firewall probes (`attacks.ts`), exact LDP attacker model (`attacker.ts`), and privacy receipts (`receipt.ts`).
- `frontend/src/storage/` — IndexedDB, encryption keys, encrypted profile, epsilon budget, keyed LDP memo (`ldpMemo.ts`), and offline queue.
- `frontend/src/worker/` — private calculations isolated from the UI thread.
- `frontend/src/components/` & `frontend/src/pages/` — navigation shell, icons, live firewall probe (`BreakShield.tsx`), LDP attacker view (`AttackerView.tsx`), and application screens.
- `backend/` — FastAPI entrypoint (`app.py`), schemas (`schemas.py`), synthetic cohort engine (`cohort.py`), middleware (`middleware.py`), API routes (`routes.py`), LDP marginal estimator (`ldp.py`), and tests (`backend/tests/`).
- `frontend/e2e/` — production-browser privacy, firewall, vault, and ledger specs (`9` spec files).
- `.github/workflows/ci.yml` — GitHub Actions CI running backend tests, frontend unit tests, and Playwright E2E.
- `.github/workflows/keep-warm.yml` — 20-day scheduled keep-warm cron pinging `/api/v1/health` (stops after `2026-12-26` UTC).
- `LICENSE` — MIT License.

---

## 🎯 Scope & threat model

**What YDU-Shield protects:** raw financial and identity values never leave the browser. Only a validated five-band vector is sent, and every send or block is logged in a tamper-evident ledger. This is **minimization, not anonymity**.

**What it assumes (trust boundary)**
- **Browser integrity:** protections hold while the app's own code runs unmodified. XSS, malicious extensions or device malware are out of scope, and the Service Worker is defense-in-depth against the app's own mistakes, not against hostile code. The server cannot attest client-side behaviour, including LDP randomization.
- **Service Worker coverage:** the firewall applies to pages it controls (hence the one-time reload). Cross-origin traffic, WebSockets and static-file GETs are outside it; FastAPI independently rejects query strings and extra fields.

**What is bounded, not eliminated**
- **Linkability:** the five-band vector (about 720 combinations) is stable per user. With LDP off, repeated sends are linkable, and network metadata (IP, timing) is not hidden. Cover traffic blurs volume only. OHTTP and PIR relays are planned V2 work.
- **Privacy controls are local:** the repeated-query lock and the ε budget (1.0 per new vector, 4.0 max, memoized) guard this browser and reset if storage is cleared. Neither is a formal anonymity proof.
- **At-rest vault:** by default the AES-GCM key is non-extractable but lives in the same origin; the optional PBKDF2 passphrase lock removes it from storage.

**What is demo-scale**
- Synthetic 50,000-row cohort and illustrative tax slabs, not lender data or tax advice.
- Process-local rate limiting and request dedup; production scaling would move these to shared storage (Redis).
- Free-tier backend with a 20-day keep-warm (ends 2026-12-26).

Details: [threat-model.md](docs/threat-model.md) · [privacy-audit.md](docs/privacy-audit.md)

---

## 📦 Tech stack

- **Frontend:** React 18, TypeScript, Vite 6, Web Workers (Trusted Types), IndexedDB, Web Crypto API (`AES-GCM-256`, `PBKDF2-SHA-256`, `HMAC-SHA-256`, `SHA-256`), Service Worker API
- **Backend:** Python 3.12, FastAPI, Uvicorn, Pydantic v2 (`extra="forbid"`)
- **Security & Deployment Headers:** Strict CSP (`style-src 'self'`, `require-trusted-types-for 'script'`), HSTS, `X-Frame-Options: DENY`, `vercel.json`, `frontend/public/_headers`, `render.yaml`
- **Testing & CI:** Pytest, Vitest, fast-check, fake-indexeddb, Playwright (Chromium), GitHub Actions (`.github/workflows/ci.yml`)

---

## 🤖 AI-assisted development disclosure

AI tools were used throughout development: GitHub Copilot and Gemini for code generation and implementation, Claude for QA review and planning, Perplexity for research. I reviewed and understand all code, security controls and tests, and I can explain every component.

---

## Ignore policy

The project `.gitignore` excludes ZIP/archive inputs, archive and review staging folders (`/archive/`, `/SNH26-Review-Report/`, `/temp/`, `audit_screenshots/`), root scratch/changelog files (`/CHANGELOG.md`, `status.txt`, `*.tmp`), environment files, dependency/build output, Python caches, logs, local-history directories, and Playwright reports/results. Structured documentation and screenshots live in `docs/`.

---

<div align="center">

**Thank you for evaluating YDU-Shield!**

*Built for **SNH'26 (`SNH-WD-03: DataShadow Web`)** — computing with sensitive numbers locally, sending only five coarse bands.*

</div>

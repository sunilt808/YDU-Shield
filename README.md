<div align="center">

<img src="frontend/public/shield-logo.svg" alt="YDU-Shield Logo" width="76" />

# YDU-Shield

### *Your Data, Yours — with our Shield.*

A browser-first personal finance app where **raw financial numbers never leave your device** — the server only ever sees a minimized, banded 5-field *"shadow"* of your profile.

[![License: MIT](https://img.shields.io/badge/License-MIT-06b6d4.svg)](LICENSE)
[![Backend Tests](https://img.shields.io/badge/backend%20pytest-115%20passed-10b981.svg)](#verification)
[![Frontend Unit](https://img.shields.io/badge/frontend%20vitest-70%20passed-10b981.svg)](#verification)
[![Playwright E2E](https://img.shields.io/badge/playwright%20E2E-49%20passed-10b981.svg)](#verification)
[![Status](https://img.shields.io/badge/status-working%20prototype-f59e0b.svg)](#limitations)

[Quick Demo (3 min)](#-quick-demo-about-3-minutes) · [Architecture](#%EF%B8%8F-architecture) · [Screenshots](#-screenshots) · [Verification](#-verification) · [Limitations](#%EF%B8%8F-limitations)

</div>

---

> **Status:** Working prototype built for the **SNH-WD-03 "DataShadow Web"** challenge with a seeded 50,000-row synthetic cohort. Not production-ready. See [Limitations](#%EF%B8%8F-limitations).

## Why YDU-Shield?

Most personal-finance apps ship raw salary, bank balances, EMIs, and identity numbers to a backend just to run basic arithmetic. **YDU-Shield flips that default:**

| Data Category | Where It Runs & Lives | What Leaves Your Browser |
| --- | --- | --- |
| **PAN, Account No., Aadhaar, UPI** | Encrypted local vault (`AES-GCM-256` + AAD) | **Never transmitted** (blocked by Classifier, Gate & `403` SW) |
| **Exact Income, Expenses, EMI, Savings, Tax** | Local Web Worker, no network calls (`computeWorker.ts`) | **Never transmitted** (5 local operations run 100% off-thread) |
| **Cohort Benchmarks, Eligibility & Rates** | Policy Decision Point → 5-Field Minimizer | **Only 5 coarse buckets (`~243 B` JSON)** via same-origin `/api/v1/*` |
| **Bypassed Raw `POST` Attempts** | Egress Gate + Service Worker + FastAPI (`extra="forbid"`) | **Rejected (`HTTP 403` in SW / redacted `HTTP 422` in API)** |

### How it works in 60 seconds

1. **Fail-Closed Classification:** Every field is labeled `PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, or `PUBLIC`. Unknown fields default to `PROHIBITED`.
2. **Policy Routing:** A deterministic Policy Decision Point (PDP) picks `LOCAL_ONLY`, `TRANSFORM_AND_SEND`, `REMOTE_SAFE`, `QUEUED`, or `BLOCKED`.
3. **Isolated Local Math:** Budget, savings rate, DTI, FY2024-25 tax estimate, and credit utilization run in a Trusted-Types-guarded Web Worker whose code makes no network requests (with a main-thread fallback).
4. **Minimized Wire Firewall:** Cohort lookups emit only five categorical bands (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`), enforced by the client gate, a default-deny production Service Worker firewall (`403`), and FastAPI Pydantic schemas (`extra="forbid"`).
5. **Verifiable Trail:** Every decision is logged value-free in a SHA-256 hash chain with HMAC-SHA-256 signatures and exportable Merkle proofs, alongside measured session egress counters.

Built with explicit consent controls, QIF & $\varepsilon$-LDP privacy budgets, encrypted local storage, offline queuing, and production-build browser security controls (CSP, Trusted Types, security headers).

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
flowchart TB
  subgraph Browser["Browser Origin (Raw Data Stays Here)"]
    UI["React UI & Data Vault (Pages.tsx, App.tsx)"]
    Vault["Encrypted Vault (AES-GCM-256 + AAD, IndexedDB)"]
    PDP["Classifier & Fail-Closed PDP (classifier.ts, policy.ts)"]
    Worker["Isolated Web Worker (computeWorker.ts via Trusted Types)"]
    Min["5-Field Minimizer & Optional ε-LDP (minimizer.ts, ldp.ts)"]
    Budgets["Query lock & ε-LDP budget (leakageMeter.ts, epsilonBudget.ts)"]
    Queue["Offline Queue (IndexedDB, policy re-checked on replay)"]
    Gate["Egress Gate & Counters (egress.ts: outboundBytes, blockedRawAttempts)"]
    Ledger["Audit Ledger (SHA-256 chain + HMAC + Merkle proofs)"]
    SW["Service Worker default-deny firewall (sw.js)"]

    UI --> Vault
    UI --> PDP
    PDP -->|"LOCAL_ONLY"| Worker
    PDP -->|"TRANSFORM_AND_SEND"| Min
    PDP -->|"QUEUED (offline)"| Queue
    Queue -->|"Reconnect"| PDP
    Min --> Budgets
    Min --> Gate
    Gate -->|"Validated JSON (~243 B)"| SW
    PDP --> Ledger
    Gate --> Ledger
  end

  subgraph Server["FastAPI Backend (No Raw Profile or PII)"]
    API["Pydantic extra='forbid' + Rate Limit + Request ID Dedup (schemas.py, middleware.py, routes.py)"]
    Cohort["Synthetic Cohort Engine (50,000 rows, k-anonymity fallback — cohort.py)"]
    LDP["LDP Marginal Estimator (clipped [0, n], reliable gating — ldp.py)"]

    API --> Cohort
    API --> LDP
  end

  SW -->|"Same-origin /api/v1/* POST"| API
  Cohort -->|"Cohort curve / bands (reconstructed locally)"| UI
```

Deep-dive docs: [architecture.md](docs/architecture.md) · [api-contract.md](docs/api-contract.md) · [data-flow.md](docs/data-flow.md) · [threat-model.md](docs/threat-model.md) · [privacy-audit.md](docs/privacy-audit.md) · [ledger-verification.md](docs/ledger-verification.md) · [v2-roadmap.md](docs/v2-roadmap.md)

---

## 🧩 What is implemented

<details open>
<summary><strong>1. Local Compute, Vault & Classification</strong></summary>

- Deterministically classifies `PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, and `PUBLIC` fields; unknown keys fail closed.
- Runs 5 sensitive operations (`monthly_budget`, `savings_rate`, `dti_calculation`, `tax_estimate`, `utilization_check`) inside a local Web Worker that makes no network calls.
- Encrypts the local profile in IndexedDB using `AES-GCM-256` with authenticated additional data and either a non-extractable IndexedDB `CryptoKey` (`v2`, migrating `v1` on read) or an optional memory-only `PBKDF2-SHA-256` passphrase lock (`v3`, deleting the stored IndexedDB vault key).

</details>

<details open>
<summary><strong>2. Minimized Egress, Cohort Generalization & Offline Queue</strong></summary>

- Sends only a validated five-field `CohortVector` (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`) to the synthetic-cohort API; raw values and identifiers are forbidden by both client and Pydantic schemas.
- Represents missing credit utilization as `unknown` (never inferred from savings) and generalizes across credit tiers in the backend cohort engine rather than silently falling back to the full population.
- Reconstructs personalized rates locally from cohort curve parameters and renders the exact serialized request body, byte count, and raw-to-derived transformation in the **Inspector**, plus measured session `outboundBytes` and `blockedRawAttempts` on the **Dashboard**.
- Queues minimized cohort requests while offline or on transient failures, re-checking consent and policy before replay with capped backoff.

</details>

<details open>
<summary><strong>3. Privacy Accounting, LDP Demo & Browser Hardening</strong></summary>

- **Repeated-query lock (QIF heuristic):** Records truthful cohort vectors in IndexedDB before they are sent and refuses a different one. Randomized releases are limited by ε instead. Clearing browser storage resets it.
- **Try to break me:** The Adversarial Simulator fires seven real requests carrying a made-up secret and shows what the service worker blocked or forwarded.
- **What can the server guess?:** An exact best-guesser model of the randomized response (uniform prior), with a live check of the sampler against theory.
- **Privacy receipt:** The Inspector states where each operation ran, why, what left the device and how the result was built.
- **Optional $\varepsilon$-LDP & Research Panel:** Supports local $k$-ary randomized response and server-side marginal debiasing (clipped/renormalized to `[0, n]`, flagging `reliable: false` with `null` confidence intervals when `n < 200` or any observed count is `0` or `n`). The panel uses locally generated synthetic reports only.
- **Tamper-Evident Ledger:** Records value-free entries in a SHA-256 hash chain with non-extractable HMAC-SHA-256 signatures and exportable Merkle inclusion proofs.
- **Browser Controls:** Enforces default-deny same-origin API routing and body re-serialization in the production service worker alongside CSP, Trusted Types, and strict response/frame headers.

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
- **Backend (`pytest`):** 115 passed
- **Frontend unit (`vitest`):** 70 passed across 16 test files (plus `tsc --noEmit` across `src/` + `e2e/` and `vite build`)
- **Production browser E2E (`playwright`):** 49 passed across 9 spec files

`npm run test:e2e` builds the production bundle, starts the API and preview servers, then runs the Chromium privacy checks. Install Playwright Chromium once with `npx playwright install chromium` if missing.

---

## 🚀 Deployment

**Not deployed at submission time.** Run locally using the steps above.

The repository includes a Render Blueprint in `render.yaml` and Vercel configuration in `vercel.json`. The Vercel rewrite targets `https://ydu-shield-api.onrender.com` as a placeholder; update that destination if you deploy the backend, keep `VITE_API_URL` unset in production so requests remain same-origin and pass through the service-worker firewall, and set `ALLOWED_ORIGINS` to the deployed frontend origin.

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
- `LICENSE` — MIT License.

---

## ⚠️ Limitations

- **Trusted browser boundary:** YDU-Shield cannot protect local profile data if the browser runtime itself is compromised by XSS, malicious extensions, or device malware.
- **Service-worker scope:** On pages it controls, the worker allows only four same-origin `POST` routes and three `GET` API routes, with no query strings, and forwards a re-serialized copy of the validated body. The production app refuses to send cohort or LDP requests while uncontrolled (first load, hard reload). Code that bypasses the app on an uncontrolled page, cross-origin requests, WebSockets, and static-file `GET` URLs are not covered.
- **At-rest vault key modes:** By default (without a passphrase set), the AES-GCM-256 vault key is non-extractable in IndexedDB, protecting data at rest rather than against same-origin scripts. Enabling the optional `PBKDF2-SHA-256` passphrase lock (`210,000` iterations) removes the stored IndexedDB vault key and retains the derived key only in memory while unlocked.
- **Local HMAC ledger consistency:** The audit ledger's HMAC key resides in the same browser storage, so the hash chain proves internal consistency rather than external immutability.
- **Illustrative tax calculation:** Tax figures use FY2024-25 new-regime slabs and are illustrative only, not current or personalized tax advice.
- **Heuristic QIF accounting:** In practice this is a repeated-query lock: after one truthful cohort vector, a different one is refused (except where `unknown` credit tier overlaps). It does not apply to randomized releases, which are limited by ε. It is not a formal proof of anonymity or a differential-privacy guarantee. Clearing browser storage resets it.
- **Synthetic LDP research panel:** The LDP aggregation panel generates synthetic local randomized reports in a single browser; it does not aggregate real users, and the server cannot verify client-side randomization or $\varepsilon$ accounting. At small sample sizes (`n < 200`) or with zero/all observed counts, estimates are noisy, clipped/renormalized to `[0, n]`, and confidence intervals are omitted (`null`).
- **Process-local backend state:** `request_id` deduplication (1-hour TTL) and IP rate limiting (`45 req/min`, capped at `10,000` clients) are process-local in memory; multi-instance production deployments require shared storage.
- **Deferred cryptographic work:** SimplePIR/WASM private bucket retrieval and full RFC 9458 OHTTP relays remain deferred V2 work and are not active protections.

---

## 📦 Third-party libraries

- **React** — UI component rendering (`frontend/package.json`)
- **TypeScript** — static type checking (`frontend/package.json`)
- **Vite** — frontend development server and production bundler (`frontend/package.json`)
- **Vitest** — unit test runner (`frontend/package.json`)
- **FastAPI** — backend HTTP API framework (`backend/requirements.txt`)
- **Uvicorn** — ASGI server for FastAPI (`backend/requirements.txt`)
- **Pydantic** — strict request schema validation (`extra="forbid"`) (`backend/requirements.txt`)
- **fast-check** — property-based testing for egress validation (`frontend/package.json`)
- **fake-indexeddb** — in-memory IndexedDB shim for unit tests (`frontend/package.json`)
- **Playwright** — headless Chromium E2E privacy and service-worker verification (`frontend/package.json`)

---

## 🤖 AI-assisted development disclosure

AI tools were used during development and review, and all code, security controls, documentation, and test suites were reviewed and verified by the author:

- **GitHub Copilot** — code generation and implementation assistance.
- **Gemini** — implementation, UI/UX refinements, bug fixes, automated verification, and documentation updates.
- **Claude** — QA review, planning, and documentation advice.
- **Perplexity** — research and clarifications.

---

## Ignore policy

The project `.gitignore` excludes ZIP/archive inputs, archive and review staging folders (`/archive/`, `/SNH26-Review-Report/`, `/temp/`, `audit_screenshots/`), root scratch/changelog files (`/CHANGELOG.md`, `status.txt`, `*.tmp`), environment files, dependency/build output, Python caches, logs, local-history directories, and Playwright reports/results. Structured documentation and screenshots live in `docs/`.

# YDU-Shield

**One-line pitch:** your browser decides what leaves your device — the server only ever sees a minimized, banded "shadow" of your data.

**How it works (60 seconds)**
1. Fields are classified as sensitive, derived, or public. Unknown fields fail closed.
2. A policy engine picks local, minimized-remote, queued, or blocked.
3. Exact calculations (budget, savings, DTI, tax, utilization) run in a Web Worker with no network access.
4. Cohort insights send only five banded fields (~243 B), enforced by an egress gate and a service-worker firewall that returns `403` for raw fields.
5. Everything is auditable: local encrypted vault, hash-chained ledger with Merkle proofs, and measured session egress counters.

**Status:** working prototype with a synthetic 50,000-row cohort. Not production-ready. See [Limitations](#limitations).

YDU-Shield is a browser-first personal-finance application for the SNH-WD-03 “DataShadow Web” challenge. The challenge is the baseline; the project also adds explicit consent controls, a privacy-budget model, encrypted local storage, tamper-evident audit records, an offline queue, and production-build browser security controls (CSP, Trusted Types, security headers).

## Screenshots

![YDU-Shield Home](docs/screenshots/home.png)

| Workspace Dashboard | Data Vault (AES-GCM-256) |
| --- | --- |
| ![Workspace Dashboard](docs/screenshots/dashboard.png) | ![Data Vault](docs/screenshots/data-vault.png) |

| Policy-Routed Insights | Raw-vs-Wire Inspector |
| --- | --- |
| ![Insights](docs/screenshots/insights.png) | ![Inspector](docs/screenshots/inspector.png) |

| Adversarial Simulator (G7 & SW 403) | Tamper-Evident Audit Log |
| --- | --- |
| ![Adversarial Simulator](docs/screenshots/adversarial-simulator.png) | ![Audit Log](docs/screenshots/audit-log.png) |

| LDP Research Panel (Clipped & Gated) | Privacy Controls & Settings |
| --- | --- |
| ![LDP Demonstration](docs/screenshots/ldp-demo.png) | ![Settings](docs/screenshots/settings.png) |

<details>
<summary>Mobile responsive view (390×844)</summary>

![Mobile Dashboard](docs/screenshots/mobile-dashboard.png)

</details>

## Quick demo (about 3 minutes)

> Note: `npm run dev` does not register the production service worker or preview CSP headers. Use the production build and preview commands below (matching `frontend/playwright.config.ts`) to see the full `403` service-worker firewall in action.

1. Start the backend and production preview from two terminals at the repository root:

   Backend:
   ```powershell
   backend\.venv\Scripts\python.exe -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8000
   ```

   Frontend (production build + preview):
   ```powershell
   Set-Location frontend
   npm run build
   npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
   ```

2. Open `http://127.0.0.1:4173`, then reload once so the production service worker takes control (`SW Active` in Settings).
3. In **Data Vault**, click **Load Sample** (or enter: monthly income `85000`, expenses `52000`, account balance `18000`, EMI `12000`, credit limit `60000`, credit outstanding `12000`, deductions `50000`, city tier `metro`, loan purpose `personal`).
4. Open **Insights** and run **Tax Estimate** or **Credit Utilization**: it computes locally inside the Web Worker with zero network requests.
5. Run **Market Benchmark**, then open **Inspector** to see the exact `243 B` serialized JSON payload and raw-to-derived transformation (and check **Dashboard** for measured session outbound bytes).
6. Open **Adversarial Simulator** and click **Fire Live Network Attack** to see the service-worker firewall block a bypassed `exact_income` `POST` with HTTP `403`.

## Architecture

```mermaid
flowchart TB
  subgraph Browser["Browser Origin (Raw Data Stays Here)"]
    UI["React UI & Data Vault (Pages.tsx, App.tsx)"]
    Vault["Encrypted Vault (AES-GCM-256 + AAD, IndexedDB)"]
    PDP["Classifier & Fail-Closed PDP (classifier.ts, policy.ts)"]
    Worker["Isolated Web Worker (computeWorker.ts via Trusted Types)"]
    Min["5-Field Minimizer & Optional ε-LDP (minimizer.ts, ldp.ts)"]
    Budgets["QIF H∞ & ε-LDP Budgets (leakageMeter.ts, epsilonBudget.ts)"]
    Queue["Offline Queue (IndexedDB, policy re-checked on replay)"]
    Gate["Egress Gate & Counters (egress.ts: outboundBytes, blockedRawAttempts)"]
    Ledger["Audit Ledger (SHA-256 chain + HMAC + Merkle proofs)"]
    SW["Service Worker POST Firewall (sw.js: 403 on raw or extra fields)"]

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

See [docs/architecture.md](docs/architecture.md), [docs/data-flow.md](docs/data-flow.md), and [docs/threat-model.md](docs/threat-model.md) for detailed component and trust-boundary documentation.

## What is implemented

- Classifies sensitive, derived, and public fields; unknown fields fail closed.
- Performs private calculations in a network-isolated Web Worker.
- Chooses local, minimized remote, queued, or blocked execution through a policy decision point.
- Sends only a validated five-field cohort vector to the synthetic-cohort API. Raw profile values and identifiers are not in the request schema.
- Derives the credit-utilization category from locally entered outstanding balance and credit limit; missing utilization is represented as `unknown`, not inferred from savings. For cohort insights, an unknown credit tier is generalized across credit tiers rather than silently replaced by the full population.
- Shows the exact serialized request body, byte count, and local-to-derived transformation in the Inspector after a successful cohort request, and tracks measured session outbound payload bytes and blocked raw-field attempts in the Dashboard.
- Encrypts the local profile with AES-GCM-256 and a non-extractable IndexedDB key. Existing v1 vault records are migrated to an authenticated v2 envelope on read.
- Records value-free audit entries in a SHA-256 chain, verifies HMACs, and exports Merkle inclusion proofs.
- Uses a finite-grid interval-intersection min-entropy estimate to restrict repeated shifted cohort queries. This is a declared model, not a formal proof of anonymity or a differential-privacy guarantee; its state is persisted in this browser and guarded across tabs where Web Locks are available. Emission attempts are charged immediately before egress; failed or uncertain delivery remains charged conservatively, and clearing browser storage resets this local-only budget.
- Offers optional local ε-LDP randomized response and a research panel that uses server-side marginal debiasing (clipped and renormalized to `[0, n]`, with `reliable: false` and `null` confidence intervals when `n < 200` or any observed count is `0` or `n`) for locally generated synthetic randomized reports. The panel is a demonstration only, not a result from real participants or a real population.
- Enforces same-origin POST validation in the production service worker and uses CSP, Trusted Types, and additional browser security headers.
- Queues minimized requests while offline or after transient network/server failures, then rechecks policy before replay with capped backoff.

## Development

Use two terminals from the repository root (for hot-reload development; use **Quick demo** above to test the production service worker and CSP headers).

Backend:

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
backend\.venv\Scripts\python.exe -m uvicorn app:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
Set-Location frontend
npm ci
npm run dev
```

The Vite development server proxies `/api` to `127.0.0.1:8000`. No `.env` file is required for local runs because all settings have safe local defaults and `VITE_API_URL` should remain unset for same-origin routing.

## Verification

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
- **Backend (`pytest`):** 103 passed
- **Frontend unit (`vitest`):** 34 passed across 8 test files (plus `tsc --noEmit`)
- **Production browser E2E (`playwright`):** 8 passed

`npm run test:e2e` builds the production bundle, starts the API and preview servers, then runs the Chromium privacy checks. Install the Playwright Chromium browser once with `npx playwright install chromium` if it is missing.

## Deployment

**Not deployed at submission time.** Run locally using the steps above.

The repository includes a Render Blueprint in `render.yaml` and Vercel configuration in `vercel.json`. The Vercel rewrite targets `https://ydu-shield-api.onrender.com` as a placeholder; update that destination if you deploy the backend, keep `VITE_API_URL` unset in production so requests remain same-origin and pass through the service-worker firewall, and set `ALLOWED_ORIGINS` to the deployed frontend origin.

## Project map

- `docs/` — [architecture.md](docs/architecture.md), [api-contract.md](docs/api-contract.md), [data-flow.md](docs/data-flow.md), [threat-model.md](docs/threat-model.md), [v2-roadmap.md](docs/v2-roadmap.md), and UI captures in `docs/screenshots/`.
- `frontend/src/core/` — classification, policy, minimization, privacy, finance, egress, LDP, and ledger logic.
- `frontend/src/storage/` — IndexedDB, encryption keys, encrypted profile, epsilon budget, and offline queue.
- `frontend/src/worker/` — private calculations isolated from the UI thread.
- `frontend/src/components/` & `frontend/src/pages/` — navigation shell, icons, and application screens.
- `backend/` — FastAPI entrypoint (`app.py`), schemas (`schemas.py`), synthetic cohort engine (`cohort.py`), middleware (`middleware.py`), API routes (`routes.py`), LDP marginal estimator (`ldp.py`), and tests (`backend/tests/`).
- `frontend/e2e/` — production-browser privacy checks.
- `LICENSE` — MIT License.

## Limitations

- **Trusted browser boundary:** YDU-Shield cannot protect local profile data if the browser runtime itself is compromised by XSS, malicious extensions, or device malware.
- **Service-worker scope:** The service worker covers controlled same-origin `fetch` `POST`s only. First load before activation, cross-origin requests, `sendBeacon`, WebSockets, and worker-initiated requests are outside it.
- **At-rest vault key without passphrase:** The AES-GCM-256 vault key is non-extractable in IndexedDB but has no user passphrase or KDF; it protects data at rest, not against same-origin scripts.
- **Local HMAC ledger consistency:** The audit ledger's HMAC key resides in the same browser storage, so the hash chain proves internal consistency rather than external immutability.
- **Illustrative tax calculation:** Tax figures use FY2024-25 new-regime slabs and are illustrative only, not current or personalized tax advice.
- **Heuristic QIF accounting:** The interval-intersection min-entropy meter is a declared browser-local model, not a formal proof of anonymity or a differential-privacy guarantee. Clearing browser storage resets it.
- **Synthetic LDP research panel:** The LDP aggregation panel generates synthetic local randomized reports in a single browser; it does not aggregate real users, and the server cannot verify client-side randomization or $\varepsilon$ accounting. At small sample sizes (`n < 200`) or with zero/all observed counts, estimates are noisy, clipped/renormalized to `[0, n]`, and confidence intervals are omitted (`null`).
- **Process-local backend state:** `request_id` deduplication (1-hour TTL) and IP rate limiting (`20 req/min`, capped at `10,000` clients) are process-local in memory; multi-instance production deployments require shared storage.
- **Deferred cryptographic work:** SimplePIR/WASM private bucket retrieval and full RFC 9458 OHTTP relays remain deferred V2 work and are not active protections.

## Third-party libraries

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

## AI-assisted development disclosure

AI tools were used during development and review, and all code, security controls, documentation, and test suites were reviewed and verified by the author:

- **GitHub Copilot** — code generation and implementation assistance.
- **Antigravity / Gemini** — implementation, UI/UX refinements, bug fixes, automated verification, and documentation updates.
- **Claude (Anthropic)** — QA review, planning, and documentation advice.

## Ignore policy

The project `.gitignore` excludes ZIP/archive inputs, archive and review staging folders (`/archive/`, `/SNH26-Review-Report/`), environment files, dependency/build output, Python caches, logs, local-history directories, and Playwright reports/results. Structured documentation and screenshots live in `docs/`.

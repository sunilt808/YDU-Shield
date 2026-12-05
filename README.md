# YDU-Shield

YDU-Shield is a browser-first personal-finance application for the SNH-WD-03
“DataShadow Web” challenge. The challenge is the baseline; the project also
adds explicit consent controls, a privacy-budget model, encrypted local
storage, tamper-evident audit records, an offline queue, and production
browser-security controls.

## What is implemented

- Classifies sensitive, derived, and public fields; unknown fields fail closed.
- Performs private calculations in a network-isolated Web Worker.
- Chooses local, minimized remote, queued, or blocked execution through a
  policy decision point.
- Sends only a validated five-category cohort vector to the synthetic-cohort
  API. Raw profile values and identifiers are not in the request schema.
- Shows the exact serialized request body, byte count, and local-to-derived
  transformation in the Inspector after a successful cohort request.
- Encrypts the local profile with AES-GCM-256 and a non-extractable IndexedDB
  key. Existing v1 vault records are migrated to an authenticated v2 envelope
  on read.
- Records value-free audit entries in a SHA-256 chain, verifies HMACs, and
  exports Merkle inclusion proofs.
- Uses a finite-grid interval-intersection min-entropy estimate to restrict
  repeated shifted cohort queries. This is a declared model, not a formal
  proof of anonymity or a differential-privacy guarantee.
- Enforces same-origin POST validation in the production service worker and
  uses CSP, Trusted Types, and additional browser security headers.
- Queues minimized requests while offline and rechecks policy before replay.

The project intentionally does not claim that a browser compromised by XSS,
malicious extensions, or device malware can protect local profile data.
SimplePIR/WASM, RFC 9458 OHTTP, and optional epsilon-LDP with server-side
debiasing remain in the advanced V2 scope; they are not represented as active
protections until their full client/server workflows and tests are verified.

## Development

Use two terminals from the repository root.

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

The Vite development server proxies `/api` to `127.0.0.1:8000`.

## Ignore policy

The root `.gitignore` excludes ZIP archives, environment files, dependency and
build output, Python caches, logs, local-history directories, and Playwright
reports/results. The separate `docs/` folder is intentionally ignored for
now; organize and add release documentation after the V2 scope is complete.
Keep the other exclusion rules in place and add new generated or sensitive
paths there rather than staging them.

## Verification

```powershell
Set-Location backend
python -m pytest tests -q

Set-Location ..\frontend
npm run typecheck
npm test
npm run test:e2e
```

`npm run test:e2e` builds the production bundle, starts the API and preview
servers, then runs the Chromium privacy checks. Install the Playwright
Chromium browser once with `npx playwright install chromium` if it is missing.

## Deployment

The repository includes a Render Blueprint in `render.yaml` and Vercel
configuration in `vercel.json`. The Vercel rewrite expects the Render service
URL `https://ydu-shield-api.onrender.com`; update that destination if the
service receives a different hostname. Keep `VITE_API_URL` unset in production
so requests remain same-origin and pass through the service-worker firewall.
Set `ALLOWED_ORIGINS` to the actual Vercel origin if it changes.

The API is a seeded synthetic dataset, not a financial product feed. Request
deduplication is process-local and expires after one hour; production
multi-instance deployments require shared idempotency storage and operational
rate limiting before being treated as production-ready.

## Project map

- `frontend/src/core/` — classification, policy, minimization, privacy, finance,
  egress, and ledger logic.
- `frontend/src/storage/` — IndexedDB, encryption keys, encrypted profile, and
  offline queue.
- `frontend/src/worker/` — private calculations isolated from the UI thread.
- `backend/app.py` — synthetic cohort engine and validated API.
- `frontend/e2e/` — production-browser privacy checks.

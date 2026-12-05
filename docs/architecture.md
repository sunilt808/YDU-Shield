# Architecture

YDU-Shield is a browser-first application: the UI and policy engine live in React, private arithmetic runs in a Web Worker, and the FastAPI service sees only schema-validated coarse categories for cohort operations and synthetic LDP demonstrations.

## Request path

1. The UI collects profile values into application memory and asynchronously persists them in the encrypted IndexedDB vault (`AES-GCM-256` v2 envelope with AAD).
2. The policy decision point checks required fields, consent (`Strict Local-Only`), connectivity, operation mode, and, for truthful vectors only, the repeated-query lock.
3. Local operations execute in the isolated Web Worker without network access.
4. Cohort operations derive a five-field vector (`CohortVector`), optionally apply client-side $k$-ary randomized response when $\varepsilon$-LDP is enabled, validate the exact schema in the egress gate, serialize the request once, and `POST` it through the same-origin API path while tracking measured session egress bytes and blocked attempts.
5. In production, the service worker enforces the request shape before forwarding it (returning HTTP `403` on prohibited or malformed payloads). The API validates the same contract independently (`extra="forbid"`).
6. Results that require personalization are reconstructed in the browser. The audit ledger stores decision metadata, payload hashes, Merkle roots, and HMAC-SHA-256 signatures, never raw profile values.

## Components and trust boundaries

- `frontend/src/core/classifier.ts`: deterministic field classification (`PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, `PUBLIC`) failing closed on unknown keys or sensitive patterns.
- `frontend/src/core/policy.ts`: fail-closed routing (`LOCAL_ONLY`, `TRANSFORM_AND_SEND`, `REMOTE_SAFE`, `QUEUED`, `BLOCKED`).
- `frontend/src/core/minimizer.ts`: five coarse categories (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`); missing credit utilization maps to `unknown` rather than being inferred from savings.
- `frontend/src/core/egress.ts`: strict payload allowlist validation, response validation, and session counters (`outboundBytes`, `blockedRawAttempts`).
- `frontend/src/core/leakageMeter.ts`: persistent IndexedDB interval-intersection min-entropy ($H_\infty$) model on a finite prior grid, guarded by Web Locks where available.
- `frontend/src/core/ldp.ts`, `frontend/src/storage/ldpMemo.ts`, & `frontend/src/storage/epsilonBudget.ts`: optional client-side $k$-ary randomized response (`crypto.getRandomValues`), HMAC-keyed per-(field, value) memoization, and atomic IndexedDB $\varepsilon$-budget accounting.
- `frontend/src/core/cover.ts`: opt-in decoy cover traffic for timing/volume noise.
- `frontend/src/core/ledger.ts`: value-free SHA-256 hash chain, incremental Merkle roots, and non-extractable HMAC-SHA-256 signatures.
- `frontend/src/worker/`: local financial calculations (`monthly_budget`, `savings_rate`, `dti_calculation`, `tax_estimate`, `utilization_check`) without DOM or network APIs.
- `frontend/src/storage/`: encrypted profile vault, offline queue with retry backoff, and non-extractable WebCrypto key store.
- `frontend/public/sw.js`: offline shell cache and default-deny firewall (four `POST` routes, three `GET` API routes, no query strings; bodies are re-serialized).
- `frontend/src/core/attacks.ts` & `components/BreakShield.tsx`: live attacks with a made-up secret.
- `frontend/src/core/attacker.ts` & `components/AttackerView.tsx`: exact best-guesser LDP disclosure model and sampler check.
- `frontend/src/core/receipt.ts`: per-operation privacy receipt.
- `backend/app.py` & `backend/ldp.py`: seeded synthetic population (`50,000` records), cohort k-anonymity generalization (including `unknown` credit-tier generalization), bounded rate limiting, and clipped/renormalized LDP marginal estimation.

The API does not receive identity fields or exact financial values. The five-field vector remains potentially identifying in combination with other information; coarsening is data minimization, not anonymity. SimplePIR/WASM and full RFC 9458 OHTTP remain deferred V2 work and are not represented as active protections.

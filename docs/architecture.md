# Architecture

YDU-Shield is a browser-first application: the UI and policy engine live in React, private arithmetic runs in a Web Worker, and the FastAPI service sees only schema-validated coarse categories for cohort operations and synthetic LDP demonstrations.

## Request path

1. The UI collects profile values into application memory and asynchronously persists them in the encrypted IndexedDB vault (`AES-GCM-256` v2 envelope with AAD, or optional v3 `PBKDF2-SHA-256` passphrase protection that removes the IndexedDB key).
2. The policy decision point checks required fields, consent (`Strict Local-Only`), connectivity, operation mode, and, for truthful vectors only, the repeated-query lock.
3. Local operations execute in the isolated Web Worker without network access.
4. Cohort operations derive a five-field vector (`CohortVector`), optionally apply client-side HMAC-memoized $k$-ary randomized response (`ldpMemo.ts`) when $\varepsilon$-LDP is enabled, verify Service Worker control (`isFirewallReady()`), validate the exact schema in the egress gate, serialize once, and `POST` via same-origin `/api/v1/*` while tracking measured outbound bytes and optionally scheduling zero-$\varepsilon$ decoy Cover Traffic (`cover.ts`).
5. In production, the service worker enforces default-deny routing and re-serializes validated bodies (`HTTP 403` on violations). FastAPI independently rejects query strings (`HTTP 400`), enforces Pydantic `extra="forbid"` (`422` redacted), applies `TRUSTED_PROXY_HOPS` rate limiting (`45 req/min`), and serves `/api/v1/privacy/policy`.
6. Results that require personalization are reconstructed in the browser. The audit ledger stores decision metadata, payload hashes, Merkle roots, and HMAC-SHA-256 signatures, with offline SHA-256/Merkle verification steps documented in [ledger-verification.md](./ledger-verification.md).

## Components and trust boundaries

- `frontend/src/core/classifier.ts`: deterministic field classification (`PROHIBITED`, `SENSITIVE_RAW`, `DERIVED`, `PUBLIC`) failing closed on unknown keys or sensitive patterns.
- `frontend/src/core/policy.ts`: fail-closed routing (`LOCAL_ONLY`, `TRANSFORM_AND_SEND`, `REMOTE_SAFE`, `QUEUED`, `BLOCKED`).
- `frontend/src/core/minimizer.ts`: five coarse categories (`income_band`, `dti_bucket`, `credit_tier`, `city_tier`, `loan_purpose`); missing credit utilization maps to `unknown` rather than being inferred from savings.
- `frontend/src/core/egress.ts`: strict payload allowlist validation, response validation, and session counters (`outboundBytes`, `blockedRawAttempts`).
- `frontend/src/core/leakageMeter.ts`: persistent IndexedDB repeated-query lock (heuristic), guarded by Web Locks where available.
- `frontend/src/core/ldp.ts`, `frontend/src/storage/ldpMemo.ts`, & `frontend/src/storage/epsilonBudget.ts`: optional client-side $k$-ary randomized response (`crypto.getRandomValues`), HMAC-keyed per-(field, value) memoization, and atomic IndexedDB $\varepsilon$-budget accounting.
- `frontend/src/core/cover.ts`: opt-in decoy cover traffic for timing/volume noise.
- `frontend/src/core/ledger.ts`: value-free SHA-256 hash chain, incremental Merkle roots, and non-extractable HMAC-SHA-256 signatures.
- `frontend/src/worker/`: local financial calculations (`monthly_budget`, `savings_rate`, `dti_calculation`, `tax_estimate`, `utilization_check`) without DOM or network APIs.
- `frontend/src/storage/`: encrypted profile vault (default `v2` non-extractable key + optional `v3` `PBKDF2-SHA-256` passphrase mode), offline queue with `±20%` jittered retry backoff and `controllerchange` auto-drain, keyed LDP memo, and WebCrypto key store.
- `frontend/public/sw.js`: offline shell cache and default-deny firewall (four `POST` routes, three `GET` API routes, no query strings; bodies are re-serialized).
- `frontend/src/core/attacks.ts` & `components/BreakShield.tsx`: live attacks with a made-up secret.
- `frontend/src/core/attacker.ts` & `components/AttackerView.tsx`: exact best-guesser LDP disclosure model and sampler check.
- `frontend/src/core/receipt.ts`: per-operation privacy receipt.
- `backend/app.py`, `middleware.py`, `routes.py`, `cohort.py`, `ldp.py`: seeded synthetic population (`50,000` records), cohort `k >= 50` k-anonymity generalization (`0` raw values stored; server sees only five coarse bands), query-string `HTTP 400` block, proxy-aware rate limiting (`45 req/min`), `/api/v1/privacy/policy`, security response headers, and clipped/renormalized LDP marginal estimation.

The API does not receive identity fields or exact financial values. The five-field vector remains potentially identifying in combination with other information; coarsening is data minimization, not anonymity. SimplePIR/WASM and full RFC 9458 OHTTP remain deferred V2 work and are not represented as active protections.

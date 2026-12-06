# V2 scope and completion status

The SNH-WD-03 DataShadow Web requirements are the baseline. This roadmap keeps the full V2 scope visible; a feature is not considered complete merely because it appears in the UI or in a proposal.

## Completed and verified

- **Cohort engine:** 50,000 seeded synthetic records, indexed retrieval, k-anonymity generalization (including `unknown` credit-tier generalization), empirical eligibility, and unit tests across cohort combinations.
- **Local/remote policy:** local Web Worker operations (budget, savings, DTI, FY2024-25 new-regime tax, credit utilization), strict consent abort/blocking, minimized requests, measured session egress counters (`outboundBytes`, `blockedRawAttempts`), offline queueing with revalidation, API schema checks, and production service-worker `POST` blocking.
- **Privacy controls:** persistent repeated-query lock (heuristic) with Web Locks, encrypted AES-GCM-256 profile vault with v1-to-v2 migration, SHA-256/HMAC/Merkle audit ledger, and sanitized `422` validation errors.
- **Optional $\varepsilon$-LDP & marginal debiasing:** client-side $k$-ary randomized response (`ldp.ts`) with atomic IndexedDB $\varepsilon$-budget reservation (`epsilonBudget.ts`), server-side unbiased marginal estimator (`backend/ldp.py`) with `[0, n]` clipping/renormalization, `reliable` gating (`n < 200` or `0`/`n` counts), `null` confidence intervals when unreliable, and synthetic research demonstration panel. *(Note: the panel is a synthetic single-browser demonstration and does not aggregate real participants.)*
- **Release foundation:** CSP and Trusted Types, browser security headers, Render/Vercel deployment templates, architecture/threat-model/API/data-flow docs, MIT license, and production-browser E2E tests.

- **Hardening upgrade:** backend rejects query strings; proxy-aware rate-limit key (`TRUSTED_PROXY_HOPS`); security response headers; machine-readable `/api/v1/privacy/policy`; memoized randomized response (`storage/ldpMemo.ts`, HMAC-keyed, per field and true value); opt-in cover traffic (`core/cover.ts`); `REMOTE_SAFE` fetch gated on the firewall; queue auto-drain on SW `controllerchange`; plain repeated-query lock (heuristic) display; optional `PBKDF2-SHA-256` vault passphrase lock (`version: 3` removing IndexedDB key); CSP `style-src 'self'` (no `'unsafe-inline'`); "zero-trust" wording replaced with claims the code supports.

## Preserved advanced V2 scope — not yet complete

1. **SimplePIR/WASM retrieval:** choose and validate a suitable implementation, expose a browser client, integrate a server-side database/query path, and test correctness, privacy boundaries, and latency. The candidate Rust crate is passively maintained and does not advertise a WASM/browser interface; it is not yet accepted as a production-ready dependency.
2. **RFC 9458 OHTTP:** implement client encapsulation plus a real relay and gateway path, key configuration/rotation, and end-to-end conformance tests. The protocol requires relay and gateway support; client-only encryption is not a complete OHTTP deployment.
3. **Production scaling & release verification:** validate real deployment origins and same-origin API rewrites, move process-local `request_id` deduplication and IP rate limiting to shared storage if scaling beyond a single instance, and review residual risks before making any audit-readiness claim.

These remain outstanding tasks, not removed requirements. Current implementations must not be described as SimplePIR, OHTTP, population-level differential privacy, or audit certification.

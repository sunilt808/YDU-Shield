# Threat model and security claims

## Protected assets

- Exact income, spending, savings, debt, credit limits, credit outstanding, and deduction values.
- PAN and bank-account identifiers.
- Local operation history and queued minimized requests.
- Integrity of the local value-free audit ledger and local privacy-budget state.

## Trust boundaries and controls

- Client-side classification (`classifier.ts`) and policy (`policy.ts`) are fail-closed; all outbound cohort and LDP requests are checked by an exact allowlist (`egress.ts`) that also tracks measured `outboundBytes` and `blockedRawAttempts`.
- A production service worker (`sw.js`) rejects, on pages it controls, unlisted methods, routes and query strings, and bodies with prohibited, missing, extra, or invalid fields (`HTTP 403`), then forwards a re-serialized copy. The app does not send cohort or LDP requests from an uncontrolled production page. The backend independently enforces Pydantic `extra="forbid"` schemas and redacts submitted values from `422` responses.
- Private arithmetic runs in a Web Worker (`computeWorker.ts`); no profile value is part of its network interface.
- Profile records are AES-GCM-256 encrypted with authenticated context (`PROFILE_AAD` v2 by default using a non-extractable IndexedDB key, or optional v3 `PBKDF2-SHA-256` at `210,000` iterations with the IndexedDB key removed and memory-only key retention). Ledger entries are SHA-256 hash-chained, HMAC-authenticated, and Merkle-verifiable.
- CSP (`require-trusted-types-for 'script'`, `trusted-types ydu-shield-service-worker`, `connect-src 'self'`, `font-src 'self'`) restricts scripts, external connections, workers, and Trusted Types policies.
- Strict Local-Only consent aborts active remote requests (`AbortController`) and blocks queue replay and LDP aggregation.
- Optional $\varepsilon$-LDP randomized response (`ldp.ts`, `epsilonBudget.ts`) perturbs each cohort field independently before egress and reserves $\varepsilon$ atomically in IndexedDB prior to transmission. ε covers randomized releases only: a vector sent with LDP off is not protected, and clearing data resets the budget.

## Out of scope and residual risks

- An XSS flaw, malicious extension, compromised browser, or device malware can read profile values while the application is open and can invoke same-origin cryptographic keys.
- The server receives coarse cohort categories, request metadata, timing, and network-layer information. The vector is not claimed to be anonymous.
- The finite-grid min-entropy model (`leakageMeter.ts`) is a query-budget estimate under its documented prior and interval assumptions; it is not differential privacy, a formal anonymity proof, or a substitute for independent analysis. Clearing browser storage resets this local-only budget.
- For LDP, the server cannot verify client-side randomization or enforce $\varepsilon$ composition across clients; the LDP research panel aggregates locally generated synthetic reports rather than real users. When `n < 200` or any observed count is `0` or `n`, estimates are flagged `reliable: false`, confidence intervals are omitted (`null`), and counts are clipped/renormalized to `[0, n]`.
- The audit ledger is local to the same browser origin and is not independently witnessed. A compromised origin can tamper with or wipe local IndexedDB state.
- Rate limiting (`45 req/min`, capped at `10,000` active clients) and `request_id` deduplication (`1` hour TTL) are in-memory and per-process.
- Cross-origin traffic cannot be intercepted by a service worker. Production uses a same-origin rewrite; setting `VITE_API_URL` to a cross-origin URL bypasses the service-worker firewall and is not recommended.
- SimplePIR/WASM and full RFC 9458 OHTTP remain deferred V2 work and are not active protections.

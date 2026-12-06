# YDU-Shield: privacy audit, fixes and demo playbook (SNH-WD-03)

Audited at commit 46ed83e.

## 1. Architecture (MVC-style mapping)

The code is not strict MVC. This is the closest honest mapping; say it this way if asked.

| Layer | Files |
| --- | --- |
| View | `frontend/src/pages/Pages.tsx`, `components/` |
| Controller | `frontend/src/App.tsx` (`execute`, `drainQueue`, `runLdpAggregate`); backend `routes.py`, `middleware.py` |
| Model | `frontend/src/core/`, `storage/`; backend `schemas.py`, `cohort.py`, `ldp.py` |

| Concern | Files |
| --- | --- |
| Service-worker firewall | `public/sw.js` (`guardPost`, `forward`, fetch listener) |
| Egress gate | `core/egress.ts` (`validateEgress`, `postMinimized`, `isFirewallReady`) |
| LDP | `core/ldp.ts` (`randomizeCategory`); estimator `backend/ldp.py` |
| ε budget | `storage/epsilonBudget.ts` (`reserveEpsilon`) |
| Repeated-query lock (heuristic) | `core/leakageMeter.ts` |
| Backend validation | `backend/schemas.py` |
| Tests | `core/{sw,egress,ldp,leakageMeter}.test.ts`, `e2e/*.spec.ts`, `backend/tests/` |

## 2. Where a private value goes

`DataVault` input -> `App.setProfile` -> AES-GCM vault (`profileStorage.ts`) -> `execute`:
- local operation: `decide` -> `runLocalWorker` -> `calculateInsight`; nothing sent.
- cohort operation: `buildCohortVector` (five bands) -> optional `randomizeCohortVector` -> `decide` -> `reserveEpsilon` or `recordCohortEmission` -> `postMinimized` -> `sw.js` -> Pydantic -> `cohort.py`.

## 3. Findings

| # | Defect in 46ed83e | Evidence | Status |
| --- | --- | --- | --- |
| 1 | PUT and non-`/api` POST were not intercepted | reproduced in Chromium | fixed |
| 2 | Query strings carried raw values to the server | reproduced | fixed |
| 3 | Duplicate JSON key hid a raw value: validator saw the last key, original bytes were sent | reproduced | fixed |
| 4 | Uncontrolled page (hard reload) still sent cohort requests | reproduced | fixed in app code |
| 5 | With LDP on, only 1 of 4 budgeted releases was sent; repeated-query lock refused the rest | reproduced | fixed |
| 6 | Repeated-query lock filtering of randomized vectors allowed free re-draws until one passed, conditioning the output and weakening the ε bound | from code reading | fixed |
| 7 | Strict Local-Only and the LDP choice did not carry to a new tab | reproduced (consent) | fixed |

### Service worker
Legitimate claim: "On a page the worker controls, only listed routes with the exact schema leave through fetch, and the worker sends its own serialization."
Do not claim: protection against malicious code in the origin, cross-origin or WebSocket traffic, or static-file GET URLs. Setting `VITE_API_URL` to another origin bypasses it.

### LDP
Verified: k-ary randomized response with `crypto.getRandomValues`; per-field loss is at most ε/5; five fields compose to at most ε. Two tabs cannot exceed the budget of 4.
Legitimate claim: "Each randomized release is ε-LDP for the five-band vector with ε=1; this browser stops after 4."
Limits: the server cannot verify randomization; truthful sends (LDP off) are not covered; clearing data resets the budget; repeated releases are now memoized per (field, true value) so replays cost no extra ε (new values still do); request metadata and timing are not protected. The research panel uses synthetic random data.

### Repeated-query lock (heuristic)
Measured across all 720 possible vectors: every vector passes as a first query, and after one sample query (`10-20L|low|prime|metro|personal`), 1 of the other 719 passes (the `unknown` credit variant) because disjoint bands leave an empty intersection. Described as a repeated-query lock (heuristic) across the UI and docs.

## 4. What was and was not run

Run, in real Chromium: 14 browser specs (8 existing, 6 new), all pass. A separate 13-check before/after script: 4/13 on the original, 13/13 after.
Run in Node: 5 service-worker, 4 showcase, 3 attacker-model and 3 mechanism tests.

Stand-ins were used because packages could not be installed: esbuild instead of Vite; small replacements for the Vitest and Playwright runners; a stdlib HTTP server instead of FastAPI, using the real `schemas.py`, `cohort.py` and `ldp.py`.

Not run: `npm test` as a whole (ledger, egress, leakage, storage tests and the IndexedDB LDP tests), `npm run typecheck`, `npm run build`, `pytest`. Run all four before submitting and update the README test counts. No backend code changed.

> **Updated post-hardening verification:** All suites were subsequently executed and passed (`115` backend `pytest`, `70` frontend `vitest` across `16` files, `tsc --noEmit` on `src/` + `e2e/`, `vite build`, and `49` Chromium Playwright E2E specs across `9` files).

## 5. Next improvements
1. Done: randomized vectors are memoized per (field, true value) under an HMAC key, so repeat runs spend no new ε.
2. Done: the API rejects query strings (HTTP 400) with tests in `backend/tests/test_hardening.py`.
3. Done: "Try to break me" screen and privacy receipt.
4. Done: `App.tsx` listens for `controllerchange` to update worker status and re-drain queued items once controlled.
5. Done: UI budget card replaced arbitrary bit numbers with a plain "distinct truthful vectors sent" lock counter (`Pages.tsx`).

## 6. Three-minute demo
1. Load sample, run Tax Estimate: DevTools Network shows no request.
2. Run Market Benchmark, open Inspector: five bands only.
3. Open Adversarial Simulator, let the judge type a made-up secret, click Attack the firewall; confirm in DevTools.
4. Hard reload, run Benchmark: refused. Reload: works.
5. Enable LDP, run until the budget refuses the fifth release.
6. Say the limits out loud before the judge asks.

## 7. Judge questions
- *Is this anonymity?* No. This is data minimization, not anonymity.
- *Can the server verify LDP?* No. It is a client-side control.
- *What if the service worker is not there?* The app refuses to send. Hostile code is outside the threat model.
- *Why is ε=1 useful?* Each band is very noisy; individual results lose accuracy, which the UI states.
- *Is the repeated-query lock (heuristic) a guarantee?* No. It is a local lock on repeated truthful queries.

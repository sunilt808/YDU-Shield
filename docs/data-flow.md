# Data flow and retention

| Data | Browser memory | IndexedDB | Sent to API |
| --- | --- | --- | --- |
| Exact income, expenses, savings, debt, limits, outstanding balance, deductions | Yes, for the current session and calculations | AES-GCM-256 encrypted profile (`ydu-shield-private-vault`) | No |
| PAN and account identifiers | Yes, while entered | AES-GCM-256 encrypted profile (`ydu-shield-private-vault`) | No |
| Region and financial goal categories | Yes | AES-GCM-256 encrypted profile (`ydu-shield-private-vault`) | Only the coarse `city_tier` and `loan_purpose` categories |
| Cohort vector (`CohortVector`) | Derived locally (and optionally randomized via $\varepsilon$-LDP) | Stored in a queued request only when offline (`ydu-shield-offline-queue`) | Yes, for cohort endpoints |
| Repeated-query lock (heuristic) & $\varepsilon$-LDP budget | Cached in app state | Persisted in IndexedDB (`ydu-shield-qif-budget`, `ydu-shield-epsilon-budget`) | No |
| Session egress counters (`outboundBytes`, `blockedRawAttempts`) | Yes, session-scoped in `egress.ts` | No | No |
| Audit entries | Loaded for display/verification | Value-free hash-chain entries, HMAC, Merkle root (`ydu-shield-egress-ledger`) | No |
| LDP demonstration batch | Generated locally from random categories | No | `POST /api/v1/ldp/aggregate` (synthetic randomized reports only) |
| Public benchmark request | No personal inputs | No | `GET` with no profile payload |

The cohort request contains `operation_id`, `schema_version`, `request_id`, and exactly five `derived_inputs`: `income_band`, `dti_bucket`, `credit_tier`, `city_tier`, and `loan_purpose`. The Inspector displays the serialized JSON body and its UTF-8 byte length after a successful cohort request, and the Dashboard displays measured session `outboundBytes` and `blockedRawAttempts`.

The browser encrypts profile records using AES-GCM-256 with authenticated additional data (`ydu-shield-private-vault:profile:v2` by default, migrating v1 envelopes on read, or `v3` when protected by an optional `PBKDF2-SHA-256` passphrase). Without a passphrase, the `CryptoKey` is non-extractable and stored in IndexedDB (`ydu-shield-crypto-keys`); same-origin script execution can still invoke it, so default mode is not protection against XSS or a compromised browser profile. Enabling a passphrase deletes the stored `vault-aes-256` key from IndexedDB and derives the key strictly in memory while unlocked.

Offline queue entries contain only the minimized request and operation metadata. On reconnect, the app re-validates payloads and checks current consent and policy before transmitting them. Strict Local-Only mode aborts active remote requests and prevents queued replay.

0 raw values are stored on the server; it sees only the five coarse cohort bands (`k >= 50`). Its synthetic cohort is generated deterministically at startup (`COHORT_SEED`). `request_id` deduplication (`1` hour TTL) and IP rate limiting (`60`s window, capped client map) are kept only in process memory.

Randomized releases are charged to the ε budget only; truthful vectors are recorded by the repeated-query lock. Production pages not yet controlled by the service worker send no cohort or LDP requests.

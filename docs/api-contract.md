# API contract

All endpoints are under `/api/v1`. Production (`ENV=production`) disables interactive API documentation (`/docs`, `/redoc`). Invalid request errors (`422`) redact submitted values.

## Health

`GET /api/v1/health` returns service readiness, version (`2.0.0`), and the size of the seeded synthetic dataset (`50,000` profiles). It does not expose a user profile.

## Cohort operations

`POST /api/v1/insights/benchmark`,
`POST /api/v1/insights/loan-eligibility`, and
`POST /api/v1/insights/rate-percentile` accept a JSON object (`extra="forbid"`) with:

- `operation_id`: endpoint-matching operation name (`benchmark_comparison`, `loan_eligibility`, or `rate_percentile`).
- `schema_version`: `"1.0"`.
- `request_id`: UUID; duplicate IDs within the process's one-hour window receive HTTP `409`.
- `derived_inputs`: exactly the five coarse categorical fields listed in [data-flow.md](./data-flow.md).

Unknown fields and invalid enum values are rejected with HTTP `422`. A mismatch between the endpoint and `operation_id` is rejected with HTTP `400`. Raw financial and identity values are not accepted by the schema.

## Public reference

`GET /api/v1/insights/public-benchmarks` returns a synthetic population summary and accepts no personal inputs.

## LDP marginal aggregation (synthetic research demonstration)

`POST /api/v1/ldp/aggregate` accepts a JSON object (`extra="forbid"`) with:

- `schema_version`: `"1.0"`.
- `epsilon_total`: float in `[0.1, 5.0]` (split evenly across the 5 independent cohort fields).
- `reports`: list of `50` to `500` objects, each matching the exact five-field cohort schema.

The server applies unbiased $k$-ary randomized-response marginal debiasing (`backend/ldp.py`), clips each estimated count to `[0, n]`, renormalizes counts per field to sum to `n`, and recomputes proportions in `[0, 1]`. The response includes:

- `clipped`: boolean indicating whether any raw debiased count fell outside `[0, n]`.
- `reliable`: boolean (`false` when `n < 200` or any observed category count is `0` or `n`).
- `marginals`: per-field category estimates (`observed_count`, `estimated_count`, `estimated_proportion`, `standard_error`, and `confidence_interval_95`, which is `null` when `reliable` is `false`).

## Query strings and policy manifest

- Any request under `/api/` that carries a query string is rejected with `HTTP 400` before routing; the query is never echoed or logged.
- `GET /api/v1/privacy/policy` returns a machine-readable manifest generated from the live schemas and constants (accepted fields and domains, k-anonymity minimum, ε limits, rate limit, known limitations). It is asserted against the schemas in `backend/tests/test_hardening.py`, so it cannot silently drift.
- Responses carry `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `Cross-Origin-Resource-Policy`, and `Permissions-Policy`.
- Set `TRUSTED_PROXY_HOPS=N` when deployed behind N reverse proxies (Render/Vercel use 1). Rate limiting then keys on the Nth entry from the right of `X-Forwarded-For`; with `0` (default) the header is ignored so it cannot be spoofed.

## Operational limits

The dataset is illustrative only and does not represent live lender offers or financial advice. Per-IP rate limiting (`45` requests per `60` seconds with a bounded, pruned client map capped at `10,000` entries) and `request_id` deduplication (`1` hour TTL) are process-local in memory; multi-worker deployments require shared persistence and edge-level rate limiting.

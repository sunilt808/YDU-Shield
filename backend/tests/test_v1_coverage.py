from __future__ import annotations

from itertools import product
import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import CohortVector, SyntheticCohort, app


SAMPLE_VECTOR = CohortVector(
    income_band="5-10L",
    dti_bucket="low",
    credit_tier="prime",
    city_tier="metro",
    loan_purpose="personal",
)

HIGH_RISK_VECTOR = CohortVector(
    income_band="0-5L",
    dti_bucket="high",
    credit_tier="subprime",
    city_tier="tier2",
    loan_purpose="personal",
)


@pytest.fixture(scope="module")
def cohort() -> SyntheticCohort:
    engine = SyntheticCohort()
    engine.load()
    return engine


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


def make_payload(operation_id: str = "benchmark_comparison") -> dict:
    return {
        "operation_id": operation_id,
        "schema_version": "1.0",
        "request_id": str(uuid4()),
        "derived_inputs": {
            "income_band": "5-10L",
            "dti_bucket": "low",
            "credit_tier": "prime",
            "city_tier": "metro",
            "loan_purpose": "personal",
        },
    }


def test_engine_is_deterministic_for_fixed_seed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("COHORT_SEED", "20261201")
    e1 = SyntheticCohort()
    e1.load()
    e2 = SyntheticCohort()
    e2.load()
    assert e1.rate_percentile(SAMPLE_VECTOR) == e2.rate_percentile(SAMPLE_VECTOR)
    assert e1.benchmark(SAMPLE_VECTOR) == e2.benchmark(SAMPLE_VECTOR)


def test_sparse_cell_triggers_hierarchical_k_generalization(cohort: SyntheticCohort) -> None:
    vector = CohortVector(
        income_band="20L+",
        dti_bucket="high",
        credit_tier="subprime",
        city_tier="tier2",
        loan_purpose="education",
    )
    key5 = (
        vector.income_band,
        vector.dti_bucket,
        vector.credit_tier,
        vector.city_tier,
        vector.loan_purpose,
    )
    saved = list(cohort.lookup[5][key5])
    try:
        cohort.lookup[5][key5] = saved[:5]
        rows, level = cohort.cohort(vector, k_min=50)
        assert len(rows) >= 50
        assert level != "full_5d"
    finally:
        cohort.lookup[5][key5] = saved


def test_indexed_lookup_latency_under_2ms(cohort: SyntheticCohort) -> None:
    latencies_ms: list[float] = []
    for _ in range(1000):
        started = time.perf_counter()
        cohort.rate_percentile(SAMPLE_VECTOR)
        latencies_ms.append((time.perf_counter() - started) * 1000.0)
    latencies_ms.sort()
    median_ms = latencies_ms[len(latencies_ms) // 2]
    assert median_ms < 2.0, f"Median lookup too slow: {median_ms:.3f} ms"


def test_rate_percentile_fields_economic_ordering_and_no_pii(cohort: SyntheticCohort) -> None:
    prime = cohort.rate_percentile(SAMPLE_VECTOR)
    subprime = cohort.rate_percentile(HIGH_RISK_VECTOR)
    for key in ("base_rate", "mean_dti", "dti_coefficient", "minimum_rate", "maximum_rate", "percentile_band", "explanation"):
        assert key in prime
    assert prime["base_rate"] > 0
    assert subprime["base_rate"] > prime["base_rate"]
    for pii in ("pan", "aadhaar", "account", "exact", "income="):
        assert pii not in prime["explanation"].lower()


def test_benchmark_fields_and_comparison_enum(cohort: SyntheticCohort) -> None:
    result = cohort.benchmark(SAMPLE_VECTOR)
    assert result["comparison"] in ("above_benchmark", "at_benchmark", "below_benchmark")
    assert result["cohort_size"] >= 50
    assert isinstance(result["percentile_band"], str) and len(result["percentile_band"]) > 0
    assert isinstance(result["benchmark_band"], str) and "%" in result["benchmark_band"]


def test_loan_eligibility_fields_and_prime_has_more_tiers(cohort: SyntheticCohort) -> None:
    prime = cohort.eligibility(SAMPLE_VECTOR)
    subprime = cohort.eligibility(HIGH_RISK_VECTOR)
    assert len(prime["eligible_tiers"]) >= len(subprime["eligible_tiers"])
    assert len(prime["recommended_products"]) > 0
    assert isinstance(prime["max_amount_band"], str)


def test_city_and_purpose_affect_eligibility_and_rates(cohort: SyntheticCohort) -> None:
    home_metro = CohortVector(
        income_band="10-20L", dti_bucket="medium", credit_tier="prime", city_tier="metro", loan_purpose="home",
    )
    personal_tier2 = CohortVector(
        income_band="10-20L", dti_bucket="medium", credit_tier="prime", city_tier="tier2", loan_purpose="personal",
    )
    assert cohort.rate_percentile(home_metro)["base_rate"] != cohort.rate_percentile(personal_tier2)["base_rate"]
    assert cohort.eligibility(home_metro)["max_amount_band"] != cohort.eligibility(personal_tier2)["max_amount_band"]


def test_unknown_credit_tier_generalizes_without_population_fallback(cohort: SyntheticCohort) -> None:
    vector = CohortVector(
        income_band="10-20L", dti_bucket="low", credit_tier="unknown", city_tier="metro", loan_purpose="home",
    )
    rows, level = cohort.cohort(vector)
    assert len(rows) >= 50
    assert level.startswith("generalized_credit")


def test_all_540_combinations_satisfy_strict_dti_slope_and_tier_floor(cohort: SyntheticCohort) -> None:
    for ib, db, ct, cy, lp in product(
        cohort.income_bands,
        cohort.dti_buckets,
        cohort.credit_tiers,
        cohort.city_tiers,
        cohort.purposes,
    ):
        vector = CohortVector(
            income_band=ib, dti_bucket=db, credit_tier=ct, city_tier=cy, loan_purpose=lp,
        )
        bm = cohort.benchmark(vector)
        rp = cohort.rate_percentile(vector)
        le = cohort.eligibility(vector)
        assert bm["cohort_size"] >= 50
        assert abs(rp["dti_coefficient"]) >= 0.05
        assert len(le["eligible_tiers"]) >= 2


def test_all_cohort_endpoints_return_200_with_expected_keys(
    client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    cases = [
        ("/api/v1/insights/benchmark", "benchmark_comparison", ("percentile_band", "benchmark_band", "comparison", "cohort_size")),
        ("/api/v1/insights/loan-eligibility", "loan_eligibility", ("eligible_tiers", "max_amount_band", "recommended_products")),
        ("/api/v1/insights/rate-percentile", "rate_percentile", ("base_rate", "mean_dti", "dti_coefficient", "minimum_rate", "maximum_rate", "percentile_band")),
    ]
    for path, op_id, expected_keys in cases:
        response = client.post(path, json=make_payload(op_id))
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "success"
        for key in expected_keys:
            assert key in body["result"]


def test_all_income_credit_and_purpose_literals_accepted(
    client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    for band in ("0-5L", "5-10L", "10-20L", "20L+"):
        payload = make_payload("rate_percentile")
        payload["derived_inputs"]["income_band"] = band
        assert client.post("/api/v1/insights/rate-percentile", json=payload).status_code == 200
    for tier in ("unknown", "prime", "near-prime", "subprime"):
        payload = make_payload("benchmark_comparison")
        payload["derived_inputs"]["credit_tier"] = tier
        assert client.post("/api/v1/insights/benchmark", json=payload).status_code == 200
    for purpose in ("home", "vehicle", "education", "personal", "business"):
        payload = make_payload("loan_eligibility")
        payload["derived_inputs"]["loan_purpose"] = purpose
        assert client.post("/api/v1/insights/loan-eligibility", json=payload).status_code == 200


@pytest.mark.parametrize(
    ("field", "bad_value"),
    [("income_band", "EXACT_60000"), ("dti_bucket", "30%"), ("credit_tier", "gold")],
)
def test_invalid_enum_literals_return_422(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, field: str, bad_value: str,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    payload = make_payload("rate_percentile")
    payload["derived_inputs"][field] = bad_value
    assert client.post("/api/v1/insights/rate-percentile", json=payload).status_code == 422


def test_missing_required_derived_inputs_field_returns_422(
    client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    payload = make_payload("rate_percentile")
    del payload["derived_inputs"]["income_band"]
    assert client.post("/api/v1/insights/rate-percentile", json=payload).status_code == 422


@pytest.mark.parametrize(
    ("path", "op_id", "extra"),
    [
        (path, op_id, extra)
        for path, op_id in (
            ("/api/v1/insights/benchmark", "benchmark_comparison"),
            ("/api/v1/insights/loan-eligibility", "loan_eligibility"),
            ("/api/v1/insights/rate-percentile", "rate_percentile"),
        )
        for extra in (
            {"privacy_mode": True},
            {"__proto__": "polluted"},
            {"extra_field": "smuggle"},
            {"loan_amount": 500_000},
            {"pan_number": "ABCDE1234F"},
            {"exact_income": 60_000},
        )
    ],
)
def test_extra_and_prohibited_fields_rejected_on_all_cohort_endpoints(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, path: str, op_id: str, extra: dict,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    nested = make_payload(op_id)
    nested["derived_inputs"].update(extra)
    assert client.post(path, json=nested).status_code == 422

    top_level = make_payload(op_id)
    top_level.update(extra)
    assert client.post(path, json=top_level).status_code == 422


@pytest.mark.parametrize(
    ("path", "wrong_op"),
    [
        ("/api/v1/insights/benchmark", "loan_eligibility"),
        ("/api/v1/insights/loan-eligibility", "rate_percentile"),
        ("/api/v1/insights/rate-percentile", "benchmark_comparison"),
    ],
)
def test_wrong_operation_id_returns_400_on_all_endpoints(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, path: str, wrong_op: str,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    assert client.post(path, json=make_payload(wrong_op)).status_code == 400


def test_200_responses_do_not_echo_pii_fields_or_raw_values(
    client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    for path, op_id in (
        ("/api/v1/insights/benchmark", "benchmark_comparison"),
        ("/api/v1/insights/loan-eligibility", "loan_eligibility"),
        ("/api/v1/insights/rate-percentile", "rate_percentile"),
    ):
        response = client.post(path, json=make_payload(op_id))
        assert response.status_code == 200
        text = response.text
        for forbidden in ("pan_number", "aadhaar", "account_number", "exact_income", "exact_expenses", "60000", "42000", "ABCDE"):
            assert forbidden not in text

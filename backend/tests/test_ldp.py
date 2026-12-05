import math

import pytest
from fastapi.testclient import TestClient

from app import app
from ldp import DOMAINS, MAX_EPSILON, MIN_EPSILON, estimate_marginals


def report_for(value: str) -> dict[str, str]:
    return {field: value for field in DOMAINS}


def test_50_identical_reports_clip_renormalize_and_mark_unreliable():
    reports = [
        {
            "income_band": "0-5L",
            "dti_bucket": "low",
            "credit_tier": "prime",
            "city_tier": "metro",
            "loan_purpose": "home",
        }
        for _ in range(50)
    ]

    result = estimate_marginals(reports, 1.0)
    income = result["marginals"]["income_band"]["categories"]

    assert result["epsilon_per_field"] == 0.2
    assert result["composition"].startswith("five independent fields")
    assert result["uncertainty_method"].endswith("estimates are clipped to the valid range")
    assert result["clipped"] is True
    assert result["reliable"] is False
    assert income["0-5L"]["estimated_count"] > income["5-10L"]["estimated_count"]
    assert sum(value["estimated_count"] for value in income.values()) == pytest.approx(50.0)
    for value in income.values():
        assert 0.0 <= value["estimated_count"] <= 50.0
        assert 0.0 <= value["estimated_proportion"] <= 1.0
        assert value["confidence_interval_95"] is None
    assert math.isfinite(income["0-5L"]["standard_error"])


def test_zero_count_category_at_large_n_marks_unreliable_with_null_ci():
    base = {
        "income_band": "0-5L",
        "dti_bucket": "low",
        "credit_tier": "prime",
        "city_tier": "metro",
        "loan_purpose": "home",
    }
    reports = []
    for index in range(250):
        reports.append({
            **base,
            # Omit "20L+" so income_band has a zero-count category even at n=250.
            "income_band": ("0-5L", "5-10L", "10-20L")[index % 3],
            "dti_bucket": DOMAINS["dti_bucket"][index % 3],
            "credit_tier": DOMAINS["credit_tier"][index % 4],
            "city_tier": DOMAINS["city_tier"][index % 3],
            "loan_purpose": DOMAINS["loan_purpose"][index % 5],
        })

    result = estimate_marginals(reports, 1.0)
    assert result["reliable"] is False
    for field_data in result["marginals"].values():
        categories = field_data["categories"]
        assert sum(entry["estimated_count"] for entry in categories.values()) == pytest.approx(250.0)
        for entry in categories.values():
            assert 0.0 <= entry["estimated_count"] <= 250.0
            assert 0.0 <= entry["estimated_proportion"] <= 1.0
            assert entry["confidence_interval_95"] is None


def test_reliable_true_when_n_at_least_200_and_all_categories_observed():
    reports = [
        {
            "income_band": DOMAINS["income_band"][index % 4],
            "dti_bucket": DOMAINS["dti_bucket"][index % 3],
            "credit_tier": DOMAINS["credit_tier"][index % 4],
            "city_tier": DOMAINS["city_tier"][index % 3],
            "loan_purpose": DOMAINS["loan_purpose"][index % 5],
        }
        for index in range(200)
    ]

    result = estimate_marginals(reports, 4.0)
    assert result["reliable"] is True
    for field_data in result["marginals"].values():
        for entry in field_data["categories"].values():
            assert isinstance(entry["confidence_interval_95"], list)
            assert len(entry["confidence_interval_95"]) == 2


@pytest.mark.parametrize("n", [1, 2])
def test_small_n_1_and_2_reports_stay_within_valid_bounds(n: int):
    reports = [
        {
            "income_band": DOMAINS["income_band"][index % 4],
            "dti_bucket": DOMAINS["dti_bucket"][index % 3],
            "credit_tier": DOMAINS["credit_tier"][index % 4],
            "city_tier": DOMAINS["city_tier"][index % 3],
            "loan_purpose": DOMAINS["loan_purpose"][index % 5],
        }
        for index in range(n)
    ]

    result = estimate_marginals(reports, 1.0, min_reports=1)
    assert result["report_count"] == n
    assert result["reliable"] is False
    for field_data in result["marginals"].values():
        categories = field_data["categories"]
        assert sum(entry["estimated_count"] for entry in categories.values()) == pytest.approx(float(n))
        for entry in categories.values():
            assert 0.0 <= entry["estimated_count"] <= float(n)
            assert 0.0 <= entry["estimated_proportion"] <= 1.0
            assert entry["confidence_interval_95"] is None


@pytest.mark.parametrize("epsilon", [0.0, MIN_EPSILON - 0.01, MAX_EPSILON + 0.01, math.inf, math.nan])
def test_estimator_rejects_invalid_epsilon(epsilon):
    with pytest.raises(ValueError):
        estimate_marginals([report_for("low")] * 50, epsilon)


@pytest.mark.parametrize("count", [0, 49, 501])
def test_estimator_rejects_undersized_or_oversized_batches(count):
    with pytest.raises(ValueError):
        estimate_marginals([report_for("low")] * count, 1.0)


def test_estimator_rejects_extra_fields_and_invalid_categories():
    extra_field = report_for("low")
    extra_field["account_number"] = "123"
    invalid_category = report_for("low")
    invalid_category["income_band"] = "exact"

    with pytest.raises(ValueError):
        estimate_marginals([extra_field] * 50, 1.0)
    with pytest.raises(ValueError):
        estimate_marginals([invalid_category] * 50, 1.0)


def test_expected_observation_channel_inverts_to_true_count():
    epsilon_per_field = 1.0 / len(DOMAINS)
    exp_epsilon = math.exp(epsilon_per_field)
    category_count = len(DOMAINS["income_band"])
    denominator = exp_epsilon + category_count - 1
    truthful_probability = max(
        0,
        math.floor((exp_epsilon / denominator) * (2**32)) - 1,
    ) / (2**32)
    alternative_probability = (1 - truthful_probability) / (category_count - 1)
    true_count = 37
    report_count = 100
    expected_observed = (
        true_count * truthful_probability
        + (report_count - true_count) * alternative_probability
    )

    estimate = (
        expected_observed - report_count * alternative_probability
    ) / (truthful_probability - alternative_probability)

    assert estimate == pytest.approx(true_count)


def test_ldp_aggregate_endpoint_accepts_only_minimized_report_batches():
    reports = [
        {
            "income_band": "10-20L",
            "dti_bucket": "medium",
            "credit_tier": "near-prime",
            "city_tier": "tier1",
            "loan_purpose": "education",
        }
        for _ in range(50)
    ]

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/ldp/aggregate",
            json={"schema_version": "1.0", "epsilon_total": 1.0, "reports": reports},
        )

    assert response.status_code == 200
    result = response.json()["result"]
    assert result["report_count"] == 50
    assert result["epsilon_per_field"] == 0.2
    assert result["clipped"] is True
    assert result["reliable"] is False
    assert "income_band" in result["marginals"]


def test_ldp_aggregate_endpoint_rejects_too_small_batches_without_echoing_reports():
    report = {
        "income_band": "10-20L",
        "dti_bucket": "medium",
        "credit_tier": "near-prime",
        "city_tier": "tier1",
        "loan_purpose": "education",
    }
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/ldp/aggregate",
            json={
                "schema_version": "1.0",
                "epsilon_total": 1.0,
                "reports": [report] * 49,
            },
        )

    assert response.status_code == 422
    assert response.json()["detail"][0]["msg"] == "Invalid request."
    assert "10-20L" not in response.text

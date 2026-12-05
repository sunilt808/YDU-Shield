import os
import subprocess
import sys
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import app as backend
from app import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


def valid_request() -> dict:
    return {
        "operation_id": "benchmark_comparison",
        "schema_version": "1.0",
        "request_id": str(uuid4()),
        "derived_inputs": {
            "income_band": "5-10L",
            "dti_bucket": "low",
            "credit_tier": "prime",
            "city_tier": "metro",
            "loan_purpose": "home",
        },
    }


def test_api_health_and_public_benchmarks(client: TestClient) -> None:
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ready"
    assert health.json()["scope"] == "synthetic-cohort"
    assert health.json()["synthetic_profiles"] == 50_000
    response = client.get("/api/v1/insights/public-benchmarks")
    assert response.status_code == 200
    assert response.json()["result"]["total_profiles"] == 50_000
    expected_docs_status = 404 if os.getenv("ENV", "development").lower() == "production" else 200
    assert client.get("/docs").status_code == expected_docs_status


@pytest.mark.parametrize("location", ["root", "derived_inputs"])
def test_extra_sensitive_fields_are_rejected(client: TestClient, location: str) -> None:
    request = valid_request()
    target = request if location == "root" else request["derived_inputs"]
    target["exact_income"] = 85_000
    response = client.post("/api/v1/insights/benchmark", json=request)
    assert response.status_code == 422
    assert "85000" not in response.text


def test_benchmark_accepts_only_matching_operation(client: TestClient) -> None:
    request = valid_request()
    request["operation_id"] = "loan_eligibility"
    assert client.post("/api/v1/insights/benchmark", json=request).status_code == 400


def test_request_id_cannot_be_replayed(client: TestClient) -> None:
    request = valid_request()
    assert client.post("/api/v1/insights/benchmark", json=request).status_code == 200
    assert client.post("/api/v1/insights/benchmark", json=request).status_code == 409


def test_allowed_origins_are_environment_configurable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://example.test, https://demo.example/")
    assert backend.configured_origins() == ["https://example.test", "https://demo.example"]


def test_production_environment_disables_interactive_api_docs() -> None:
    environment = os.environ.copy()
    environment["ENV"] = "production"
    environment["ALLOWED_ORIGINS"] = "https://ydu-shield.vercel.app"
    result = subprocess.run(
        [sys.executable, "-c", "import app; print(app.app.docs_url, app.app.redoc_url)"],
        check=True,
        capture_output=True,
        text=True,
        env=environment,
    )
    assert result.stdout.strip() == "None None"


@pytest.mark.parametrize(
    ("location", "field"),
    [
        (location, field)
        for location in ("root", "derived_inputs")
        for field in (
            "exact_income", "exact_expenses", "exact_balance", "credit_limit", "loan_emi",
            "deductions", "pan_number", "account_number", "aadhaar_number", "phone",
            "email", "dob", "ssn", "name", "password", "upi_id", "card_number",
        )
    ],
)
def test_adversarial_fields_return_redacted_422(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    location: str,
    field: str,
) -> None:
    monkeypatch.setenv("DISABLE_RATE_LIMIT", "1")
    request = valid_request()
    target = request if location == "root" else request["derived_inputs"]
    canary = f"private-value-{field}"
    target[field] = canary
    response = client.post("/api/v1/insights/benchmark", json=request)
    assert response.status_code == 422
    assert canary not in response.text


def test_rate_limiter_prunes_stale_clients_and_bounds_capacity(monkeypatch: pytest.MonkeyPatch) -> None:
    backend.request_counts.clear()
    monkeypatch.setattr(backend, "MAX_RATE_LIMIT_CLIENTS", 3)

    assert backend.allow_rate_limited_request("10.0.0.1", 10.0) is True
    assert backend.allow_rate_limited_request("10.0.0.2", 20.0) is True
    assert backend.allow_rate_limited_request("10.0.0.3", 30.0) is True
    # Fourth distinct active client within window evicts oldest entry to stay bounded.
    assert backend.allow_rate_limited_request("10.0.0.4", 40.0) is True
    assert list(backend.request_counts) == ["10.0.0.2", "10.0.0.3", "10.0.0.4"]

    # After the 60s window expires, stale client entries are pruned automatically.
    assert backend.allow_rate_limited_request("10.0.0.5", 105.0) is True
    assert list(backend.request_counts) == ["10.0.0.5"]
    backend.request_counts.clear()

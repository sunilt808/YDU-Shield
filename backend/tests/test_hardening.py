from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import middleware
from app import app
from tests.test_api import valid_request  # noqa: F401


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.mark.parametrize("path", [
    "/api/v1/health?exact_income=1234567",
    "/api/v1/insights/public-benchmarks?x=1",
    "/api/v1/nope?x=1",
])
def test_get_with_query_string_is_rejected_without_echo(client, path):
    response = client.get(path)
    assert response.status_code == 400
    assert "1234567" not in response.text and "exact_income" not in response.text


def test_post_with_query_string_is_rejected(client):
    response = client.post("/api/v1/insights/benchmark?salary=900000", json=valid_request())
    assert response.status_code == 400
    assert "900000" not in response.text


def test_clean_requests_still_work(client):
    assert client.get("/api/v1/health").status_code == 200


def test_security_headers_present(client):
    response = client.get("/api/v1/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["cache-control"] == "no-store"
    rejected = client.get("/api/v1/health?a=1")
    assert rejected.headers["x-content-type-options"] == "nosniff"


class _Req:
    def __init__(self, xff, host="10.0.0.1"):
        self.headers = {"x-forwarded-for": xff} if xff is not None else {}
        self.client = type("C", (), {"host": host})()


def test_client_identity_ignores_xff_without_trusted_proxy(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    assert middleware.client_identity(_Req("6.6.6.6")) == "10.0.0.1"


def test_client_identity_uses_rightmost_trusted_hop(monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    # attacker prepends a spoofed entry; the proxy appended the real one last
    assert middleware.client_identity(_Req("1.1.1.1, 203.0.113.9")) == "203.0.113.9"
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    assert middleware.client_identity(_Req("1.1.1.1, 203.0.113.9, 10.9.9.9")) == "203.0.113.9"


def test_client_identity_falls_back_when_header_short_or_bad(monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "3")
    assert middleware.client_identity(_Req("1.1.1.1")) == "10.0.0.1"
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "abc")
    assert middleware.trusted_proxy_hops() == 0


def test_privacy_policy_matches_live_schema(client):
    from typing import get_args
    from schemas import CohortVector

    body = client.get("/api/v1/privacy/policy").json()["result"]
    for name, info in CohortVector.model_fields.items():
        assert body["accepted_fields"][name] == list(get_args(info.annotation))
    assert body["query_strings"].startswith("rejected")
    assert body["request_bodies_logged"] is False
    assert body["k_anonymity_min"] == 50
    assert any("IP" in item for item in body["limitations"])


def test_policy_rate_limit_reflects_constants(client):
    body = client.get("/api/v1/privacy/policy").json()["result"]
    assert body["rate_limit"]["requests"] == middleware.RATE_LIMIT_MAX_REQUESTS


def test_rate_limited_response_carries_security_headers(client, monkeypatch):
    middleware.request_counts.clear()
    monkeypatch.setattr(middleware, "allow_rate_limited_request", lambda _client, _now: False)
    limited = client.get("/api/v1/insights/public-benchmarks")
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "60"
    assert limited.headers["x-content-type-options"] == "nosniff"
    assert limited.headers["cache-control"] == "no-store"
    middleware.request_counts.clear()

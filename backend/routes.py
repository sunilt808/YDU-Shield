from __future__ import annotations

import threading
import time

from fastapi import APIRouter, HTTPException

from cohort import SyntheticCohort, engine
from ldp import estimate_marginals
from schemas import CohortVector, InsightRequest, LDPBatchRequest, response


router = APIRouter()
processed_request_ids: dict[str, float] = {}
request_ids_lock = threading.Lock()


@router.get("/api/v1/health")
def health() -> dict[str, object]:
    return {"status": "ready", "scope": "synthetic-cohort", "version": "2.0.0", "synthetic_profiles": engine.count}


def route_request(req: InsightRequest, expected_operation: str) -> tuple[SyntheticCohort, CohortVector]:
    if req.operation_id != expected_operation:
        raise HTTPException(status_code=400, detail="operation_id mismatch for this endpoint.")
    now = time.monotonic()
    request_id = str(req.request_id)
    with request_ids_lock:
        expired = [key for key, timestamp in processed_request_ids.items() if now - timestamp >= 3600]
        for key in expired:
            del processed_request_ids[key]
        if request_id in processed_request_ids:
            raise HTTPException(status_code=409, detail="Duplicate request_id.")
        processed_request_ids[request_id] = now
    return engine, req.derived_inputs


@router.post("/api/v1/insights/benchmark")
def benchmark(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "benchmark_comparison")
    return response(req.operation_id, req.request_id, cohort.benchmark(vector))


@router.post("/api/v1/insights/loan-eligibility")
def loan_eligibility(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "loan_eligibility")
    return response(req.operation_id, req.request_id, cohort.eligibility(vector))


@router.post("/api/v1/insights/rate-percentile")
def rate_percentile(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "rate_percentile")
    return response(req.operation_id, req.request_id, cohort.rate_percentile(vector))


@router.get("/api/v1/insights/public-benchmarks")
def public_benchmarks() -> dict[str, object]:
    return response("market_benchmarks_public", None, engine.public_rates())


@router.post("/api/v1/ldp/aggregate")
def ldp_aggregate(req: LDPBatchRequest) -> dict[str, object]:
    reports = [report.model_dump() for report in req.reports]
    result = estimate_marginals(reports, req.epsilon_total)
    return response("ldp_marginal_aggregate", None, result)

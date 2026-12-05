from __future__ import annotations

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from cohort import SyntheticCohort, SyntheticRecord, engine
from ldp import MAX_EPSILON, MIN_EPSILON, estimate_marginals
from middleware import (
    MAX_RATE_LIMIT_CLIENTS,
    RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_SECONDS,
    allow_rate_limited_request,
    configured_origins,
    logger,
    privacy_and_rate_limit,
    redact_validation_error,
    request_counts,
    request_counts_lock,
)
from routes import (
    benchmark,
    health,
    ldp_aggregate,
    privacy_policy,
    loan_eligibility,
    processed_request_ids,
    public_benchmarks,
    rate_percentile,
    request_ids_lock,
    route_request,
    router,
)
from schemas import CohortVector, InsightRequest, LDPBatchRequest, LDPReport, response


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine.load()
    app.state.cohort_engine = engine
    yield


is_production = os.getenv("ENV", "development").lower() == "production"
app = FastAPI(
    title="YDU-Shield API",
    description="Data-minimizing synthetic cohort computations.",
    version="2.0.0",
    docs_url=None if is_production else "/docs",
    redoc_url=None if is_production else "/redoc",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=configured_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.add_exception_handler(RequestValidationError, redact_validation_error)
app.middleware("http")(privacy_and_rate_limit)
app.include_router(router)


__all__ = [
    "CohortVector",
    "InsightRequest",
    "LDPBatchRequest",
    "LDPReport",
    "MAX_EPSILON",
    "MAX_RATE_LIMIT_CLIENTS",
    "MIN_EPSILON",
    "RATE_LIMIT_MAX_REQUESTS",
    "RATE_LIMIT_WINDOW_SECONDS",
    "SyntheticCohort",
    "SyntheticRecord",
    "allow_rate_limited_request",
    "app",
    "benchmark",
    "configured_origins",
    "engine",
    "estimate_marginals",
    "health",
    "privacy_policy",
    "is_production",
    "ldp_aggregate",
    "lifespan",
    "loan_eligibility",
    "logger",
    "privacy_and_rate_limit",
    "processed_request_ids",
    "public_benchmarks",
    "rate_percentile",
    "redact_validation_error",
    "request_counts",
    "request_counts_lock",
    "request_ids_lock",
    "response",
    "route_request",
    "router",
]

from __future__ import annotations

import bisect
import logging
import os
import random
import threading
import time
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from ldp import MAX_EPSILON, MIN_EPSILON, estimate_marginals


class CohortVector(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    income_band: Literal["0-5L", "5-10L", "10-20L", "20L+"]
    dti_bucket: Literal["low", "medium", "high"]
    credit_tier: Literal["unknown", "prime", "near-prime", "subprime"]
    city_tier: Literal["metro", "tier1", "tier2"]
    loan_purpose: Literal["home", "vehicle", "education", "personal", "business"]


class InsightRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: str = Field(min_length=1, max_length=64)
    schema_version: Literal["1.0"]
    request_id: UUID
    derived_inputs: CohortVector


class LDPReport(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    income_band: Literal["0-5L", "5-10L", "10-20L", "20L+"]
    dti_bucket: Literal["low", "medium", "high"]
    credit_tier: Literal["unknown", "prime", "near-prime", "subprime"]
    city_tier: Literal["metro", "tier1", "tier2"]
    loan_purpose: Literal["home", "vehicle", "education", "personal", "business"]


class LDPBatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"]
    epsilon_total: float = Field(ge=MIN_EPSILON, le=MAX_EPSILON)
    reports: list[LDPReport] = Field(min_length=50, max_length=500)


@dataclass(frozen=True)
class SyntheticRecord:
    vector: tuple[str, str, str, str, str]
    dti_ratio: float
    savings_rate: float
    annual_rate: float
    amount_lakhs: float
    eligible_lenders: tuple[str, ...]


class SyntheticCohort:
    income_bands = ("0-5L", "5-10L", "10-20L", "20L+")
    dti_buckets = ("low", "medium", "high")
    credit_tiers = ("prime", "near-prime", "subprime")
    city_tiers = ("metro", "tier1", "tier2")
    purposes = ("home", "vehicle", "education", "personal", "business")
    base_income = {"0-5L": 4.0, "5-10L": 14.0, "10-20L": 32.0, "20L+": 75.0}
    credit_multiplier = {"prime": 1.25, "near-prime": 0.75, "subprime": 0.35}
    purpose_multiplier = {"home": 1.4, "business": 1.1, "education": 0.85, "vehicle": 0.65, "personal": 0.5}
    lender_by_credit = {
        "prime": ("PSU Banks", "Private Banks", "NBFCs", "Digital Lenders"),
        "near-prime": ("Private Banks", "NBFCs", "Digital Lenders"),
        "subprime": ("NBFCs", "Digital Lenders"),
    }

    def __init__(self) -> None:
        self.records: list[SyntheticRecord] = []
        self.sorted_savings: list[float] = []
        self.sorted_rates: list[float] = []
        self.lookup: dict[int, dict[tuple[str, ...], list[SyntheticRecord]]] = {
            size: defaultdict(list) for size in (2, 3, 4, 5)
        }
        self.unknown_credit_lookup: dict[int, dict[tuple[str, ...], list[SyntheticRecord]]] = {
            size: defaultdict(list) for size in (2, 3, 4)
        }

    @property
    def count(self) -> int:
        return len(self.records)

    def load(self) -> None:
        self.records.clear()
        self.sorted_savings.clear()
        self.sorted_rates.clear()
        for index in self.lookup.values():
            index.clear()
        for index in self.unknown_credit_lookup.values():
            index.clear()
        seed = int(os.getenv("COHORT_SEED", "20261201"))
        randomizer = random.Random(seed)
        city_effect = {"metro": -2.0, "tier1": 0.0, "tier2": 2.5}
        city_rate = {"metro": -0.15, "tier1": 0.0, "tier2": 0.25}
        credit_rate = {"prime": 8.2, "near-prime": 10.2, "subprime": 13.2}
        dti_rate = {"low": -0.3, "medium": 0.4, "high": 1.4}
        income_rate = {"0-5L": 0.9, "5-10L": 0.4, "10-20L": 0.0, "20L+": -0.35}
        purpose_rate = {"home": -0.6, "education": -0.25, "vehicle": 0.3, "business": 0.75, "personal": 1.1}
        dti_range = {"low": (0.05, 0.29), "medium": (0.30, 0.49), "high": (0.50, 0.75)}

        for _ in range(50_000):
            income = randomizer.choice(self.income_bands)
            debt = randomizer.choice(self.dti_buckets)
            credit = randomizer.choice(self.credit_tiers)
            city = randomizer.choice(self.city_tiers)
            purpose = randomizer.choice(self.purposes)
            low, high = dti_range[debt]
            dti_value = randomizer.uniform(low, high)
            rate = (
                credit_rate[credit] + dti_rate[debt] + income_rate[income]
                + city_rate[city] + purpose_rate[purpose]
                + (dti_value - low) * 1.6 + randomizer.gauss(0, 0.22)
            )
            savings = min(80.0, max(0.0, randomizer.gauss(
                {"low": 30, "medium": 20, "high": 10}[debt] + city_effect[city], 9.5
            )))
            amount = max(
                0.5,
                self.base_income[income] * self.credit_multiplier[credit]
                * self.purpose_multiplier[purpose] * (1.15 - 0.5 * dti_value)
                * randomizer.uniform(0.75, 1.25),
            )
            vector = (income, debt, credit, city, purpose)
            row = SyntheticRecord(
                vector=vector,
                dti_ratio=dti_value,
                savings_rate=savings,
                annual_rate=rate,
                amount_lakhs=amount,
                eligible_lenders=self.lender_by_credit[credit],
            )
            self.records.append(row)
            for size in range(3, 6):
                self.lookup[size][vector[:size]].append(row)
            self.lookup[2][(debt, credit)].append(row)
            without_credit = (income, debt, city, purpose)
            for size in (2, 3, 4):
                self.unknown_credit_lookup[size][without_credit[:size]].append(row)

        self.sorted_savings = sorted(row.savings_rate for row in self.records)
        self.sorted_rates = sorted(row.annual_rate for row in self.records)

    def cohort(self, vector: CohortVector, k_min: int = 50) -> tuple[list[SyntheticRecord], str]:
        if k_min < 1:
            raise ValueError("k_min must be positive.")
        values = (
            vector.income_band,
            vector.dti_bucket,
            vector.credit_tier,
            vector.city_tier,
            vector.loan_purpose,
        )
        if vector.credit_tier == "unknown":
            without_credit = (vector.income_band, vector.dti_bucket, vector.city_tier, vector.loan_purpose)
            levels = (
                (4, "generalized_credit"),
                (3, "generalized_credit_purpose"),
                (2, "generalized_credit_city_purpose"),
            )
            for size, name in levels:
                rows = self.unknown_credit_lookup[size].get(without_credit[:size], [])
                if len(rows) >= k_min:
                    return rows, name
            raise RuntimeError(f"No credit-generalized cohort can satisfy k_min={k_min}.")
        levels = ((5, "full_5d"), (4, "generalized_purpose"),
                  (3, "generalized_city_purpose"), (2, "generalized_dti_credit"))
        for size, name in levels:
            key = values[1:3] if size == 2 else values[:size]
            rows = self.lookup[size].get(key, [])
            if len(rows) >= k_min:
                return rows, name
        if len(self.records) >= k_min:
            return self.records, "population_fallback"
        raise RuntimeError(f"No cohort can satisfy the requested k_min={k_min}.")

    def benchmark(self, vector: CohortVector) -> dict[str, object]:
        cohort, level = self.cohort(vector)
        credit_description = "credit tier generalized across tiers" if vector.credit_tier == "unknown" else f"{vector.credit_tier} credit"
        average = sum(row.savings_rate for row in cohort) / max(1, len(cohort))
        percentile = round(bisect.bisect_right(self.sorted_savings, average) / max(1, len(self.records)) * 100)
        if percentile >= 75:
            band, comparison = "top 25%", "above_benchmark"
        elif percentile >= 50:
            band, comparison = "top 50%", "above_benchmark"
        elif percentile >= 25:
            band, comparison = "bottom 50%", "at_benchmark"
        else:
            band, comparison = "bottom 25%", "below_benchmark"
        floor = int(average // 10 * 10)
        savings_band = f"{floor}–{floor + 10}%"
        return {
            "percentile_band": band,
            "benchmark_band": savings_band,
            "comparison": comparison,
            "cohort_size": len(cohort),
            "explanation": (
                f"The {vector.city_tier}/{vector.loan_purpose} cohort "
                f"({vector.income_band} income, {vector.dti_bucket} DTI, {credit_description}; "
                f"k={len(cohort):,}, {level}) has an average savings range of {savings_band}; "
                f"its reference standing is {band}."
            ),
        }

    def eligibility(self, vector: CohortVector) -> dict[str, object]:
        cohort, level = self.cohort(vector)
        counts: Counter[str] = Counter(lender for row in cohort for lender in row.eligible_lenders)
        lender_order = ("PSU Banks", "Private Banks", "NBFCs", "Digital Lenders")
        tiers = [name for name in lender_order if counts[name] >= len(cohort) * 0.5]
        if not tiers:
            tiers = [name for name in lender_order if counts[name] > 0]
        amounts = sorted(row.amount_lakhs for row in cohort)
        low = amounts[min(len(amounts) - 1, int(0.25 * (len(amounts) - 1)))]
        high = amounts[min(len(amounts) - 1, int(0.75 * (len(amounts) - 1)))]
        amount_band = f"₹{max(1, round(low))}L–₹{max(1, round(high))}L"
        products = {
            "home": ["Home Loan", "LAP"], "vehicle": ["Car Loan", "Two-Wheeler Loan"],
            "education": ["Education Loan", "Study Abroad Loan"],
            "personal": ["Personal Loan", "Top-Up Loan"], "business": ["Business Loan", "MSME Loan"],
        }
        return {
            "eligible_tiers": tiers,
            "max_amount_band": amount_band,
            "recommended_products": products[vector.loan_purpose],
            "explanation": f"Illustrative lender availability from {len(cohort):,} synthetic cohort records ({level}); verify terms directly with each lender.",
        }

    def rate_percentile(self, vector: CohortVector) -> dict[str, object]:
        cohort, level = self.cohort(vector)
        credit_description = "credit tier generalized across tiers" if vector.credit_tier == "unknown" else "credit category reflected in its base rate"
        base_rate = sum(row.annual_rate for row in cohort) / max(1, len(cohort))
        mean_dti = sum(row.dti_ratio for row in cohort) / max(1, len(cohort))
        numerator = sum((row.dti_ratio - mean_dti) * (row.annual_rate - base_rate) for row in cohort)
        denominator = sum((row.dti_ratio - mean_dti) ** 2 for row in cohort)
        dti_coefficient = numerator / denominator if denominator > 1e-12 else 0.0
        rank = bisect.bisect_right(self.sorted_rates, base_rate) / max(1, len(self.sorted_rates)) * 100
        percentile = f"top {round(100-rank)}% rate" if rank >= 50 else f"bottom {round(rank)}% rate"
        minimum_rate = min(row.annual_rate for row in cohort)
        maximum_rate = max(row.annual_rate for row in cohort)
        return {
            "base_rate": round(base_rate, 3),
            "mean_dti": round(mean_dti, 3),
            "dti_coefficient": round(dti_coefficient, 3),
            "minimum_rate": round(minimum_rate, 3),
            "maximum_rate": round(maximum_rate, 3),
            "percentile_band": percentile,
            "explanation": f"Synthetic cohort curve from {len(cohort):,} records ({level}); DTI is centered on the cohort mean and {credit_description}.",
        }

    def public_rates(self) -> dict[str, object]:
        prime = [row.annual_rate for row in self.records if row.vector[2] == "prime"]
        subprime = [row.annual_rate for row in self.records if row.vector[2] == "subprime"]
        average_savings = sum(row.savings_rate for row in self.records) / max(1, len(self.records))
        return {
            "total_profiles": self.count,
            "population_avg_savings": f"{average_savings:.1f}%",
            "prime_avg_rate": f"{sum(prime) / max(1, len(prime)):.2f}%",
            "subprime_avg_rate": f"{sum(subprime) / max(1, len(subprime)):.2f}%",
            "explanation": f"Aggregate indicators across {self.count:,} synthetic reference profiles; no personal fields are included.",
        }


RATE_LIMIT_WINDOW_SECONDS = 60.0
RATE_LIMIT_MAX_REQUESTS = 20
MAX_RATE_LIMIT_CLIENTS = 10_000

engine = SyntheticCohort()
request_counts: dict[str, list[float]] = {}
request_counts_lock = threading.Lock()
processed_request_ids: dict[str, float] = {}
request_ids_lock = threading.Lock()
logger = logging.getLogger("ydu_shield")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


def configured_origins() -> list[str]:
    configured = os.getenv("ALLOWED_ORIGINS")
    if configured is not None:
        return [origin.strip().rstrip("/") for origin in configured.split(",") if origin.strip()]
    if os.getenv("ENV", "development").lower() == "production":
        return []
    return ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine.load()
    app.state.cohort_engine = engine
    yield


is_production = os.getenv("ENV", "development").lower() == "production"
app = FastAPI(
    title="YDU-Shield API",
    description="Zero-trust synthetic cohort computations.",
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


@app.exception_handler(RequestValidationError)
async def redact_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    del request
    details = [
        {"loc": list(item.get("loc", ())), "type": item.get("type", "value_error"), "msg": "Invalid request."}
        for item in error.errors()
    ]
    return JSONResponse({"detail": details}, status_code=422)


def allow_rate_limited_request(client: str, now: float) -> bool:
    with request_counts_lock:
        while request_counts:
            oldest_client, oldest_stamps = next(iter(request_counts.items()))
            if not oldest_stamps or now - oldest_stamps[-1] >= RATE_LIMIT_WINDOW_SECONDS:
                del request_counts[oldest_client]
            else:
                break

        recent = [
            stamp
            for stamp in request_counts.get(client, ())
            if now - stamp < RATE_LIMIT_WINDOW_SECONDS
        ]
        if len(recent) >= RATE_LIMIT_MAX_REQUESTS:
            request_counts[client] = recent
            return False

        recent.append(now)
        request_counts.pop(client, None)
        while len(request_counts) >= MAX_RATE_LIMIT_CLIENTS:
            request_counts.pop(next(iter(request_counts)))
        request_counts[client] = recent
        return True


@app.middleware("http")
async def privacy_and_rate_limit(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and path != "/api/v1/health" and os.getenv("DISABLE_RATE_LIMIT") != "1":
        now = time.monotonic()
        client = request.client.host if request.client else "local"
        if not allow_rate_limited_request(client, now):
            return JSONResponse({"detail": "Rate limit exceeded. Try again shortly."}, status_code=429, headers={"Retry-After": "60"})
    started = time.perf_counter()
    response = await call_next(request)
    logger.info(
        "request method=%s path=%s status=%d latency_ms=%.1f",
        request.method,
        path,
        response.status_code,
        (time.perf_counter() - started) * 1000,
    )
    return response


@app.get("/api/v1/health")
def health() -> dict[str, object]:
    return {"status": "ready", "scope": "synthetic-cohort", "version": "2.0.0", "synthetic_profiles": engine.count}


def response(operation: str, request_id: UUID | None, result: dict[str, object]) -> dict[str, object]:
    body: dict[str, object] = {"status": "success", "operation_id": operation, "result": result}
    if request_id is not None:
        body["request_id"] = str(request_id)
    return body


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


@app.post("/api/v1/insights/benchmark")
def benchmark(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "benchmark_comparison")
    return response(req.operation_id, req.request_id, cohort.benchmark(vector))


@app.post("/api/v1/insights/loan-eligibility")
def loan_eligibility(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "loan_eligibility")
    return response(req.operation_id, req.request_id, cohort.eligibility(vector))


@app.post("/api/v1/insights/rate-percentile")
def rate_percentile(req: InsightRequest) -> dict[str, object]:
    cohort, vector = route_request(req, "rate_percentile")
    return response(req.operation_id, req.request_id, cohort.rate_percentile(vector))


@app.get("/api/v1/insights/public-benchmarks")
def public_benchmarks() -> dict[str, object]:
    return response("market_benchmarks_public", None, engine.public_rates())


@app.post("/api/v1/ldp/aggregate")
def ldp_aggregate(req: LDPBatchRequest) -> dict[str, object]:
    reports = [report.model_dump() for report in req.reports]
    result = estimate_marginals(reports, req.epsilon_total)
    return response("ldp_marginal_aggregate", None, result)

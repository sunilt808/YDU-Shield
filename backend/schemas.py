from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from ldp import MAX_EPSILON, MIN_EPSILON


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


def response(operation: str, request_id: UUID | None, result: dict[str, object]) -> dict[str, object]:
    body: dict[str, object] = {"status": "success", "operation_id": operation, "result": result}
    if request_id is not None:
        body["request_id"] = str(request_id)
    return body

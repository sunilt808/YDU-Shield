from __future__ import annotations

import logging
import os
import sys
import threading
import time

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


RATE_LIMIT_WINDOW_SECONDS = 60.0
RATE_LIMIT_MAX_REQUESTS = 45
MAX_RATE_LIMIT_CLIENTS = 10_000

request_counts: dict[str, list[float]] = {}
request_counts_lock = threading.Lock()
logger = logging.getLogger("ydu_shield")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


def configured_origins() -> list[str]:
    configured = os.getenv("ALLOWED_ORIGINS")
    if configured is not None:
        return [origin.strip().rstrip("/") for origin in configured.split(",") if origin.strip()]
    if os.getenv("ENV", "development").lower() == "production":
        return []
    return ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173"]


async def redact_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    del request
    details = [
        {"loc": list(item.get("loc", ())), "type": item.get("type", "value_error"), "msg": "Invalid request."}
        for item in error.errors()
    ]
    return JSONResponse({"detail": details}, status_code=422)


def allow_rate_limited_request(client: str, now: float) -> bool:
    app_module = sys.modules.get("app")
    max_clients = getattr(app_module, "MAX_RATE_LIMIT_CLIENTS", MAX_RATE_LIMIT_CLIENTS) if app_module else MAX_RATE_LIMIT_CLIENTS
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
        while len(request_counts) >= max_clients:
            request_counts.pop(next(iter(request_counts)))
        request_counts[client] = recent
        return True


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Cross-Origin-Resource-Policy": "same-site",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
}


def trusted_proxy_hops() -> int:
    """Number of reverse proxies we trust to append to X-Forwarded-For (0 = trust none)."""
    try:
        return max(0, min(5, int(os.getenv("TRUSTED_PROXY_HOPS", "0"))))
    except ValueError:
        return 0


def client_identity(request: Request) -> str:
    """Rate-limit key. Behind N trusted proxies the real client is the Nth entry from the right of
    X-Forwarded-For; entries to its left are attacker-controlled and ignored."""
    hops = trusted_proxy_hops()
    if hops:
        forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
        if len(forwarded) >= hops:
            return forwarded[-hops]
    return request.client.host if request.client else "local"


def reject_query_string(request: Request) -> JSONResponse | None:
    """The API contract has no query parameters. Anything in the query string is either a client bug
    or an attempt to smuggle profile values into URLs/logs, so fail closed without echoing it."""
    if request.url.path.startswith("/api/") and request.url.query:
        return JSONResponse({"detail": "Query parameters are not accepted by this API."}, status_code=400)
    return None


async def privacy_and_rate_limit(request: Request, call_next):
    path = request.url.path
    rejected = reject_query_string(request)
    if rejected is not None:
        for key, value in SECURITY_HEADERS.items():
            rejected.headers[key] = value
        logger.info("request method=%s path=%s status=400 reason=query_string", request.method, path)
        return rejected
    if path.startswith("/api/") and path != "/api/v1/health" and os.getenv("DISABLE_RATE_LIMIT") != "1":
        now = time.monotonic()
        client = client_identity(request)
        if not allow_rate_limited_request(client, now):
            limited = JSONResponse({"detail": "Rate limit exceeded. Try again shortly."}, status_code=429, headers={"Retry-After": "60"})
            for key, value in SECURITY_HEADERS.items():
                limited.headers.setdefault(key, value)
            return limited
    started = time.perf_counter()
    response = await call_next(request)
    for key, value in SECURITY_HEADERS.items():
        response.headers.setdefault(key, value)
    logger.info(
        "request method=%s path=%s status=%d latency_ms=%.1f",
        request.method,
        path,
        response.status_code,
        (time.perf_counter() - started) * 1000,
    )
    return response

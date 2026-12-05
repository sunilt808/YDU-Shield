from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


app = FastAPI(
    title="Morrow local reference service",
    docs_url=None,
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["Content-Type"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"state": "ready", "scope": "loopback"}


@app.get("/api/market-summary")
def market_summary() -> dict[str, object]:
    return {
        "label": "Illustrative reference set",
        "generated_from": "synthetic-only",
        "profiles": 12480,
        "typical_savings_rate": 18.6,
        "median_cash_buffer_months": 2.8,
        "categories": [
            {"name": "Essentials", "share": 51},
            {"name": "Future you", "share": 23},
            {"name": "Flexible", "share": 26},
        ],
        "notice": "Population-style figures are fabricated for this local demo.",
    }

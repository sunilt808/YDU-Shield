from __future__ import annotations

import math
from collections import Counter
from collections.abc import Mapping, Sequence


DOMAINS: dict[str, tuple[str, ...]] = {
    "income_band": ("0-5L", "5-10L", "10-20L", "20L+"),
    "dti_bucket": ("low", "medium", "high"),
    "credit_tier": ("unknown", "prime", "near-prime", "subprime"),
    "city_tier": ("metro", "tier1", "tier2"),
    "loan_purpose": ("home", "vehicle", "education", "personal", "business"),
}
MIN_REPORTS = 50
MAX_REPORTS = 500
MIN_EPSILON = 0.1
MAX_EPSILON = 5.0
CONFIDENCE_Z = 1.96
RANDOM_UINT32_RANGE = 2**32


def estimate_marginals(
    reports: Sequence[Mapping[str, str]],
    epsilon_total: float,
    *,
    min_reports: int = MIN_REPORTS,
) -> dict[str, object]:
    if not math.isfinite(epsilon_total) or not MIN_EPSILON <= epsilon_total <= MAX_EPSILON:
        raise ValueError(f"epsilon_total must be between {MIN_EPSILON} and {MAX_EPSILON}.")
    if min_reports < 1 or min_reports > MAX_REPORTS:
        raise ValueError(f"min_reports must be between 1 and {MAX_REPORTS}.")
    if not min_reports <= len(reports) <= MAX_REPORTS:
        raise ValueError(f"report count must be between {min_reports} and {MAX_REPORTS}.")

    fields = set(DOMAINS)
    for report in reports:
        if set(report) != fields:
            raise ValueError("Each report must contain exactly the five supported cohort fields.")
        if any(report[field] not in values for field, values in DOMAINS.items()):
            raise ValueError("Each report must contain only supported cohort categories.")

    epsilon_per_field = epsilon_total / len(DOMAINS)
    exp_epsilon = math.exp(epsilon_per_field)
    report_count = len(reports)
    field_observations: list[tuple[str, tuple[str, ...], float, float, float, Counter[str]]] = []
    any_zero_or_all_observed = False

    for field, values in DOMAINS.items():
        category_count = len(values)
        denominator = exp_epsilon + category_count - 1
        ideal_truthful_probability = exp_epsilon / denominator
        truthful_probability = max(
            0,
            math.floor(ideal_truthful_probability * RANDOM_UINT32_RANGE) - 1,
        ) / RANDOM_UINT32_RANGE
        alternative_probability = (1 - truthful_probability) / (category_count - 1)
        channel_gap = truthful_probability - alternative_probability
        counts = Counter(report[field] for report in reports)
        if any(counts[value] == 0 or counts[value] == report_count for value in values):
            any_zero_or_all_observed = True
        field_observations.append(
            (field, values, truthful_probability, alternative_probability, channel_gap, counts)
        )

    reliable = report_count >= 200 and not any_zero_or_all_observed
    any_clipped = False
    marginals: dict[str, object] = {}

    for field, values, truthful_probability, alternative_probability, channel_gap, counts in field_observations:
        raw_counts = {
            value: (counts[value] - report_count * alternative_probability) / channel_gap
            for value in values
        }
        if any(raw < 0.0 or raw > float(report_count) for raw in raw_counts.values()):
            any_clipped = True
        clipped_counts = {
            value: min(float(report_count), max(0.0, raw_counts[value]))
            for value in values
        }
        clipped_total = sum(clipped_counts.values())
        scale = (report_count / clipped_total) if clipped_total > 0 else 0.0
        estimates: dict[str, dict[str, object]] = {}

        for value in values:
            observed = counts[value]
            observed_rate = observed / report_count
            estimated_count = min(float(report_count), max(0.0, clipped_counts[value] * scale))
            standard_error = math.sqrt(
                report_count * observed_rate * (1 - observed_rate)
            ) / channel_gap
            estimates[value] = {
                "observed_count": observed,
                "estimated_count": estimated_count,
                "estimated_proportion": estimated_count / report_count,
                "standard_error": standard_error,
                "confidence_interval_95": (
                    [
                        estimated_count - CONFIDENCE_Z * standard_error,
                        estimated_count + CONFIDENCE_Z * standard_error,
                    ]
                    if reliable
                    else None
                ),
            }

        marginals[field] = {
            "categories": estimates,
            "truthful_probability": truthful_probability,
            "alternative_probability": alternative_probability,
        }

    return {
        "estimator": "unbiased_kary_randomized_response_marginal_counts",
        "epsilon_total": epsilon_total,
        "epsilon_per_field": epsilon_per_field,
        "composition": "five independent fields; pure epsilon composes additively",
        "uncertainty_method": "normal approximation with plug-in standard error; intervals are not clipped; estimates are clipped to the valid range",
        "report_count": report_count,
        "clipped": any_clipped,
        "reliable": reliable,
        "marginals": marginals,
        "limitations": [
            "epsilon_total is supplied by the collector and the server cannot verify client randomization",
            "estimates and confidence intervals are noisy finite-sample estimates; do not treat them as exact counts",
            "epsilon applies to one report; repeated reports require composition accounting at the client",
        ],
    }

from itertools import product

import pytest

from app import CohortVector, SyntheticCohort


@pytest.fixture(scope="module")
def cohort() -> SyntheticCohort:
    value = SyntheticCohort()
    value.load()
    return value


def test_seeded_dataset_has_expected_size(cohort: SyntheticCohort) -> None:
    assert cohort.count == 50_000


def test_all_540_vectors_meet_k_floor_and_have_dti_slopes(cohort: SyntheticCohort) -> None:
    for fields in product(
        cohort.income_bands,
        cohort.dti_buckets,
        cohort.credit_tiers,
        cohort.city_tiers,
        cohort.purposes,
    ):
        vector = CohortVector(
            income_band=fields[0],
            dti_bucket=fields[1],
            credit_tier=fields[2],
            city_tier=fields[3],
            loan_purpose=fields[4],
        )
        records, _ = cohort.cohort(vector)
        rate = cohort.rate_percentile(vector)
        assert len(records) >= 50
        assert rate["dti_coefficient"] != 0


@pytest.mark.parametrize(
    ("field", "changed"),
    [("city_tier", "tier2"), ("loan_purpose", "business")],
)
def test_city_and_purpose_affect_exact_cohort_rates(
    cohort: SyntheticCohort, field: str, changed: str
) -> None:
    vector = CohortVector(
        income_band="5-10L",
        dti_bucket="medium",
        credit_tier="prime",
        city_tier="metro",
        loan_purpose="home",
    )
    changed_vector = vector.model_copy(update={field: changed})
    assert cohort.rate_percentile(vector)["base_rate"] != cohort.rate_percentile(changed_vector)["base_rate"]


def test_eligibility_is_computed_from_matching_cohort(cohort: SyntheticCohort) -> None:
    vector = CohortVector(
        income_band="10-20L",
        dti_bucket="low",
        credit_tier="prime",
        city_tier="metro",
        loan_purpose="home",
    )
    result = cohort.eligibility(vector)
    assert result["eligible_tiers"]
    assert result["max_amount_band"].startswith("₹")
    assert "synthetic cohort records" in result["explanation"]


def test_generalization_reaches_the_requested_k_floor(cohort: SyntheticCohort) -> None:
    vector = CohortVector(
        income_band="5-10L",
        dti_bucket="medium",
        credit_tier="prime",
        city_tier="metro",
        loan_purpose="home",
    )
    records, level = cohort.cohort(vector, k_min=1_000)
    assert len(records) >= 1_000
    assert level != "full_5d"


def test_impossible_k_floor_fails_explicitly(cohort: SyntheticCohort) -> None:
    vector = CohortVector(
        income_band="5-10L",
        dti_bucket="medium",
        credit_tier="prime",
        city_tier="metro",
        loan_purpose="home",
    )
    with pytest.raises(RuntimeError, match="No cohort can satisfy"):
        cohort.cohort(vector, k_min=cohort.count + 1)

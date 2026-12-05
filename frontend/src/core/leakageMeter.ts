import type { CohortVector } from './minimizer'

type Interval = { start: number; end: number }
type ProfileConstraints = {
  income: Interval
  dti: Interval
  utilization: Interval
  city: Interval
  purpose: Interval
}

const PROFILE_DOMAIN: ProfileConstraints = {
  income: { start: 0, end: 100 },
  dti: { start: 0, end: 200 },
  utilization: { start: 0, end: 300 },
  city: { start: 0, end: 3 },
  purpose: { start: 0, end: 5 },
}

const INCOME_INTERVALS: Record<CohortVector['income_band'], Interval> = {
  '0-5L': { start: 0, end: 5 },
  '5-10L': { start: 5, end: 10 },
  '10-20L': { start: 10, end: 20 },
  '20L+': { start: 20, end: 100 },
}
const DTI_INTERVALS: Record<CohortVector['dti_bucket'], Interval> = {
  low: { start: 0, end: 30 },
  medium: { start: 30, end: 50 },
  high: { start: 50, end: 200 },
}
const UTILIZATION_INTERVALS: Record<CohortVector['credit_tier'], Interval> = {
  prime: { start: 0, end: 30 },
  'near-prime': { start: 30, end: 60 },
  subprime: { start: 60, end: 300 },
}
const CITY_INDEX: Record<CohortVector['city_tier'], number> = { metro: 0, tier1: 1, tier2: 2 }
const PURPOSE_INDEX: Record<CohortVector['loan_purpose'], number> = {
  home: 0, vehicle: 1, education: 2, personal: 3, business: 4,
}

export const INITIAL_ENTROPY_BITS = Number(Math.log2(
  (PROFILE_DOMAIN.income.end - PROFILE_DOMAIN.income.start)
  * (PROFILE_DOMAIN.dti.end - PROFILE_DOMAIN.dti.start)
  * (PROFILE_DOMAIN.utilization.end - PROFILE_DOMAIN.utilization.start)
  * (PROFILE_DOMAIN.city.end - PROFILE_DOMAIN.city.start)
  * (PROFILE_DOMAIN.purpose.end - PROFILE_DOMAIN.purpose.start),
).toFixed(2))
export const MINIMUM_ENTROPY_BITS = 6

let constraints: ProfileConstraints = structuredClone(PROFILE_DOMAIN)
let emittedVectors = new Set<string>()

function keyOf(vector: CohortVector): string {
  return [vector.income_band, vector.dti_bucket, vector.credit_tier, vector.city_tier, vector.loan_purpose].join('|')
}

function intervalsFor(vector: CohortVector): ProfileConstraints {
  const city = CITY_INDEX[vector.city_tier]
  const purpose = PURPOSE_INDEX[vector.loan_purpose]
  return {
    income: INCOME_INTERVALS[vector.income_band],
    dti: DTI_INTERVALS[vector.dti_bucket],
    utilization: UTILIZATION_INTERVALS[vector.credit_tier],
    city: { start: city, end: city + 1 },
    purpose: { start: purpose, end: purpose + 1 },
  }
}

function intersect(left: ProfileConstraints, right: ProfileConstraints): ProfileConstraints {
  return Object.fromEntries(
    (Object.keys(left) as Array<keyof ProfileConstraints>).map((key) => [
      key,
      { start: Math.max(left[key].start, right[key].start), end: Math.min(left[key].end, right[key].end) },
    ]),
  ) as ProfileConstraints
}

function supportSize(value: ProfileConstraints): number {
  return Object.values(value).reduce((size, interval) => size * Math.max(0, interval.end - interval.start), 1)
}

function entropyBits(value: ProfileConstraints): number {
  const count = supportSize(value)
  return count > 0 ? Math.log2(count) : 0
}

function candidateConstraints(candidate: CohortVector): ProfileConstraints {
  return intersect(constraints, intervalsFor(candidate))
}

export function projectRemainingEntropyBits(candidate: CohortVector): number {
  if (emittedVectors.has(keyOf(candidate))) return getLeakageSnapshot().remainingEntropyBits
  return Number(entropyBits(candidateConstraints(candidate)).toFixed(2))
}

export function recordCohortEmission(candidate: CohortVector): number {
  const key = keyOf(candidate)
  if (!emittedVectors.has(key)) {
    constraints = candidateConstraints(candidate)
    emittedVectors.add(key)
  }
  return getLeakageSnapshot().remainingEntropyBits
}

export function getLeakageSnapshot() {
  const remaining = Number(entropyBits(constraints).toFixed(2))
  return {
    initialEntropyBits: INITIAL_ENTROPY_BITS,
    remainingEntropyBits: remaining,
    leakedBits: Number((INITIAL_ENTROPY_BITS - remaining).toFixed(2)),
    uniqueVectorsEmitted: emittedVectors.size,
    boundaryTransitions: Math.max(0, emittedVectors.size - 1),
    budgetThresholdBits: MINIMUM_ENTROPY_BITS,
    budgetExhausted: remaining < MINIMUM_ENTROPY_BITS,
  }
}

export function resetLeakageBudget() {
  constraints = structuredClone(PROFILE_DOMAIN)
  emittedVectors = new Set<string>()
  return getLeakageSnapshot()
}

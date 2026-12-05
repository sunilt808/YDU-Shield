import type { CohortVector } from './minimizer'

export const LDP_RELEASE_EPSILON = 1
export const LDP_EPSILON_BUDGET = 4

const FIELD_DOMAINS: { [K in keyof CohortVector]: readonly CohortVector[K][] } = {
  income_band: ['0-5L', '5-10L', '10-20L', '20L+'],
  dti_bucket: ['low', 'medium', 'high'],
  credit_tier: ['unknown', 'prime', 'near-prime', 'subprime'],
  city_tier: ['metro', 'tier1', 'tier2'],
  loan_purpose: ['home', 'vehicle', 'education', 'personal', 'business'],
}

const UINT32_RANGE = 0x1_0000_0000

function randomUint32(): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error('Secure randomness is unavailable; local randomization cannot continue.')
  const sample = new Uint32Array(1)
  globalThis.crypto.getRandomValues(sample)
  return sample[0]
}

export function randomIndex(length: number): number {
  const limit = UINT32_RANGE - (UINT32_RANGE % length)
  let value = randomUint32()
  while (value >= limit) value = randomUint32()
  return value % length
}

function randomizeCategory<T extends string>(value: T, domain: readonly T[], epsilon: number): T {
  const sourceIndex = domain.indexOf(value)
  if (sourceIndex === -1) {
    throw new RangeError(`Unsupported cohort category '${value}' for local randomized response.`)
  }
  const expEpsilon = Math.exp(epsilon)
  const idealProbability = expEpsilon / (expEpsilon + domain.length - 1)
  const threshold = Math.max(0, Math.floor(idealProbability * UINT32_RANGE) - 1)
  if (randomUint32() < threshold) return value

  const alternativeIndex = randomIndex(domain.length - 1)
  return domain[alternativeIndex < sourceIndex ? alternativeIndex : alternativeIndex + 1]
}

export const LDP_FIELD_NAMES = Object.keys(FIELD_DOMAINS) as Array<keyof CohortVector>

/** Randomize a single field. Exposed so releases can be memoized per (field, true value). */
export function randomizeField<K extends keyof CohortVector>(field: K, value: CohortVector[K], epsilonPerField: number): CohortVector[K] {
  return randomizeCategory(value as string, FIELD_DOMAINS[field] as readonly string[], epsilonPerField) as CohortVector[K]
}

export function randomizeCohortVector(vector: CohortVector, epsilonTotal = LDP_RELEASE_EPSILON): CohortVector {
  if (!Number.isFinite(epsilonTotal) || epsilonTotal <= 0 || epsilonTotal > LDP_EPSILON_BUDGET) {
    throw new RangeError(`epsilonTotal must be positive and no greater than ${LDP_EPSILON_BUDGET}.`)
  }
  const epsilonPerField = epsilonTotal / Object.keys(FIELD_DOMAINS).length
  return {
    income_band: randomizeCategory(vector.income_band, FIELD_DOMAINS.income_band, epsilonPerField),
    dti_bucket: randomizeCategory(vector.dti_bucket, FIELD_DOMAINS.dti_bucket, epsilonPerField),
    credit_tier: randomizeCategory(vector.credit_tier, FIELD_DOMAINS.credit_tier, epsilonPerField),
    city_tier: randomizeCategory(vector.city_tier, FIELD_DOMAINS.city_tier, epsilonPerField),
    loan_purpose: randomizeCategory(vector.loan_purpose, FIELD_DOMAINS.loan_purpose, epsilonPerField),
  }
}

export function randomCohortVector(): CohortVector {
  return {
    income_band: FIELD_DOMAINS.income_band[randomIndex(FIELD_DOMAINS.income_band.length)],
    dti_bucket: FIELD_DOMAINS.dti_bucket[randomIndex(FIELD_DOMAINS.dti_bucket.length)],
    credit_tier: FIELD_DOMAINS.credit_tier[randomIndex(FIELD_DOMAINS.credit_tier.length)],
    city_tier: FIELD_DOMAINS.city_tier[randomIndex(FIELD_DOMAINS.city_tier.length)],
    loan_purpose: FIELD_DOMAINS.loan_purpose[randomIndex(FIELD_DOMAINS.loan_purpose.length)],
  }
}

export function generateSyntheticLdpReports(reportCount: number, epsilonTotal: number): CohortVector[] {
  if (!Number.isInteger(reportCount) || reportCount < 50 || reportCount > 500) {
    throw new RangeError('Synthetic LDP reports must number between 50 and 500.')
  }
  if (!Number.isFinite(epsilonTotal) || epsilonTotal <= 0 || epsilonTotal > LDP_EPSILON_BUDGET) {
    throw new RangeError(`epsilonTotal must be positive and no greater than ${LDP_EPSILON_BUDGET}.`)
  }
  return Array.from({ length: reportCount }, () => randomizeCohortVector(randomCohortVector(), epsilonTotal))
}

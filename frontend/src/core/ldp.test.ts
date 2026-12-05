import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LDP_EPSILON_BUDGET, randomizeCohortVector } from './ldp'
import type { CohortVector } from './minimizer'
import { getEpsilonSpent, reserveEpsilon, resetEpsilonBudget } from '../storage/epsilonBudget'
import { EgressDenied, validateLdpAggregate } from './egress'

const vector: CohortVector = {
  income_band: '10-20L',
  dti_bucket: 'medium',
  credit_tier: 'near-prime',
  city_tier: 'tier1',
  loan_purpose: 'education',
}

describe('local randomized response and epsilon accounting', () => {
  beforeEach(async () => {
    await resetEpsilonBudget()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns only valid categories in the exact cohort schema including unknown credit tier', () => {
    const randomized = randomizeCohortVector(vector)

    expect(Object.keys(randomized).sort()).toEqual(Object.keys(vector).sort())
    expect(['0-5L', '5-10L', '10-20L', '20L+']).toContain(randomized.income_band)
    expect(['low', 'medium', 'high']).toContain(randomized.dti_bucket)
    expect(['prime', 'near-prime', 'subprime', 'unknown']).toContain(randomized.credit_tier)
    expect(['metro', 'tier1', 'tier2']).toContain(randomized.city_tier)
    expect(['home', 'vehicle', 'education', 'personal', 'business']).toContain(randomized.loan_purpose)
  })

  it('deterministically selects truthful and alternative categories across threshold boundaries', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues')
    spy.mockImplementation((array) => {
      ;(array as Uint32Array)[0] = 0
      return array
    })
    expect(randomizeCohortVector(vector, 1)).toEqual(vector)

    let calls = 0
    spy.mockImplementation((array) => {
      // First draw per field >= threshold forces non-truthful branch; second draw 0 picks first alternative.
      ;(array as Uint32Array)[0] = calls % 2 === 0 ? 0xffff_ffff : 0
      calls += 1
      return array
    })
    expect(randomizeCohortVector(vector, 1)).toEqual({
      income_band: '0-5L',
      dti_bucket: 'low',
      credit_tier: 'unknown',
      city_tier: 'metro',
      loan_purpose: 'home',
    })
  })

  it('fails closed when a cohort vector contains an unsupported category', () => {
    expect(() =>
      randomizeCohortVector({ ...vector, credit_tier: 'invalid' as CohortVector['credit_tier'] }),
    ).toThrow('Unsupported cohort category')
  })

  it('composes reserved releases and rejects a reservation beyond the local budget', async () => {
    await reserveEpsilon(1)
    await reserveEpsilon(2)
    expect(await getEpsilonSpent()).toBe(3)

    await expect(reserveEpsilon(1.01)).rejects.toThrow('budget exhausted')
    expect(await getEpsilonSpent()).toBe(3)
  })

  it('serializes simultaneous reservations so their composed total stays bounded', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: LDP_EPSILON_BUDGET + 1 }, () => reserveEpsilon(1)),
    )

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(LDP_EPSILON_BUDGET)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect(await getEpsilonSpent()).toBe(LDP_EPSILON_BUDGET)
  })

  it('accepts only bounded batches of exact five-field randomized reports', () => {
    const request = {
      schema_version: '1.0',
      epsilon_total: 1,
      reports: Array.from({ length: 50 }, () => vector),
    }

    expect(() => validateLdpAggregate(request)).not.toThrow()
    expect(() => validateLdpAggregate({ ...request, exact_income: 85_000 })).toThrow(EgressDenied)
    expect(() => validateLdpAggregate({ ...request, reports: request.reports.slice(0, 49) })).toThrow(EgressDenied)
  })
})

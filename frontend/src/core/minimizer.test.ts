import { describe, expect, it } from 'vitest'
import { buildCohortVector, getTransformLog } from './minimizer'
import { SAMPLE_PROFILE } from './model'

describe('5-field minimizer', () => {
  it('derives expected buckets and never infers credit tier from liquid savings', () => {
    const vector = buildCohortVector({
      monthlyIncome: 30_000,
      monthlySpending: 25_000,
      liquidSavings: 900_000,
      region: 'tier2',
      goal: 'education',
    })
    expect(vector).toEqual({
      income_band: '0-5L',
      dti_bucket: 'low',
      credit_tier: 'unknown',
      city_tier: 'tier2',
      loan_purpose: 'education',
    })
  })

  it('covers income bands, DTI ratios, and credit utilization thresholds', () => {
    expect(buildCohortVector({ monthlyIncome: 50_000, monthlyDebt: 20_000, creditCeiling: 100_000, creditOutstanding: 40_000 })).toMatchObject({
      income_band: '5-10L',
      dti_bucket: 'medium',
      credit_tier: 'near-prime',
    })
    expect(buildCohortVector({ monthlyIncome: 200_000, monthlyDebt: 120_000, creditCeiling: 100_000, creditOutstanding: 75_000 })).toMatchObject({
      income_band: '20L+',
      dti_bucket: 'high',
      credit_tier: 'subprime',
    })
  })

  it('builds a complete 5-row transform log matching raw and derived representations', () => {
    const vector = buildCohortVector(SAMPLE_PROFILE)
    const log = getTransformLog(SAMPLE_PROFILE, vector)
    expect(log).toHaveLength(5)
    expect(log.map((row) => row.derivedField)).toEqual(['income_band', 'dti_bucket', 'credit_tier', 'city_tier', 'loan_purpose'])
  })
})

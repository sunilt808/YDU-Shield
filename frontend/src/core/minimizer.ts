import type { FinanceProfile } from './model'

export type CohortVector = {
  income_band: '0-5L' | '5-10L' | '10-20L' | '20L+'
  dti_bucket: 'low' | 'medium' | 'high'
  credit_tier: 'unknown' | 'prime' | 'near-prime' | 'subprime'
  city_tier: 'metro' | 'tier1' | 'tier2'
  loan_purpose: 'home' | 'vehicle' | 'education' | 'personal' | 'business'
}

export type TransformRecord = {
  rawField: string
  rawValue: string
  derivedField: keyof CohortVector
  derivedValue: string
  technique: string
}

const money = (value: number) => `₹${(Number.isFinite(value) ? value : 0).toLocaleString('en-IN')}`

export function buildCohortVector(profile: FinanceProfile): CohortVector {
  const income = Number.isFinite(profile.monthlyIncome) ? profile.monthlyIncome ?? 0 : 0
  const expenses = Number.isFinite(profile.monthlySpending) ? profile.monthlySpending ?? 0 : 0
  const hasEmi = Number.isFinite(profile.monthlyDebt)
  const emi = hasEmi ? profile.monthlyDebt ?? 0 : 0
  const outstanding = Number.isFinite(profile.creditOutstanding) ? profile.creditOutstanding ?? 0 : 0
  const limit = Number.isFinite(profile.creditCeiling) ? profile.creditCeiling ?? 0 : 0
  const annualIncome = income * 12
  const dti = income > 0 ? ((hasEmi ? emi : expenses * 0.3) / income) * 100 : 100
  const hasUtilization = Number.isFinite(profile.creditOutstanding) && Number.isFinite(profile.creditCeiling) && limit > 0
  const utilization = hasUtilization ? (Math.max(0, outstanding) / limit) * 100 : null
  return {
    income_band: annualIncome < 500_000 ? '0-5L' : annualIncome < 1_000_000 ? '5-10L' : annualIncome < 2_000_000 ? '10-20L' : '20L+',
    dti_bucket: dti < 30 ? 'low' : dti < 50 ? 'medium' : 'high',
    credit_tier: utilization === null ? 'unknown' : utilization < 30 ? 'prime' : utilization < 60 ? 'near-prime' : 'subprime',
    city_tier: profile.region ?? 'tier1',
    loan_purpose: profile.goal ?? 'personal',
  }
}

export function getTransformLog(profile: FinanceProfile, vector: CohortVector): TransformRecord[] {
  const hasUtilization = Number.isFinite(profile.creditOutstanding) &&
    Number.isFinite(profile.creditCeiling) && (profile.creditCeiling ?? 0) > 0
  return [
    { rawField: 'exact_income', rawValue: `${money(profile.monthlyIncome ?? 0)}/mo`, derivedField: 'income_band', derivedValue: vector.income_band, technique: 'Annual bucketing (0-5L / 5-10L / 10-20L / 20L+)' },
    { rawField: 'loan_emi / expenses', rawValue: `${money(profile.monthlyDebt ?? 0)} / ${money(profile.monthlySpending ?? 0)}`, derivedField: 'dti_bucket', derivedValue: vector.dti_bucket, technique: 'DTI % → low (<30%) / medium (30–50%) / high (>50%)' },
    { rawField: 'credit_outstanding / credit_limit', rawValue: hasUtilization ? `${money(profile.creditOutstanding ?? 0)} / ${money(profile.creditCeiling ?? 0)}` : 'Unavailable', derivedField: 'credit_tier', derivedValue: vector.credit_tier, technique: 'Outstanding ÷ limit → utilization category; unknown if unavailable' },
    { rawField: 'city_tier', rawValue: vector.city_tier, derivedField: 'city_tier', derivedValue: vector.city_tier, technique: 'Already a broad preference category' },
    { rawField: 'loan_purpose', rawValue: vector.loan_purpose, derivedField: 'loan_purpose', derivedValue: vector.loan_purpose, technique: 'Already a broad purpose category' },
  ]
}

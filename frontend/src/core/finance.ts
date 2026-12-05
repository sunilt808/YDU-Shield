import type { FinanceProfile, InsightResult } from './model'
import type { CohortVector } from './minimizer'

const money = (amount: number) => `₹${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('en-IN')}`
const finite = (value: number | undefined) => Number.isFinite(value) ? value ?? 0 : 0

function computeNewRegimeTax(taxable: number): number {
  if (!Number.isFinite(taxable) || taxable <= 700_000) return 0
  const slabTax = taxable <= 900_000 ? 15_000 + (taxable - 600_000) * 0.1
    : taxable <= 1_200_000 ? 45_000 + (taxable - 900_000) * 0.15
      : taxable <= 1_500_000 ? 90_000 + (taxable - 1_200_000) * 0.2
        : 150_000 + (taxable - 1_500_000) * 0.3
  return Math.min(slabTax, taxable - 700_000)
}

export function calculateInsight(key: string, profile: FinanceProfile): InsightResult {
  const income = finite(profile.monthlyIncome)
  const expenses = finite(profile.monthlySpending)
  const balance = finite(profile.liquidSavings)
  const emi = finite(profile.monthlyDebt)
  const limit = finite(profile.creditCeiling)
  const surplus = income - expenses
  const currency = (operationId: string, title: string, value: string, caption: string, fields: string[], rationale: string, details: Record<string, string>): InsightResult =>
    ({ operationId, title, value, caption, fields, rationale, details })

  if (key === 'monthly_budget') {
    const rate = income > 0 ? `${(surplus / income * 100).toFixed(1)}%` : '0.0% (no income)'
    return currency(key, surplus < 0 ? 'Monthly Deficit' : 'Monthly Surplus', money(surplus), income > 0 ? 'After your usual expenses' : 'Enter a positive income to calculate a budget', ['exact_income', 'exact_expenses'], 'Computed from exact income and expenses inside an isolated local Web Worker.', { Income: money(income), Expenses: money(expenses), 'Savings rate': rate })
  }
  if (key === 'savings_rate') {
    const rate = income > 0 ? surplus / income * 100 : 0
    return currency(key, 'Savings Rate', `${rate.toFixed(1)}%`, rate >= 20 ? 'Above the illustrative 20% reference' : 'Share of income left after expenses', ['exact_income', 'exact_expenses'], 'Calculated locally from exact values; neither input is transmitted.', { Monthly: money(surplus), Annual: money(surplus * 12), Target: '≥20%' })
  }
  if (key === 'dti_calculation') {
    const ratio = income > 0 ? Math.max(0, emi) / income * 100 : 0
    return currency(key, 'Debt-to-Income Ratio', `${ratio.toFixed(1)}%`, ratio < 30 ? 'Healthy — below the illustrative 30% threshold' : ratio < 50 ? 'Moderate — review additional borrowing' : 'High — reduce debt before new credit', ['exact_income', 'loan_emi'], 'Exact EMI and income values stay in the local worker.', { EMI: money(emi), Income: money(income), 'Comfort band': '<30%' })
  }
  if (key === 'tax_estimate') {
    const taxable = Math.max(0, income * 12 - 75_000 - Math.max(0, finite(profile.deductions)))
    const baseTax = computeNewRegimeTax(taxable)
    const total = baseTax * 1.04
    return currency(key, 'Tax Estimate', money(total), 'Illustrative FY2024-25 new-regime estimate including 4% cess; not tax advice', ['exact_income', 'deductions'], 'Annual estimate computed locally using illustrative new-regime slabs.', { Taxable: money(taxable), 'Base tax': money(baseTax), Cess: money(total - baseTax), Regime: 'New FY2024-25' })
  }
  const utilization = limit > 0 ? Math.max(0, balance) / limit * 100 : 0
  return currency('utilization_check', 'Credit Utilization', `${utilization.toFixed(1)}%`, utilization < 30 ? 'Prime tier — below the illustrative 30% target' : utilization < 60 ? 'Near-prime — aim below 30%' : 'High — consider paying down the balance', ['exact_balance', 'credit_limit'], 'Exact balance and credit limit are used in your browser and are never sent.', { Balance: money(balance), Limit: money(limit), Available: money(limit - balance), Target: '<30%' })
}

export function makeCoarsePreview(profile: FinanceProfile): CohortVector {
  const annualIncome = finite(profile.monthlyIncome) * 12
  const income = finite(profile.monthlyIncome)
  const dti = income > 0 ? finite(profile.monthlyDebt) / income : 1
  const limit = finite(profile.creditCeiling)
  const utilization = limit > 0 ? finite(profile.liquidSavings) / limit : 1
  return {
    income_band: annualIncome < 500_000 ? '0-5L' : annualIncome < 1_000_000 ? '5-10L' : annualIncome < 2_000_000 ? '10-20L' : '20L+',
    dti_bucket: dti < 0.3 ? 'low' : dti < 0.5 ? 'medium' : 'high',
    credit_tier: utilization < 0.3 ? 'prime' : utilization < 0.6 ? 'near-prime' : 'subprime',
    city_tier: profile.region ?? 'tier1',
    loan_purpose: profile.goal ?? 'personal',
  }
}

export function formatMoney(value: number): string {
  return money(value)
}

export function reconstructRate(
  profile: FinanceProfile,
  curve: { base_rate: number; dti_coefficient: number; tier_adjustment: number },
): number {
  const income = finite(profile.monthlyIncome)
  const dti = income > 0 ? finite(profile.monthlyDebt) / income : 0.5
  return Math.max(4, curve.base_rate + dti * curve.dti_coefficient + curve.tier_adjustment)
}

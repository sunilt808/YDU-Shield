import type { FinanceProfile, InsightResult } from './model'

const money = (amount: number) => `₹${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('en-IN')}`
const finite = (value: number | undefined) => Number.isFinite(value) ? value ?? 0 : 0

function computeFy2024_25NewRegimeTax(taxable: number): number {
  if (!Number.isFinite(taxable) || taxable <= 300_000) return 0
  const slabTax = Math.min(taxable - 300_000, 400_000) * 0.05
    + Math.max(0, Math.min(taxable - 700_000, 300_000)) * 0.1
    + Math.max(0, Math.min(taxable - 1_000_000, 200_000)) * 0.15
    + Math.max(0, Math.min(taxable - 1_200_000, 300_000)) * 0.2
    + Math.max(0, taxable - 1_500_000) * 0.3
  if (taxable <= 700_000) return 0
  return Math.max(0, Math.min(slabTax, taxable - 700_000))
}

export function calculateInsight(key: string, profile: FinanceProfile): InsightResult {
  const income = finite(profile.monthlyIncome)
  const expenses = finite(profile.monthlySpending)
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
    const baseTax = computeFy2024_25NewRegimeTax(taxable)
    const total = baseTax * 1.04
    return currency(key, 'Tax Estimate', money(total), 'Illustrative FY2024-25 new-regime estimate including 4% cess; not current tax advice', ['exact_income', 'deductions'], 'Uses FY2024-25 slabs and rebate and assumes entered deductions qualify; eligibility is not checked.', { Taxable: money(taxable), 'Base tax': money(baseTax), Cess: money(total - baseTax), Regime: 'New FY2024-25' })
  }
  const outstanding = profile.creditOutstanding
  const hasUtilization = Number.isFinite(outstanding) && Number.isFinite(profile.creditCeiling) && limit > 0
  const utilization = hasUtilization ? Math.max(0, outstanding ?? 0) / limit * 100 : null
  const utilizationLabel = utilization === null ? 'N/A' : `${utilization.toFixed(1)}%`
  const caption = utilization === null
    ? 'Enter a positive credit limit and an outstanding balance to calculate utilization.'
    : utilization < 30 ? 'Below the illustrative 30% utilization target'
      : utilization < 60 ? 'Near the illustrative 30% utilization target'
        : 'High utilization — consider paying down the outstanding balance'
  return currency('utilization_check', 'Credit Utilization', utilizationLabel, caption, ['credit_outstanding', 'credit_limit'], 'Exact outstanding balance and credit limit are used locally and are never sent.', { Outstanding: hasUtilization ? money(outstanding ?? 0) : '—', Limit: hasUtilization ? money(limit) : '—', Available: hasUtilization ? money(limit - (outstanding ?? 0)) : '—', Target: '<30%' })
}

export function formatMoney(value: number): string {
  return money(value)
}

export function reconstructRate(
  profile: FinanceProfile,
  curve: { base_rate: number; mean_dti: number; dti_coefficient: number; minimum_rate: number; maximum_rate: number },
): number {
  const income = finite(profile.monthlyIncome)
  const dti = income > 0 ? finite(profile.monthlyDebt) / income : 0.5
  const reconstructed = curve.base_rate + (dti - curve.mean_dti) * curve.dti_coefficient
  return Math.min(curve.maximum_rate, Math.max(curve.minimum_rate, reconstructed))
}

export type Decision = 'LOCAL_ONLY' | 'TRANSFORM_AND_SEND' | 'REMOTE_SAFE' | 'BLOCKED' | 'QUEUED'
export type Operation = {
  id: string
  label: string
  description: string
  icon: string
  requiredFields: string[]
  optionalFields?: string[]
  mode: 'local' | 'cohort' | 'public'
  endpoint?: string
  outputDescription: string
  queueable: boolean
}

export const OPERATIONS: Operation[] = [
  { id: 'monthly_budget', label: 'Monthly Budget', icon: '💰', description: 'Surplus or deficit — runs entirely in your browser.', requiredFields: ['exact_income', 'exact_expenses'], mode: 'local', outputDescription: 'Monthly surplus/deficit in ₹', queueable: false },
  { id: 'savings_rate', label: 'Savings Rate', icon: '📈', description: 'Savings % of income — computed locally, never sent.', requiredFields: ['exact_income', 'exact_expenses'], mode: 'local', outputDescription: 'Savings rate %', queueable: false },
  { id: 'dti_calculation', label: 'DTI Ratio', icon: '⚖️', description: 'EMI burden % of income — computed locally.', requiredFields: ['exact_income', 'loan_emi'], mode: 'local', outputDescription: 'Debt-to-income ratio %', queueable: false },
  { id: 'tax_estimate', label: 'Tax Estimate', icon: '🧾', description: 'Illustrative FY2024-25 new-regime estimate — computed locally.', requiredFields: ['exact_income', 'deductions'], mode: 'local', outputDescription: 'Illustrative annual tax', queueable: false },
  { id: 'utilization_check', label: 'Credit Utilization', icon: '💳', description: 'Outstanding-to-limit ratio — computed locally.', requiredFields: ['credit_outstanding', 'credit_limit'], mode: 'local', outputDescription: 'Utilization %', queueable: false },
  { id: 'benchmark_comparison', label: 'Market Benchmark', icon: '📊', description: 'Compare vs 50k cohort — sends only 5 coarsened fields.', requiredFields: ['exact_income', 'exact_expenses', 'loan_emi', 'credit_limit'], optionalFields: ['credit_outstanding'], mode: 'cohort', endpoint: '/api/v1/insights/benchmark', outputDescription: 'Percentile rank vs cohort', queueable: true },
  { id: 'loan_eligibility', label: 'Loan Eligibility', icon: '🏦', description: 'Lender eligibility — sends only your coarsened cohort vector.', requiredFields: ['exact_income', 'loan_emi', 'credit_limit'], optionalFields: ['credit_outstanding'], mode: 'cohort', endpoint: '/api/v1/insights/loan-eligibility', outputDescription: 'Eligible lender tiers', queueable: true },
  { id: 'rate_percentile', label: 'Rate Percentile', icon: '📉', description: 'Interest rate position — coarsened vector, local reconstruction.', requiredFields: ['exact_income', 'loan_emi', 'credit_limit'], optionalFields: ['credit_outstanding'], mode: 'cohort', endpoint: '/api/v1/insights/rate-percentile', outputDescription: 'Rate curve params for local personalisation', queueable: true },
  { id: 'market_benchmarks_public', label: 'Public Market Rates', icon: '🌐', description: 'Macro industry averages — zero personal inputs (REMOTE_SAFE).', requiredFields: [], mode: 'public', endpoint: '/api/v1/insights/public-benchmarks', outputDescription: 'Public cohort rate & savings summary', queueable: false },
]

export const MODE_UI: Record<Decision, { label: string; icon: string; cls: string }> = {
  LOCAL_ONLY: { label: 'Local Only', icon: '🛡️', cls: 'badge-green' },
  TRANSFORM_AND_SEND: { label: 'Minimized Remote', icon: '🔀', cls: 'badge-amber' },
  REMOTE_SAFE: { label: 'Remote Safe', icon: '☁️', cls: 'badge-blue' },
  BLOCKED: { label: 'Blocked', icon: '🚫', cls: 'badge-red' },
  QUEUED: { label: 'Queued', icon: '⏳', cls: 'badge-amber' },
}

export function findOperation(id: string): Operation | undefined {
  return OPERATIONS.find((operation) => operation.id === id)
}

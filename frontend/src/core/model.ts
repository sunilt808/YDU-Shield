export type Screen =
  | 'home'
  | 'dashboard'
  | 'data-vault'
  | 'insights'
  | 'inspector'
  | 'audit-log'
  | 'adversarial-simulator'
  | 'settings'

export type FinanceProfile = {
  monthlyIncome?: number
  monthlySpending?: number
  liquidSavings?: number
  monthlyDebt?: number
  creditCeiling?: number
  creditOutstanding?: number
  deductions?: number
  loanAmount?: number
  panNumber?: string
  accountNumber?: string
  region?: 'metro' | 'tier1' | 'tier2'
  goal?: 'home' | 'vehicle' | 'education' | 'personal' | 'business'
}

export type InsightResult = {
  operationId: string
  title: string
  value: string
  caption: string
  fields: string[]
  rationale: string
  details: Record<string, string>
}

export const SAMPLE_PROFILE: FinanceProfile = {
  monthlyIncome: 85_000,
  monthlySpending: 52_000,
  liquidSavings: 18_000,
  monthlyDebt: 12_000,
  creditCeiling: 60_000,
  creditOutstanding: 12_000,
  deductions: 50_000,
  panNumber: 'ABCDE1234F',
  accountNumber: '1234567890',
  region: 'metro',
  goal: 'personal',
}

export const EMPTY_PROFILE: FinanceProfile = {}

export const PROFILE_FIELDS: Array<{
  key: keyof FinanceProfile
  label: string
  field: string
  group: 'identity' | 'financial' | 'preference'
  unit?: string
  kind?: 'city' | 'purpose'
}> = [
  { key: 'panNumber', field: 'pan_number', label: 'PAN Number', group: 'identity' },
  { key: 'accountNumber', field: 'account_number', label: 'Bank Account No.', group: 'identity' },
  { key: 'monthlyIncome', field: 'exact_income', label: 'Monthly Income', group: 'financial', unit: '₹' },
  { key: 'monthlySpending', field: 'exact_expenses', label: 'Monthly Expenses', group: 'financial', unit: '₹' },
  { key: 'liquidSavings', field: 'exact_balance', label: 'Account Balance', group: 'financial', unit: '₹' },
  { key: 'loanAmount', field: 'loan_amount', label: 'Loan Amount', group: 'financial', unit: '₹' },
  { key: 'creditCeiling', field: 'credit_limit', label: 'Credit Limit', group: 'financial', unit: '₹' },
  { key: 'creditOutstanding', field: 'credit_outstanding', label: 'Credit Outstanding', group: 'financial', unit: '₹' },
  { key: 'monthlyDebt', field: 'loan_emi', label: 'Existing EMI', group: 'financial', unit: '₹' },
  { key: 'deductions', field: 'deductions', label: 'Eligible Tax Deductions', group: 'financial', unit: '₹' },
  { key: 'region', field: 'city_tier', label: 'City Tier', group: 'preference', kind: 'city' },
  { key: 'goal', field: 'loan_purpose', label: 'Loan Purpose', group: 'preference', kind: 'purpose' },
]

export const SCREEN_META: Record<Screen, { title: string; subtitle: string; eyebrow: string }> = {
  home: { title: 'Home', subtitle: 'About YDU-Shield & zero-trust architecture', eyebrow: 'YDU-SHIELD / PRIVACY-FIRST FINANCE' },
  dashboard: { title: 'Dashboard', subtitle: 'Zero-trust privacy posture & overview', eyebrow: 'WORKSPACE / PRIVACY POSTURE' },
  'data-vault': { title: 'Data Vault', subtitle: 'Local-only sensitive financial store', eyebrow: 'LOCAL PROFILE / SENSITIVE DATA' },
  insights: { title: 'Insights', subtitle: 'Policy-routed local & cohort compute', eyebrow: 'POLICY-ROUTED / LOCAL & COHORT' },
  inspector: { title: 'Inspector', subtitle: 'Raw-vs-wire payload verification', eyebrow: 'RAW VS. MINIMIZED / EGRESS REVIEW' },
  'audit-log': { title: 'Audit Log', subtitle: 'Tamper-evident hash-chained ledger', eyebrow: 'APPEND-ONLY / VALUE-FREE RECORD' },
  'adversarial-simulator': { title: 'Adversarial Simulator', subtitle: 'Live prohibited-field injection tests', eyebrow: 'EGRESS GATE / DRY-RUN PROBES' },
  settings: { title: 'Settings', subtitle: 'Storage diagnostics, retention & controls', eyebrow: 'CONSENT / LOCAL STORAGE / RETENTION' },
}

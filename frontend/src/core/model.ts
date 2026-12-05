export type Screen =
  | 'home'
  | 'dashboard'
  | 'vault'
  | 'insights'
  | 'inspector'
  | 'audit'
  | 'simulator'
  | 'settings'

export type FinanceProfile = {
  monthlyIncome: number
  monthlySpending: number
  liquidSavings: number
  monthlyDebt: number
  creditCeiling: number
  region: 'urban' | 'suburban' | 'rural'
  goal: 'buffer' | 'home' | 'flexibility'
}

export type AuditEvent = {
  id: string
  time: string
  operation: string
  decision: 'LOCAL' | 'REFERENCE' | 'BLOCKED' | 'MINIMIZED'
  retained: string[]
  minimized: string[]
  blocked: string[]
  rationale: string
  outcome: string
}

export type InsightResult = {
  title: string
  value: string
  caption: string
  fields: string[]
  rationale: string
}

export const SAMPLE_PROFILE: FinanceProfile = {
  monthlyIncome: 6400,
  monthlySpending: 4180,
  liquidSavings: 12600,
  monthlyDebt: 780,
  creditCeiling: 8500,
  region: 'suburban',
  goal: 'buffer',
}

export type NumericProfileField = Exclude<keyof FinanceProfile, 'region' | 'goal'>

export const PROFILE_FIELDS: Array<{
  key: NumericProfileField
  label: string
  unit?: string
}> = [
  { key: 'monthlyIncome', label: 'Monthly take-home', unit: '$' },
  { key: 'monthlySpending', label: 'Monthly spending', unit: '$' },
  { key: 'liquidSavings', label: 'Cash savings', unit: '$' },
  { key: 'monthlyDebt', label: 'Monthly debt payments', unit: '$' },
  { key: 'creditCeiling', label: 'Credit available', unit: '$' },
]

export const SCREEN_META: Record<Screen, { title: string; eyebrow: string }> = {
  home: { title: 'A calmer view of money', eyebrow: 'MORROW / PRIVATE FINANCE' },
  dashboard: { title: 'Your money, in context', eyebrow: 'OVERVIEW / TODAY' },
  vault: { title: 'A private working set', eyebrow: 'VAULT / ON THIS DEVICE' },
  insights: { title: 'Useful, not extractive', eyebrow: 'INSIGHTS / LOCAL FIRST' },
  inspector: { title: 'See the decision path', eyebrow: 'INSPECTOR / DATA FLOW' },
  audit: { title: 'A record you can read', eyebrow: 'AUDIT / LOCAL HISTORY' },
  simulator: { title: 'Try the boundary', eyebrow: 'SIMULATOR / DRY RUN' },
  settings: { title: 'Set your boundaries', eyebrow: 'SETTINGS / CONTROLS' },
}

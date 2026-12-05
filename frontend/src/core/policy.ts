import { classifyField } from './classifier'
import type { Decision, Operation } from './operations'
import type { FinanceProfile } from './model'

export type PolicyResult = {
  decision: Decision
  reason: string
  fieldsUsed: string[]
  fieldsToTransmit: string[]
  blockedFields: string[]
  computedLocally: string[]
  timestamp: string
}

const profileFields: Record<string, keyof FinanceProfile> = {
  exact_income: 'monthlyIncome',
  exact_expenses: 'monthlySpending',
  exact_balance: 'liquidSavings',
  credit_limit: 'creditCeiling',
  credit_outstanding: 'creditOutstanding',
  loan_emi: 'monthlyDebt',
  deductions: 'deductions',
  loan_amount: 'loanAmount',
  pan_number: 'panNumber',
  account_number: 'accountNumber',
  city_tier: 'region',
  loan_purpose: 'goal',
}
const cohortFields = ['income_band', 'dti_bucket', 'credit_tier', 'city_tier', 'loan_purpose']

export function decide(
  operation: Operation,
  profile: FinanceProfile,
  online: boolean,
  strictLocalOnly: boolean,
  projectedEntropyBits = Number.POSITIVE_INFINITY,
): PolicyResult {
  const timestamp = new Date().toISOString()
  const optionalUsed = (operation.optionalFields ?? []).filter((field) => {
    const property = profileFields[field]
    return property !== undefined && profile[property] !== undefined && profile[property] !== ''
  })
  const fieldsUsed = [...operation.requiredFields, ...optionalUsed]
  const blocked = (reason: string, blockedFields: string[] = fieldsUsed): PolicyResult => ({
    decision: 'BLOCKED', reason, fieldsUsed, fieldsToTransmit: [], blockedFields, computedLocally: [], timestamp,
  })

  try {
    const missing = operation.requiredFields.filter((field) => {
      const property = profileFields[field]
      return property === undefined || profile[property] === undefined || profile[property] === ''
    })
    if (missing.length) return blocked(`Missing required fields: ${missing.join(', ')}.`, missing)

    if (operation.mode === 'local') {
      return {
        decision: 'LOCAL_ONLY',
        reason: 'Runs entirely in your browser. Zero data leaves your device.',
        fieldsUsed,
        fieldsToTransmit: [],
        blockedFields: [],
        computedLocally: fieldsUsed,
        timestamp,
      }
    }

    if (strictLocalOnly) return blocked('Blocked by user consent: Strict Local-Only mode disables all remote network operations.')
    if (operation.mode === 'public') {
      return online
        ? { decision: 'REMOTE_SAFE', reason: 'Public reference fetch — zero personal or derived fields transmitted.', fieldsUsed: [], fieldsToTransmit: [], blockedFields: [], computedLocally: [], timestamp }
        : blocked('Offline — public market benchmarks require connectivity.', [])
    }
    if (projectedEntropyBits < 6) return blocked('Privacy budget exhausted: repeated shifted cohort queries dropped remaining min-entropy below threshold.')
    if (!online) {
      return operation.queueable
        ? { decision: 'QUEUED', reason: "You're offline. Safely queued — only your coarsened cohort vector will be sent on reconnect.", fieldsUsed, fieldsToTransmit: cohortFields, blockedFields: [], computedLocally: fieldsUsed, timestamp }
        : blocked('Offline and cannot be queued.')
    }
    const illegal = cohortFields.filter((field) => {
      const sensitivity = classifyField(field).sensitivity
      return sensitivity === 'PROHIBITED' || sensitivity === 'SENSITIVE_RAW'
    })
    if (illegal.length) return blocked('Internal policy error — blocking for safety.', illegal)
    return {
      decision: 'TRANSFORM_AND_SEND',
      reason: `Exact values stay local. Only a ${cohortFields.length}-field coarsened cohort vector is sent to the server.`,
      fieldsUsed,
      fieldsToTransmit: cohortFields,
      blockedFields: [],
      computedLocally: fieldsUsed.filter((field) => classifyField(field).sensitivity === 'SENSITIVE_RAW'),
      timestamp,
    }
  } catch {
    return blocked('Policy exception — blocked for safety.')
  }
}

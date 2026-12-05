const COARSE_KEYS = new Set([
  'income_range',
  'debt_load',
  'cash_buffer',
  'region_group',
  'goal_category',
])

const SENSITIVE_TERMS = [
  'income',
  'salary',
  'balance',
  'account',
  'routing',
  'email',
  'phone',
  'address',
  'identity',
  'ssn',
]

export function inspectField(field: string): {
  allowed: boolean
  reason: string
  tier: 'coarse' | 'sensitive' | 'unknown'
} {
  const normalized = field.trim().toLowerCase()

  if (COARSE_KEYS.has(normalized)) {
    return {
      allowed: true,
      reason: 'Known broad category. This demo still keeps it on-device.',
      tier: 'coarse',
    }
  }

  if (SENSITIVE_TERMS.some((term) => normalized.includes(term))) {
    return {
      allowed: false,
      reason: 'Contains a sensitive-data marker; retain locally and refuse egress.',
      tier: 'sensitive',
    }
  }

  return {
    allowed: false,
    reason: 'Unrecognized fields are denied by default.',
    tier: 'unknown',
  }
}

export function inspectPayloadShape(payload: unknown): { allowed: boolean; blocked: string[] } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { allowed: false, blocked: ['payload shape'] }
  }

  const blocked = Object.keys(payload).filter((key) => !COARSE_KEYS.has(key))
  return { allowed: blocked.length === 0, blocked }
}

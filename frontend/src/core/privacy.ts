import { classifyField } from './classifier'
import { validateEgress } from './egress'
import type { CohortVector } from './minimizer'

export function inspectField(field: string, value?: unknown) {
  const info = classifyField(field, value)
  return {
    ...info,
    allowed: info.sensitivity === 'DERIVED' || info.sensitivity === 'PUBLIC',
    tier: info.sensitivity === 'DERIVED' || info.sensitivity === 'PUBLIC' ? 'coarse' as const
      : info.sensitivity === 'SENSITIVE_RAW' ? 'sensitive' as const : 'unknown' as const,
    reason: info.description,
  }
}

export function inspectPayloadShape(payload: unknown): { allowed: boolean; blocked: string[] } {
  try {
    validateEgress(payload)
    return { allowed: true, blocked: [] }
  } catch (error) {
    if (error && typeof error === 'object' && 'fields' in error) {
      return { allowed: false, blocked: (error as { fields: string[] }).fields }
    }
    return { allowed: false, blocked: ['payload'] }
  }
}

export function createProbePayload(field: string, value: unknown): unknown {
  const vector: Record<string, unknown> = {
    income_band: '5-10L',
    dti_bucket: 'low',
    credit_tier: 'prime',
    city_tier: 'metro',
    loan_purpose: 'home',
  }
  vector[field] = value
  const safeVector = vector as unknown as CohortVector
  return {
    operation_id: 'benchmark_comparison',
    schema_version: '1.0',
    request_id: crypto.randomUUID(),
    derived_inputs: safeVector,
  }
}

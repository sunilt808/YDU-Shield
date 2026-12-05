import type { CohortVector } from './minimizer'
import type { PolicyResult } from './policy'

export type MinimizedRequest = {
  operation_id: string
  schema_version: '1.0'
  request_id: string
  derived_inputs: CohortVector
}

const operationEndpoints: Record<string, string> = {
  benchmark_comparison: '/api/v1/insights/benchmark',
  loan_eligibility: '/api/v1/insights/loan-eligibility',
  rate_percentile: '/api/v1/insights/rate-percentile',
}
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
const allowedVectorValues: Record<keyof CohortVector, readonly string[]> = {
  income_band: ['0-5L', '5-10L', '10-20L', '20L+'],
  dti_bucket: ['low', 'medium', 'high'],
  credit_tier: ['prime', 'near-prime', 'subprime'],
  city_tier: ['metro', 'tier1', 'tier2'],
  loan_purpose: ['home', 'vehicle', 'education', 'personal', 'business'],
}

export class EgressDenied extends Error {
  constructor(readonly fields: string[], message: string) {
    super(message)
    this.name = 'EgressDenied'
  }
}

export function resolveApiUrl(path: string): string {
  if (!Object.values(operationEndpoints).includes(path) && path !== '/api/v1/health' && path !== '/api/v1/insights/public-benchmarks') {
    throw new EgressDenied(['endpoint'], 'Only allowlisted YDU-Shield API paths are permitted.')
  }
  return `${API_BASE}${path}`
}

export function validateEgress(value: unknown): asserts value is MinimizedRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new EgressDenied(['payload'], 'Request must be a plain object.')
  }
  const payload = value as Record<string, unknown>
  const expectedRoot = ['operation_id', 'schema_version', 'request_id', 'derived_inputs']
  const extraRoot = Object.keys(payload).filter((key) => !expectedRoot.includes(key))
  if (extraRoot.length) throw new EgressDenied(extraRoot, 'Unexpected request fields refused.')
  if (typeof payload.operation_id !== 'string' || !operationEndpoints[payload.operation_id]) {
    throw new EgressDenied(['operation_id'], 'Unsupported cohort operation.')
  }
  if (payload.schema_version !== '1.0' || typeof payload.request_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.request_id)) {
    throw new EgressDenied(['request metadata'], 'Invalid request metadata.')
  }
  const vector = payload.derived_inputs
  if (!vector || typeof vector !== 'object' || Array.isArray(vector)) {
    throw new EgressDenied(['derived_inputs'], 'A minimized cohort vector is required.')
  }
  const fields = Object.keys(vector)
  const expectedVector = Object.keys(allowedVectorValues)
  const invalid = fields.filter((field) => !expectedVector.includes(field))
  const missing = expectedVector.filter((field) => !fields.includes(field))
  const invalidValues = expectedVector.filter((field) => {
    const entry = (vector as Record<string, unknown>)[field]
    return typeof entry !== 'string' || !allowedVectorValues[field as keyof CohortVector].includes(entry)
  })
  if (invalid.length || missing.length || invalidValues.length) {
    throw new EgressDenied([...new Set([...invalid, ...missing, ...invalidValues])], 'Vector must match the exact five-field cohort schema.')
  }
}

export async function postMinimized<T>(
  endpoint: string,
  payload: unknown,
  policy: PolicyResult,
  signal?: AbortSignal,
): Promise<T> {
  if (!Object.values(operationEndpoints).includes(endpoint)) {
    throw new EgressDenied(['endpoint'], 'Only the allowlisted cohort API paths are permitted.')
  }
  if (policy.decision !== 'TRANSFORM_AND_SEND') {
    throw new EgressDenied([], `Fetch not allowed for decision '${policy.decision}'.`)
  }
  validateEgress(payload)
  if (operationEndpoints[payload.operation_id] !== endpoint) {
    throw new EgressDenied(['operation_id'], 'Operation and endpoint do not match.')
  }
  const response = await fetch(resolveApiUrl(endpoint), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'omit',
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw new Error(`Cohort API error ${response.status}: ${response.statusText}`)
  return response.json() as Promise<T>
}

import type { CohortVector } from './minimizer'
import type { PolicyResult } from './policy'

export type MinimizedRequest = {
  operation_id: string
  schema_version: '1.0'
  request_id: string
  derived_inputs: CohortVector
}

export type LdpAggregateRequest = {
  schema_version: '1.0'
  epsilon_total: number
  reports: CohortVector[]
}

export type LdpAggregateResult = {
  report_count: number
  epsilon_total: number
  clipped: boolean
  reliable: boolean
  marginals: Record<keyof CohortVector, {
    categories: Record<string, {
      estimated_count: number
      estimated_proportion: number
      confidence_interval_95: [number, number] | null
    }>
  }>
}

export const operationEndpoints: Record<string, string> = {
  benchmark_comparison: '/api/v1/insights/benchmark',
  loan_eligibility: '/api/v1/insights/loan-eligibility',
  rate_percentile: '/api/v1/insights/rate-percentile',
}
const LDP_AGGREGATE_ENDPOINT = '/api/v1/ldp/aggregate'
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
const allowedVectorValues: Record<keyof CohortVector, readonly string[]> = {
  income_band: ['0-5L', '5-10L', '10-20L', '20L+'],
  dti_bucket: ['low', 'medium', 'high'],
  credit_tier: ['unknown', 'prime', 'near-prime', 'subprime'],
  city_tier: ['metro', 'tier1', 'tier2'],
  loan_purpose: ['home', 'vehicle', 'education', 'personal', 'business'],
}

let outboundBytes = 0
let blockedRawAttempts = 0

export function getEgressMetrics(): { outboundBytes: number; blockedRawAttempts: number } {
  return { outboundBytes, blockedRawAttempts }
}

export function resetEgressMetrics(): void {
  outboundBytes = 0
  blockedRawAttempts = 0
}

export function recordBlockedRawAttempt(): void {
  blockedRawAttempts += 1
}

export class EgressDenied extends Error {
  constructor(readonly fields: string[], message: string) {
    super(message)
    this.name = 'EgressDenied'
  }
}

export class RetryableRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'RetryableRequestError'
  }
}

/**
 * In a production build, refuse to send unless a service worker controls this page.
 * First visits and hard reloads are uncontrolled, so the firewall would not see the request.
 */
export function isFirewallReady(
  production: boolean = import.meta.env?.PROD ?? false,
  container: { controller: unknown } | undefined = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
): boolean {
  return !production || Boolean(container?.controller)
}

export const FIREWALL_NOT_READY = 'Service-worker firewall is not controlling this page yet, so nothing was sent. Reload the page and try again.'

function assertFirewallReady(): void {
  if (isFirewallReady()) return
  recordBlockedRawAttempt()
  throw new EgressDenied(['service_worker'], FIREWALL_NOT_READY)
}

export function resolveApiUrl(path: string): string {
  if (!Object.values(operationEndpoints).includes(path) && path !== LDP_AGGREGATE_ENDPOINT && path !== '/api/v1/health' && path !== '/api/v1/insights/public-benchmarks' && path !== '/api/v1/privacy/policy') {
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
  if (typeof payload.operation_id !== 'string' || !Object.hasOwn(operationEndpoints, payload.operation_id)) {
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

export function validateLdpAggregate(value: unknown): asserts value is LdpAggregateRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new EgressDenied(['payload'], 'LDP aggregate request must be a plain object.')
  }
  const payload = value as Record<string, unknown>
  const expectedRoot = ['schema_version', 'epsilon_total', 'reports']
  const extraRoot = Object.keys(payload).filter((key) => !expectedRoot.includes(key))
  const epsilon = payload.epsilon_total
  if (extraRoot.length || payload.schema_version !== '1.0' ||
      typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon < 0.1 || epsilon > 5) {
    throw new EgressDenied([...extraRoot, 'request metadata'], 'Invalid LDP aggregate metadata.')
  }
  if (!Array.isArray(payload.reports) || payload.reports.length < 50 || payload.reports.length > 500) {
    throw new EgressDenied(['reports'], 'LDP aggregate requires between 50 and 500 randomized reports.')
  }
  for (const report of payload.reports) {
    if (!report || typeof report !== 'object' || Array.isArray(report)) {
      throw new EgressDenied(['reports'], 'Each LDP report must be a minimized cohort vector.')
    }
    const vector = report as Record<string, unknown>
    const fields = Object.keys(vector)
    const expectedFields = Object.keys(allowedVectorValues)
    const invalid = fields.filter((field) => !expectedFields.includes(field))
    const missing = expectedFields.filter((field) => !fields.includes(field))
    const invalidValues = expectedFields.filter((field) => {
      const entry = vector[field]
      return typeof entry !== 'string' || !allowedVectorValues[field as keyof CohortVector].includes(entry)
    })
    if (invalid.length || missing.length || invalidValues.length) {
      throw new EgressDenied([...new Set([...invalid, ...missing, ...invalidValues])], 'Each report must match the exact five-field cohort schema.')
    }
  }
}

export function validateLdpAggregateResult(value: unknown): asserts value is LdpAggregateResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('LDP aggregate response is not an object.')
  }
  const result = value as Record<string, unknown>
  if (!Number.isInteger(result.report_count) || typeof result.epsilon_total !== 'number' ||
      !Number.isFinite(result.epsilon_total) || typeof result.clipped !== 'boolean' ||
      typeof result.reliable !== 'boolean' || !result.marginals ||
      typeof result.marginals !== 'object' || Array.isArray(result.marginals)) {
    throw new Error('LDP aggregate response metadata is invalid.')
  }
  const marginals = result.marginals as Record<string, unknown>
  const fields = Object.keys(allowedVectorValues)
  if (Object.keys(marginals).length !== fields.length || fields.some((field) => !Object.hasOwn(marginals, field))) {
    throw new Error('LDP aggregate response fields are invalid.')
  }
  for (const field of fields) {
    const marginal = marginals[field]
    if (!marginal || typeof marginal !== 'object' || Array.isArray(marginal)) {
      throw new Error(`LDP aggregate response for ${field} is invalid.`)
    }
    const categories = (marginal as Record<string, unknown>).categories
    const expectedCategories = allowedVectorValues[field as keyof CohortVector]
    if (!categories || typeof categories !== 'object' || Array.isArray(categories) ||
        Object.keys(categories).length !== expectedCategories.length) {
      throw new Error(`LDP aggregate categories for ${field} are invalid.`)
    }
    for (const category of expectedCategories) {
      const estimate = (categories as Record<string, unknown>)[category]
      if (!estimate || typeof estimate !== 'object' || Array.isArray(estimate)) {
        throw new Error(`LDP aggregate estimate for ${field}.${category} is invalid.`)
      }
      const data = estimate as Record<string, unknown>
      const interval = data.confidence_interval_95
      const validInterval = result.reliable
        ? Array.isArray(interval) && interval.length === 2 &&
          interval.every((bound) => typeof bound === 'number' && Number.isFinite(bound))
        : interval === null
      if (typeof data.estimated_count !== 'number' || !Number.isFinite(data.estimated_count) ||
          typeof data.estimated_proportion !== 'number' || !Number.isFinite(data.estimated_proportion) ||
          !validInterval) {
        throw new Error(`LDP aggregate estimate for ${field}.${category} is invalid.`)
      }
    }
  }
}

export async function postMinimized<T>(
  endpoint: string,
  payload: unknown,
  policy: PolicyResult,
  signal?: AbortSignal,
): Promise<T> {
  if (!Object.values(operationEndpoints).includes(endpoint)) {
    recordBlockedRawAttempt()
    throw new EgressDenied(['endpoint'], 'Only the allowlisted cohort API paths are permitted.')
  }
  if (policy.decision !== 'TRANSFORM_AND_SEND') {
    recordBlockedRawAttempt()
    throw new EgressDenied([], `Fetch not allowed for decision '${policy.decision}'.`)
  }
  try {
    validateEgress(payload)
  } catch (error) {
    if (error instanceof EgressDenied) recordBlockedRawAttempt()
    throw error
  }
  if (operationEndpoints[payload.operation_id] !== endpoint) {
    recordBlockedRawAttempt()
    throw new EgressDenied(['operation_id'], 'Operation and endpoint do not match.')
  }
  assertFirewallReady()
  const body = JSON.stringify(payload)
  const byteLength = new TextEncoder().encode(body).length
  let response: Response
  try {
    response = await fetch(resolveApiUrl(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      credentials: 'omit',
      cache: 'no-store',
      signal,
    })
  } catch (reason) {
    if (reason instanceof TypeError) throw new RetryableRequestError('Cohort API network request failed.')
    throw reason
  }
  if (response.status === 403) {
    recordBlockedRawAttempt()
    throw new EgressDenied(['service_worker'], 'Blocked by YDU-Shield service-worker egress firewall.')
  }
  outboundBytes += byteLength
  if (!response.ok) {
    const message = `Cohort API error ${response.status}: ${response.statusText}`
    if (response.status >= 500 || response.status === 408 || response.status === 409 || response.status === 429) {
      throw new RetryableRequestError(message, response.status)
    }
    throw new Error(message)
  }
  return response.json() as Promise<T>
}

export async function postLdpAggregate<T>(payload: unknown, policy: PolicyResult, signal?: AbortSignal): Promise<T> {
  if (policy.decision !== 'TRANSFORM_AND_SEND') {
    recordBlockedRawAttempt()
    throw new EgressDenied([], `Fetch not allowed for decision '${policy.decision}'.`)
  }
  try {
    validateLdpAggregate(payload)
  } catch (error) {
    if (error instanceof EgressDenied) recordBlockedRawAttempt()
    throw error
  }
  assertFirewallReady()
  const body = JSON.stringify(payload)
  const byteLength = new TextEncoder().encode(body).length
  const response = await fetch(resolveApiUrl(LDP_AGGREGATE_ENDPOINT), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    credentials: 'omit',
    cache: 'no-store',
    signal,
  })
  if (response.status === 403) {
    recordBlockedRawAttempt()
    throw new EgressDenied(['service_worker'], 'Blocked by YDU-Shield LDP egress firewall.')
  }
  outboundBytes += byteLength
  if (!response.ok) throw new Error(`LDP aggregate API error ${response.status}: ${response.statusText}`)
  return response.json() as Promise<T>
}

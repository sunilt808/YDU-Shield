import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { EgressDenied, getEgressMetrics, postMinimized, resetEgressMetrics, validateEgress } from './egress'
import type { PolicyResult } from './policy'

const request = () => ({
  operation_id: 'benchmark_comparison',
  schema_version: '1.0',
  request_id: '123e4567-e89b-42d3-a456-426614174000',
  derived_inputs: {
    income_band: '5-10L',
    dti_bucket: 'low',
    credit_tier: 'prime',
    city_tier: 'metro',
    loan_purpose: 'home',
  },
})

const sendPolicy: PolicyResult = {
  decision: 'TRANSFORM_AND_SEND',
  reason: 'Minimized remote cohort query.',
  fieldsUsed: ['exact_income'],
  fieldsToTransmit: ['income_band', 'dti_bucket', 'credit_tier', 'city_tier', 'loan_purpose'],
  blockedFields: [],
  computedLocally: ['exact_income'],
  timestamp: '2026-12-05T00:00:00.000Z',
}

describe('egress schema', () => {
  beforeEach(() => {
    resetEgressMetrics()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('accepts only the exact minimized five-field payload', () => {
    expect(() => validateEgress(request())).not.toThrow()
  })

  it('rejects raw fields at the request root or inside derived inputs', () => {
    const rootPayload = { ...request(), exact_income: 85_000 }
    const nestedPayload = { ...request(), derived_inputs: { ...request().derived_inputs, pan_number: 'ABCDE1234F' } }
    expect(() => validateEgress(rootPayload)).toThrow(EgressDenied)
    expect(() => validateEgress(nestedPayload)).toThrow(EgressDenied)
  })

  it('rejects arbitrary extra keys by property-based testing', () => {
    fc.assert(fc.property(fc.string({ minLength: 1 }), (field) => {
      const payload = { ...request(), derived_inputs: { ...request().derived_inputs, [`x_${field}`]: 'value' } }
      expect(() => validateEgress(payload)).toThrow(EgressDenied)
    }))
  })

  it('rejects values outside the enumerated cohort buckets', () => {
    expect(() => validateEgress({
      ...request(),
      derived_inputs: { ...request().derived_inputs, income_band: '85000' },
    })).toThrow(EgressDenied)
  })

  it('tracks outboundBytes for passed requests and blockedRawAttempts for gate and SW rejections', async () => {
    const validPayload = request()
    const expectedBytes = new TextEncoder().encode(JSON.stringify(validPayload)).length
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'success' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )

    expect(getEgressMetrics()).toEqual({ outboundBytes: 0, blockedRawAttempts: 0 })

    await postMinimized('/api/v1/insights/benchmark', validPayload, sendPolicy)
    expect(getEgressMetrics()).toEqual({ outboundBytes: expectedBytes, blockedRawAttempts: 0 })

    await expect(
      postMinimized('/api/v1/insights/benchmark', { ...validPayload, exact_income: 85_000 }, sendPolicy),
    ).rejects.toThrow(EgressDenied)
    expect(getEgressMetrics()).toEqual({ outboundBytes: expectedBytes, blockedRawAttempts: 1 })

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Blocked by SW' }), { status: 403, headers: { 'Content-Type': 'application/json' } }),
    )
    await expect(
      postMinimized('/api/v1/insights/benchmark', validPayload, sendPolicy),
    ).rejects.toThrow(EgressDenied)
    expect(getEgressMetrics()).toEqual({ outboundBytes: expectedBytes, blockedRawAttempts: 2 })
  })
})

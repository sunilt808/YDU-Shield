import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { EgressDenied, validateEgress } from './egress'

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

describe('egress schema', () => {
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
})

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { classifyField, FIELD_TAXONOMY } from './classifier'
import { findOperation, OPERATIONS } from './operations'
import { decide } from './policy'
import { SAMPLE_PROFILE } from './model'

describe('field classifier', () => {
  it('classifies known sensitive and identity fields', () => {
    expect(classifyField('exact_income').sensitivity).toBe('SENSITIVE_RAW')
    expect(classifyField('pan_number').sensitivity).toBe('PROHIBITED')
    expect(classifyField('account_number').sensitivity).toBe('PROHIBITED')
  })

  it('detects UPI/email, phone, PAN, Aadhaar, IFSC, and Luhn-valid card values', () => {
    for (const [field, value] of [
      ['upi_id', 'user@okaxis'],
      ['contact', 'person@example.com'],
      ['mobile', '+91 9876543210'],
      ['identity', 'ABCDE1234F'],
      ['identity', '123456789012'],
      ['bank_route', 'ABCD0123456'],
      ['card', '4111111111111111'],
    ]) {
      expect(classifyField(field, value).sensitivity).toBe('PROHIBITED')
    }
  })

  it('defaults every unknown field to prohibited', () => {
    fc.assert(fc.property(fc.string({ minLength: 1 }), (field) => {
      const key = `unknown-${field}`
      expect(classifyField(key).sensitivity).toBe('PROHIBITED')
    }))
  })
})

describe('policy decisions', () => {
  it('keeps local operations local when strict-local consent is enabled', () => {
    const operation = findOperation('monthly_budget')!
    expect(decide(operation, SAMPLE_PROFILE, true, true).decision).toBe('LOCAL_ONLY')
  })

  it('blocks every remote execution mode when strict-local consent is enabled', () => {
    for (const operation of OPERATIONS.filter((candidate) => candidate.mode !== 'local')) {
      expect(decide(operation, SAMPLE_PROFILE, true, true).decision).toBe('BLOCKED')
    }
  })

  it('routes public benchmarks without personal fields', () => {
    const operation = findOperation('market_benchmarks_public')!
    const result = decide(operation, {}, true, false)
    expect(result.decision).toBe('REMOTE_SAFE')
    expect(result.fieldsUsed).toEqual([])
    expect(result.fieldsToTransmit).toEqual([])
  })

  it('blocks shifted queries below the configured entropy threshold', () => {
    const operation = findOperation('rate_percentile')!
    expect(decide(operation, SAMPLE_PROFILE, true, false, 5.99).decision).toBe('BLOCKED')
  })

  it('never classifies an arbitrary unknown key as remotely safe', () => {
    fc.assert(fc.property(fc.string(), (suffix) => {
      const field = `unregistered_${suffix}`
      if (!Object.hasOwn(FIELD_TAXONOMY, field)) {
        expect(classifyField(field).allowedRemote).toBe(false)
      }
    }))
  })
})

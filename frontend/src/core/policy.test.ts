import { describe, expect, it } from 'vitest'
import { decide } from './policy'
import { SAMPLE_PROFILE } from './model'
import { findOperation, OPERATIONS } from './operations'

describe('policy decision point', () => {
  const localOp = findOperation('monthly_budget')!
  const cohortOp = findOperation('benchmark_comparison')!
  const publicOp = findOperation('market_benchmarks_public')!

  it('routes local operations locally even when offline and in strict mode', () => {
    const decision = decide(localOp, SAMPLE_PROFILE, false, true, 0)
    expect(decision.decision).toBe('LOCAL_ONLY')
    expect(decision.fieldsToTransmit).toEqual([])
    expect(decision.computedLocally).toContain('exact_income')
  })

  it('blocks missing required fields, strict local mode, and exhausted QIF entropy', () => {
    expect(decide(localOp, {}, true, false).decision).toBe('BLOCKED')
    expect(decide(cohortOp, SAMPLE_PROFILE, true, true).decision).toBe('BLOCKED')
    expect(decide(cohortOp, SAMPLE_PROFILE, true, false, 5.9).decision).toBe('BLOCKED')
    expect(decide(publicOp, SAMPLE_PROFILE, false, false).decision).toBe('BLOCKED')
  })

  it('queues cohort operations offline and minimizes online cohort calls', () => {
    const queued = decide(cohortOp, SAMPLE_PROFILE, false, false, 12)
    expect(queued.decision).toBe('QUEUED')
    expect(queued.fieldsToTransmit).toHaveLength(5)

    const remote = decide(cohortOp, SAMPLE_PROFILE, true, false, 12)
    expect(remote.decision).toBe('TRANSFORM_AND_SEND')
    expect(remote.fieldsToTransmit).toEqual(['income_band', 'dti_bucket', 'credit_tier', 'city_tier', 'loan_purpose'])
    expect(decide(publicOp, {}, true, true).decision).toBe('BLOCKED')
    expect(decide(publicOp, {}, true, false).decision).toBe('REMOTE_SAFE')
  })

  it('maintains valid operation catalog invariants', () => {
    expect(OPERATIONS.filter((op) => op.mode === 'local')).toHaveLength(5)
    expect(OPERATIONS.filter((op) => op.mode === 'cohort').every((op) => op.queueable && op.endpoint?.startsWith('/api/v1/'))).toBe(true)
    expect(findOperation('missing_op')).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { buildDecoy, decoyCount, decoyDelayMs, DECOY_MAX_DELAY_MS, DECOY_MAX_PER_QUERY, DECOY_MIN_DELAY_MS } from './cover'
import { validateEgress } from './egress'

describe('cover traffic', () => {
  it('builds decoys that pass the same egress validation as real queries', () => {
    for (let i = 0; i < 200; i++) expect(() => validateEgress(buildDecoy())).not.toThrow()
  })

  it('uses a fresh request id each time so decoys never trip duplicate detection', () => {
    expect(new Set(Array.from({ length: 100 }, () => buildDecoy().request_id)).size).toBe(100)
  })

  it('keeps counts and delays within bounds', () => {
    for (let i = 0; i < 500; i++) {
      const count = decoyCount()
      expect(count).toBeGreaterThanOrEqual(1)
      expect(count).toBeLessThanOrEqual(DECOY_MAX_PER_QUERY)
      const delay = decoyDelayMs()
      expect(delay).toBeGreaterThanOrEqual(DECOY_MIN_DELAY_MS)
      expect(delay).toBeLessThanOrEqual(DECOY_MAX_DELAY_MS)
    }
  })

  it('covers every cohort operation and every domain value over many draws', () => {
    const ops = new Set<string>(); const income = new Set<string>(); const credit = new Set<string>()
    for (let i = 0; i < 600; i++) {
      const decoy = buildDecoy(); ops.add(decoy.operation_id); income.add(decoy.derived_inputs.income_band); credit.add(decoy.derived_inputs.credit_tier)
    }
    expect(ops.size).toBe(3); expect(income.size).toBe(4); expect(credit.size).toBe(4)
  })
})

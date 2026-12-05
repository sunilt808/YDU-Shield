import { beforeEach, describe, expect, it } from 'vitest'
import { buildCohortVector } from './minimizer'
import { getLeakageSnapshot, projectRemainingEntropyBits, recordCohortEmission, resetLeakageBudget } from './leakageMeter'
import { SAMPLE_PROFILE } from './model'

describe('QIF min-entropy budget', () => {
  beforeEach(async () => {
    await resetLeakageBudget()
  })

  it('charges only new constraints and leaves identical profile re-queries unchanged', async () => {
    const vector = buildCohortVector(SAMPLE_PROFILE)
    const before = getLeakageSnapshot().remainingEntropyBits
    const afterFirst = await recordCohortEmission(vector)
    expect(afterFirst).toBeLessThan(before)
    expect(projectRemainingEntropyBits(vector)).toBe(afterFirst)
    expect(await recordCohortEmission(vector)).toBe(afterFirst)
    expect(getLeakageSnapshot().uniqueVectorsEmitted).toBe(1)
  })

  it('blocks shifted bucket sweeps before a disjoint query can be emitted', async () => {
    const vector = buildCohortVector(SAMPLE_PROFILE)
    await recordCohortEmission(vector)
    const candidates = ['0-5L', '5-10L', '10-20L', '20L+'] as const
    const sweep = Array.from({ length: 50 }, (_, index) => ({
      ...vector,
      income_band: candidates[index % candidates.length],
    }))
    const projected = sweep.map((candidate) => projectRemainingEntropyBits(candidate))
    expect(projected.some((bits) => bits === getLeakageSnapshot().remainingEntropyBits)).toBe(true)
    expect(projected.some((bits) => bits < 6)).toBe(true)
    expect(getLeakageSnapshot().uniqueVectorsEmitted).toBe(1)
  })
})

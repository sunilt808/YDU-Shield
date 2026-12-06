import { beforeEach, describe, expect, it } from 'vitest'
import { getEpsilonSpent, reserveEpsilon, resetEpsilonBudget } from './epsilonBudget'
import { LDP_EPSILON_BUDGET } from '../core/ldp'
import { putRecord } from './idb'

describe('epsilon budget storage', () => {
  beforeEach(async () => {
    await resetEpsilonBudget()
  })

  it('reserves increments up to the exact configured budget with float rounding tolerance', async () => {
    expect(await getEpsilonSpent()).toBe(0)
    for (let step = 1; step <= 20; step += 1) {
      const updated = await reserveEpsilon(0.2)
      expect(updated).toBeCloseTo(step * 0.2, 6)
    }
    expect(await getEpsilonSpent()).toBeCloseTo(LDP_EPSILON_BUDGET, 6)
    await expect(reserveEpsilon(0.2)).rejects.toThrow(/exhausted/)
  })

  it('rejects out-of-range requests and corrupted stored budget state', async () => {
    await expect(reserveEpsilon(0)).rejects.toThrow(/must be positive/)
    await expect(reserveEpsilon(LDP_EPSILON_BUDGET + 0.1)).rejects.toThrow(/must be positive/)

    await putRecord('ydu-shield-epsilon-budget', 'accounting', { version: 1, spent: -1 }, 'cohort-releases')
    await expect(getEpsilonSpent()).rejects.toThrow(/invalid/)
    await expect(reserveEpsilon(1)).rejects.toThrow(/invalid/)
  })
})

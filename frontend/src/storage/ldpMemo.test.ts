import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { commitLdpRelease, ldpMemoSize, planLdpRelease, resetLdpMemo } from './ldpMemo'
import { getEpsilonSpent, resetEpsilonBudget } from './epsilonBudget'
import { LDP_EPSILON_BUDGET } from '../core/ldp'
import type { CohortVector } from '../core/minimizer'

const base: CohortVector = { income_band: '10-20L', dti_bucket: 'medium', credit_tier: 'near-prime', city_tier: 'tier1', loan_purpose: 'education' }

describe('memoized randomized response', () => {
  beforeEach(async () => {
    await resetEpsilonBudget()
    await resetLdpMemo()
  })

  it('charges epsilon once and replays the identical vector for free', async () => {
    const first = await planLdpRelease(base)
    expect(first.cost).toBeCloseTo(1, 9)
    await commitLdpRelease(first)
    expect(await getEpsilonSpent()).toBeCloseTo(1, 9)

    for (let i = 0; i < 25; i++) {
      const again = await planLdpRelease(base)
      expect(again.vector).toEqual(first.vector)
      expect(again.cost).toBe(0)
      await commitLdpRelease(again)
    }
    expect(await getEpsilonSpent()).toBeCloseTo(1, 9)
  })

  it('does not persist or charge a plan that is never committed', async () => {
    await planLdpRelease(base)
    expect(await ldpMemoSize()).toBe(0)
    expect(await getEpsilonSpent()).toBe(0)
  })

  it('charges only for the field that changed', async () => {
    await commitLdpRelease(await planLdpRelease(base))
    const changed = await planLdpRelease({ ...base, city_tier: 'metro' })
    expect(changed.freshFields).toBe(1)
    expect(changed.replayedFields).toBe(4)
    expect(changed.cost).toBeCloseTo(0.2, 9)
    await commitLdpRelease(changed)
    expect(await getEpsilonSpent()).toBeCloseTo(1.2, 9)
  })

  it('still enforces the total budget and never overspends', async () => {
    const values = ['0-5L', '5-10L', '10-20L', '20L+'] as const
    const dti = ['low', 'medium', 'high'] as const
    let blocked = false
    for (const income of values) for (const d of dti) {
      try {
        await commitLdpRelease(await planLdpRelease({ ...base, income_band: income, dti_bucket: d, city_tier: d === 'low' ? 'metro' : 'tier2', loan_purpose: income === '0-5L' ? 'home' : 'business', credit_tier: d === 'high' ? 'subprime' : 'prime' }))
      } catch { blocked = true }
    }
    expect(await getEpsilonSpent()).toBeLessThanOrEqual(LDP_EPSILON_BUDGET + 1e-9)
    expect(blocked || (await getEpsilonSpent()) <= LDP_EPSILON_BUDGET).toBe(true)
  })

  it('stores no plaintext truth in the memo database', async () => {
    await commitLdpRelease(await planLdpRelease(base))
    const dump = JSON.stringify(await (await import('./idb')).getRecord('ydu-shield-ldp-memo', 'memo', 'state'))
    expect(dump).not.toContain('income_band')
    expect(dump).not.toContain('10-20L|')
  })

  it('fails closed if another tab memoized a conflicting draw', async () => {
    const a = await planLdpRelease(base)
    // Force a conflict: pre-populate the memo with different draws for every planned id.
    const { putRecord } = await import('./idb')
    const conflicting = Object.fromEntries(Object.keys(a.newEntries).map((id) => [id, a.newEntries[id] + '-other']))
    await putRecord('ydu-shield-ldp-memo', 'memo', { version: 1, entries: conflicting }, 'state')
    await expect(commitLdpRelease(a)).rejects.toThrow(/another tab/)
    expect(await getEpsilonSpent()).toBe(0)
  })

  it('does not double-charge if another tab commits the same planned entries first', async () => {
    const a = await planLdpRelease(base)
    const b = await planLdpRelease(base)
    expect(await commitLdpRelease(a)).toBeCloseTo(1, 9)
    await expect(commitLdpRelease(b)).rejects.toThrow(/another tab/)
    expect(await getEpsilonSpent()).toBeCloseTo(1, 9)
  })
})

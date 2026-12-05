import { beforeEach, describe, expect, it } from 'vitest'
import { SAMPLE_PROFILE, type FinanceProfile } from '../core/model'
import { clearProfile, loadProfile, saveProfile } from './profileStorage'

describe('encrypted profile storage', () => {
  beforeEach(async () => {
    await clearProfile()
  })

  it('saves and reloads profiles even when individual fields are cleared with undefined', async () => {
    await saveProfile(SAMPLE_PROFILE)
    const clearedFieldProfile: FinanceProfile = {
      ...SAMPLE_PROFILE,
      panNumber: undefined,
      monthlyIncome: undefined,
      region: undefined,
    }

    await expect(saveProfile(clearedFieldProfile)).resolves.toBeUndefined()
    const loaded = await loadProfile()
    expect(loaded).not.toBeNull()
    expect(loaded?.panNumber).toBeUndefined()
    expect(loaded?.monthlyIncome).toBeUndefined()
    expect(loaded?.region).toBeUndefined()
    expect(loaded?.monthlySpending).toBe(SAMPLE_PROFILE.monthlySpending)
  })

  it('rejects unknown or invalid profile fields', async () => {
    await expect(saveProfile({ ...SAMPLE_PROFILE, unknownField: 'bad' } as FinanceProfile)).rejects.toThrow(
      'failed local schema validation',
    )
    await expect(saveProfile({ ...SAMPLE_PROFILE, monthlyIncome: -100 })).rejects.toThrow(
      'failed local schema validation',
    )
  })
})

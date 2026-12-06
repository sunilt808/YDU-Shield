import { beforeEach, describe, expect, it } from 'vitest'
import { SAMPLE_PROFILE, type FinanceProfile } from '../core/model'
import {
  clearProfile,
  disablePassphraseProtection,
  enablePassphraseProtection,
  hasPassphraseVault,
  isPassphraseUnlocked,
  loadProfile,
  lockProfileVault,
  saveProfile,
  unlockProfileVault,
  VaultLockedError,
} from './profileStorage'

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

  it('protects vault with a PBKDF2 passphrase, deletes the IDB key, and locks across sessions', async () => {
    await saveProfile(SAMPLE_PROFILE)
    await enablePassphraseProtection('correct horse battery', SAMPLE_PROFILE)
    expect(await hasPassphraseVault()).toBe(true)
    expect(isPassphraseUnlocked()).toBe(true)

    const { getRecord } = await import('./idb')
    expect(await getRecord('ydu-shield-crypto-keys', 'keys', 'vault-aes-256')).toBeUndefined()
    const envelope = await getRecord<{ version: number; salt?: Uint8Array }>('ydu-shield-private-vault', 'encrypted-profile', 'current')
    expect(envelope?.version).toBe(3)
    expect(envelope?.salt).toBeInstanceOf(Uint8Array)

    lockProfileVault()
    expect(isPassphraseUnlocked()).toBe(false)
    await expect(loadProfile()).rejects.toBeInstanceOf(VaultLockedError)
    await expect(saveProfile({ ...SAMPLE_PROFILE, monthlyIncome: 99_000 })).rejects.toBeInstanceOf(VaultLockedError)
    await expect(unlockProfileVault('wrong passphrase')).rejects.toThrow(/Incorrect passphrase/)

    const unlocked = await unlockProfileVault('correct horse battery')
    expect(unlocked).toEqual(SAMPLE_PROFILE)
    expect(isPassphraseUnlocked()).toBe(true)

    await disablePassphraseProtection(unlocked)
    expect(await hasPassphraseVault()).toBe(false)
    const downgraded = await getRecord<{ version: number }>('ydu-shield-private-vault', 'encrypted-profile', 'current')
    expect(downgraded?.version).toBe(2)
    expect(await loadProfile()).toEqual(SAMPLE_PROFILE)
  })
})

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendLedger, clearLedger, createLedgerExport, getAllEntries, verifyChain, verifyMerkleProof } from './ledger'
import { clearLedgerHmacKey } from '../storage/cryptoKeyStore'
import { clearRecords, getRecord, putRecord } from '../storage/idb'
import { clearProfile, loadProfile, saveProfile } from '../storage/profileStorage'
import { getVaultAesKey } from '../storage/cryptoKeyStore'
import type { PolicyResult } from './policy'
import type { LedgerEntry } from './ledger'
import type { FinanceProfile } from './model'

const ledgerDb = 'ydu-shield-egress-ledger'
const policy: PolicyResult = {
  decision: 'LOCAL_ONLY',
  reason: 'Local calculation.',
  fieldsUsed: ['exact_income'],
  fieldsToTransmit: [],
  blockedFields: [],
  computedLocally: ['exact_income'],
  timestamp: '2026-12-05T00:00:00.000Z',
}

beforeEach(async () => {
  await clearRecords(ledgerDb, 'entries')
  await clearLedgerHmacKey()
  await clearProfile()
})

describe('encrypted local profile vault', () => {
  it('stores ciphertext rather than profile fields and restores the profile', async () => {
    const profile: FinanceProfile = { monthlyIncome: 85_000, panNumber: 'ABCDE1234F' }
    await expect(saveProfile(profile)).resolves.toBeUndefined()
    const envelope = await getRecord<Record<string, unknown>>(
      'ydu-shield-private-vault',
      'encrypted-profile',
      'current',
    )
    expect(envelope?.version).toBe(2)
    expect(JSON.stringify(envelope)).not.toContain('ABCDE1234F')
    expect(JSON.stringify(envelope)).not.toContain('panNumber')
    expect(await loadProfile()).toEqual(profile)
  })

  it('migrates a legacy profile to authenticated v2 encryption', async () => {
    const profile: FinanceProfile = { monthlyIncome: 85_000, region: 'metro' }
    const key = await getVaultAesKey()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const clear = new TextEncoder().encode(JSON.stringify(profile))
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, clear)
    await putRecord(
      'ydu-shield-private-vault',
      'encrypted-profile',
      { version: 1, iv, ciphertext },
      'current',
    )

    await expect(loadProfile()).resolves.toEqual(profile)
    await expect(getRecord<{ version: number }>(
      'ydu-shield-private-vault',
      'encrypted-profile',
      'current',
    )).resolves.toMatchObject({ version: 2 })
  })

  it('rejects invalid profile data and reports vault authentication failures', async () => {
    await expect(saveProfile({ monthlyIncome: Number.NaN })).rejects.toThrow('schema validation')
    await putRecord(
      'ydu-shield-private-vault',
      'encrypted-profile',
      { version: 2, iv: crypto.getRandomValues(new Uint8Array(12)), ciphertext: new ArrayBuffer(16) },
      'current',
    )
    await expect(loadProfile()).rejects.toThrow('decryption failed')
  })
})

describe('authenticated hash and Merkle ledger', () => {
  it('verifies the chain and exported inclusion proofs', async () => {
    for (let index = 0; index < 7; index += 1) {
      await appendLedger(`operation_${index}`, policy, { index }, 'completed')
    }
    expect(await verifyChain()).toBe(true)
    const exported = await createLedgerExport()
    expect(exported.version).toBe(2)
    expect(exported.size).toBe(7)
    for (const entry of exported.entries) {
      expect(await verifyMerkleProof(entry.leafHash, entry.inclusionProof, exported.merkleRoot)).toBe(true)
    }
  })

  it('detects mutation of a displayed reason field', async () => {
    await appendLedger('tamper_test', policy, {}, 'completed')
    const [entry] = await getAllEntries()
    await putRecord(ledgerDb, 'entries', { ...entry, reason: 'edited after signing' } satisfies LedgerEntry)
    expect(await verifyChain()).toBe(false)
  })

  it('detects a forged HMAC signature', async () => {
    await appendLedger('signature_test', policy, {}, 'completed')
    const [entry] = await getAllEntries()
    await putRecord(ledgerDb, 'entries', { ...entry, hmac: '00'.repeat(32) })
    expect(await verifyChain()).toBe(false)
  })
})

afterEach(async () => {
  await clearLedger()
})

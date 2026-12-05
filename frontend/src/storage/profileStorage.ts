import type { FinanceProfile } from '../core/model'
import { clearVaultAesKey, getVaultAesKey } from './cryptoKeyStore'
import { clearRecords, getRecord, openStore, putRecord } from './idb'

const DATABASE = 'ydu-shield-private-vault'
const STORE = 'encrypted-profile'
const PROFILE_ID = 'current'
const SESSION_MARKER = 'ydu-shield-profile-present'

type VaultEnvelope = { version: 1; iv: Uint8Array; ciphertext: ArrayBuffer }
let profileWrites: Promise<unknown> = Promise.resolve()

export async function loadProfile(): Promise<FinanceProfile | null> {
  try {
    const stored = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
    if (!stored || stored.version !== 1) return null
    const key = await getVaultAesKey()
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv }, key, stored.ciphertext)
    return JSON.parse(new TextDecoder().decode(clear)) as FinanceProfile
  } catch {
    return null
  }
}

export function saveProfile(profile: FinanceProfile): Promise<boolean> {
  const task = profileWrites.then(async () => {
    try {
      const key = await getVaultAesKey()
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const clear = new TextEncoder().encode(JSON.stringify(profile))
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, clear)
      await putRecord(DATABASE, STORE, { version: 1, iv, ciphertext } satisfies VaultEnvelope, PROFILE_ID)
      try { sessionStorage.setItem(SESSION_MARKER, String(Object.keys(profile).length)) } catch { /* IndexedDB remains the source of truth. */ }
      return true
    } catch {
      return false
    }
  })
  profileWrites = task.catch(() => undefined)
  return task
}

export async function clearProfile(): Promise<void> {
  await profileWrites.catch(() => undefined)
  await clearRecords(DATABASE, STORE).catch(() => undefined)
  await clearVaultAesKey()
  try {
    sessionStorage.removeItem(SESSION_MARKER)
  } catch {
    // Storage may be disabled by the browser.
  }
}

export async function initializeProfileDatabase(): Promise<void> {
  await openStore(DATABASE, STORE)
}

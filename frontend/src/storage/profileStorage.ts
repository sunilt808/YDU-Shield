import type { FinanceProfile } from '../core/model'
import { clearVaultAesKey, getVaultAesKey } from './cryptoKeyStore'
import { clearRecords, getRecord, openStore, putRecord } from './idb'

const DATABASE = 'ydu-shield-private-vault'
const STORE = 'encrypted-profile'
const PROFILE_ID = 'current'
const SESSION_MARKER = 'ydu-shield-profile-present'

type VaultEnvelope =
  | { version: 1 | 2; iv: Uint8Array; ciphertext: ArrayBuffer }
  | { version: 3; iv: Uint8Array; salt: Uint8Array; iterations: number; ciphertext: ArrayBuffer }

export class VaultLockedError extends Error {
  constructor() {
    super('Profile vault is locked with a passphrase. Unlock it to load or edit local fields.')
    this.name = 'VaultLockedError'
  }
}

export const VAULT_PBKDF2_ITERATIONS = 210_000

let profileWrites: Promise<unknown> = Promise.resolve()
let passphraseState: { key: CryptoKey; salt: Uint8Array; iterations: number } | null = null
const PROFILE_AAD = new TextEncoder().encode('ydu-shield-private-vault:profile:v2')
const PROFILE_AAD_V3 = new TextEncoder().encode('ydu-shield-private-vault:profile:v3')
const NUMERIC_FIELDS = new Set(['monthlyIncome', 'monthlySpending', 'liquidSavings', 'monthlyDebt', 'creditCeiling', 'creditOutstanding', 'deductions', 'loanAmount'])
const STRING_FIELDS = new Set(['panNumber', 'accountNumber'])
const KNOWN_FIELDS = new Set([...NUMERIC_FIELDS, ...STRING_FIELDS, 'region', 'goal'])

async function derivePassphraseKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export function isPassphraseUnlocked(): boolean {
  return passphraseState !== null
}

export async function hasPassphraseVault(): Promise<boolean> {
  const stored = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
  return stored?.version === 3 || passphraseState !== null
}

function stripUndefinedFields(profile: FinanceProfile): FinanceProfile {
  return Object.fromEntries(
    Object.entries(profile).filter(([, entry]) => entry !== undefined),
  ) as FinanceProfile
}

function isFinanceProfile(value: unknown): value is FinanceProfile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  for (const [field, entry] of Object.entries(record)) {
    if (!KNOWN_FIELDS.has(field)) return false
    if (entry === undefined) continue
    if (NUMERIC_FIELDS.has(field) && typeof entry === 'number' && Number.isFinite(entry) && entry >= 0) continue
    if (STRING_FIELDS.has(field) && typeof entry === 'string') continue
    if (field === 'region' && (entry === 'metro' || entry === 'tier1' || entry === 'tier2')) continue
    if (field === 'goal' && ['home', 'vehicle', 'education', 'personal', 'business'].includes(String(entry))) continue
    return false
  }
  return true
}

export async function loadProfile(): Promise<FinanceProfile | null> {
  const stored = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
  if (!stored) return null
  if (stored.version !== 1 && stored.version !== 2 && stored.version !== 3) {
    throw new Error('Unsupported encrypted profile version.')
  }
  if (stored.version === 3 && !passphraseState) throw new VaultLockedError()
  const key = stored.version === 3 ? passphraseState!.key : await getVaultAesKey()
  let clear: ArrayBuffer
  try {
    const params = stored.version === 3
      ? { name: 'AES-GCM', iv: stored.iv, additionalData: PROFILE_AAD_V3 }
      : stored.version === 2
        ? { name: 'AES-GCM', iv: stored.iv, additionalData: PROFILE_AAD }
        : { name: 'AES-GCM', iv: stored.iv }
    clear = await crypto.subtle.decrypt(params, key, stored.ciphertext)
  } catch {
    throw new Error('Profile vault decryption failed; local profile data was not loaded.')
  }
  const profile: unknown = JSON.parse(new TextDecoder().decode(clear))
  if (!isFinanceProfile(profile)) throw new Error('Encrypted profile failed local schema validation.')
  if (stored.version === 1) await saveProfile(profile)
  return profile
}

function writeProfile(profile: FinanceProfile, allowDowngrade = false): Promise<void> {
  if (!isFinanceProfile(profile)) return Promise.reject(new Error('Profile data failed local schema validation and was not saved.'))
  const sanitized = stripUndefinedFields(profile)
  const task = profileWrites.then(async () => {
    if (!passphraseState && !allowDowngrade) {
      const existing = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
      if (existing?.version === 3) throw new VaultLockedError()
    }
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const clear = new TextEncoder().encode(JSON.stringify(sanitized))
    if (passphraseState) {
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: PROFILE_AAD_V3 },
        passphraseState.key,
        clear,
      )
      await putRecord(DATABASE, STORE, {
        version: 3, iv, salt: passphraseState.salt, iterations: passphraseState.iterations, ciphertext,
      }, PROFILE_ID)
    } else {
      const key = await getVaultAesKey()
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: PROFILE_AAD }, key, clear)
      await putRecord(DATABASE, STORE, { version: 2, iv, ciphertext }, PROFILE_ID)
    }
    try { sessionStorage.setItem(SESSION_MARKER, String(Object.keys(sanitized).length)) } catch { /* IndexedDB remains the source of truth. */ }
  })
  profileWrites = task.catch(() => undefined)
  return task
}

export function saveProfile(profile: FinanceProfile): Promise<void> {
  return writeProfile(profile, false)
}

export async function enablePassphraseProtection(passphrase: string, currentProfile: FinanceProfile): Promise<void> {
  if (passphrase.length < 8) throw new Error('Use a passphrase of at least 8 characters.')
  if (!isFinanceProfile(currentProfile)) throw new Error('Profile data failed local schema validation and was not saved.')
  const existing = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
  if (existing?.version === 3 && !passphraseState) throw new VaultLockedError()
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await derivePassphraseKey(passphrase, salt, VAULT_PBKDF2_ITERATIONS)
  passphraseState = { key, salt, iterations: VAULT_PBKDF2_ITERATIONS }
  await writeProfile(currentProfile)
  await clearVaultAesKey()
}

export async function unlockProfileVault(passphrase: string): Promise<FinanceProfile> {
  const stored = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
  if (!stored || stored.version !== 3) throw new Error('No passphrase-protected vault was found.')
  if (!Number.isInteger(stored.iterations) || stored.iterations < 100_000 || stored.iterations > 1_000_000) {
    throw new Error('Stored passphrase parameters are invalid.')
  }
  const key = await derivePassphraseKey(passphrase, stored.salt, stored.iterations)
  let clear: ArrayBuffer
  try {
    clear = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: stored.iv, additionalData: PROFILE_AAD_V3 },
      key,
      stored.ciphertext,
    )
  } catch {
    throw new Error('Incorrect passphrase; vault remains locked.')
  }
  const profile: unknown = JSON.parse(new TextDecoder().decode(clear))
  if (!isFinanceProfile(profile)) throw new Error('Encrypted profile failed local schema validation.')
  passphraseState = { key, salt: stored.salt, iterations: stored.iterations }
  return profile
}

export function lockProfileVault(): void {
  passphraseState = null
}

export async function disablePassphraseProtection(currentProfile: FinanceProfile): Promise<void> {
  const existing = await getRecord<VaultEnvelope>(DATABASE, STORE, PROFILE_ID)
  if (existing?.version === 3 && !passphraseState) throw new VaultLockedError()
  passphraseState = null
  await writeProfile(currentProfile, true)
}

export async function clearProfile(): Promise<void> {
  passphraseState = null
  await profileWrites
  await clearVaultAesKey()
  await clearRecords(DATABASE, STORE)
  try {
    sessionStorage.removeItem(SESSION_MARKER)
  } catch {
    // Storage may be disabled by the browser.
  }
}

export async function initializeProfileDatabase(): Promise<void> {
  await openStore(DATABASE, STORE)
}

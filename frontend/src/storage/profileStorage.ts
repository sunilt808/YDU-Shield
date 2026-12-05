import type { FinanceProfile } from '../core/model'
import { clearVaultAesKey, getVaultAesKey } from './cryptoKeyStore'
import { clearRecords, getRecord, openStore, putRecord } from './idb'

const DATABASE = 'ydu-shield-private-vault'
const STORE = 'encrypted-profile'
const PROFILE_ID = 'current'
const SESSION_MARKER = 'ydu-shield-profile-present'

type VaultEnvelope = { version: 1 | 2; iv: Uint8Array; ciphertext: ArrayBuffer }
let profileWrites: Promise<unknown> = Promise.resolve()
const PROFILE_AAD = new TextEncoder().encode('ydu-shield-private-vault:profile:v2')
const NUMERIC_FIELDS = new Set(['monthlyIncome', 'monthlySpending', 'liquidSavings', 'monthlyDebt', 'creditCeiling', 'creditOutstanding', 'deductions', 'loanAmount'])
const STRING_FIELDS = new Set(['panNumber', 'accountNumber'])
const KNOWN_FIELDS = new Set([...NUMERIC_FIELDS, ...STRING_FIELDS, 'region', 'goal'])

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
  if (stored.version !== 1 && stored.version !== 2) throw new Error('Unsupported encrypted profile version.')
  const key = await getVaultAesKey()
  let clear: ArrayBuffer
  try {
    clear = await crypto.subtle.decrypt(
      stored.version === 2 ? { name: 'AES-GCM', iv: stored.iv, additionalData: PROFILE_AAD } : { name: 'AES-GCM', iv: stored.iv },
      key,
      stored.ciphertext,
    )
  } catch {
    throw new Error('Profile vault decryption failed; local profile data was not loaded.')
  }
  const profile: unknown = JSON.parse(new TextDecoder().decode(clear))
  if (!isFinanceProfile(profile)) throw new Error('Encrypted profile failed local schema validation.')
  if (stored.version === 1) await saveProfile(profile)
  return profile
}

export function saveProfile(profile: FinanceProfile): Promise<void> {
  if (!isFinanceProfile(profile)) return Promise.reject(new Error('Profile data failed local schema validation and was not saved.'))
  const sanitized = stripUndefinedFields(profile)
  const task = profileWrites.then(async () => {
    const key = await getVaultAesKey()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const clear = new TextEncoder().encode(JSON.stringify(sanitized))
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: PROFILE_AAD }, key, clear)
    await putRecord(DATABASE, STORE, { version: 2, iv, ciphertext }, PROFILE_ID)
    try { sessionStorage.setItem(SESSION_MARKER, String(Object.keys(sanitized).length)) } catch { /* IndexedDB remains the source of truth. */ }
  })
  profileWrites = task.catch(() => undefined)
  return task
}

export async function clearProfile(): Promise<void> {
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

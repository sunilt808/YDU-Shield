import { deleteRecord, getRecord, putRecord } from './idb'

const KEY_DB = 'ydu-shield-crypto-keys'
const KEY_STORE = 'keys'
const pendingKeys = new Map<string, Promise<CryptoKey>>()

async function loadOrCreate(id: string, algorithm: AlgorithmIdentifier | RsaHashedKeyGenParams | EcKeyGenParams | HmacKeyGenParams, usages: KeyUsage[]): Promise<CryptoKey> {
  const pending = pendingKeys.get(id)
  if (pending) return pending
  const task = (async () => {
    const existing = await getRecord<CryptoKey>(KEY_DB, KEY_STORE, id)
    if (existing) {
      const algorithmName = typeof algorithm === 'string' ? algorithm : algorithm.name
      if (existing.algorithm.name !== algorithmName || existing.extractable || usages.some((usage) => !existing.usages.includes(usage))) {
        throw new Error(`Stored cryptographic key '${id}' does not meet the non-extractable key policy.`)
      }
      return existing
    }
    const generated = await crypto.subtle.generateKey(algorithm, false, usages)
    if (!(generated instanceof CryptoKey)) throw new Error(`Key generation for '${id}' did not produce a symmetric key.`)
    const key = generated
    await putRecord(KEY_DB, KEY_STORE, key, id)
    return key
  })()
  pendingKeys.set(id, task)
  try {
    return await task
  } finally {
    pendingKeys.delete(id)
  }
}

export function getVaultAesKey(): Promise<CryptoKey> {
  return loadOrCreate('vault-aes-256', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt'])
}

export function getLedgerHmacKey(): Promise<CryptoKey> {
  return loadOrCreate('ledger-hmac-sha-256', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign', 'verify'])
}

export async function clearVaultAesKey(): Promise<void> {
  await deleteRecord(KEY_DB, KEY_STORE, 'vault-aes-256')
}

export async function clearLedgerHmacKey(): Promise<void> {
  await deleteRecord(KEY_DB, KEY_STORE, 'ledger-hmac-sha-256')
}

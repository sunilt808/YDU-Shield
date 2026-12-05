import type { PolicyResult } from './policy'
import { getLedgerHmacKey } from '../storage/cryptoKeyStore'
import { clearRecords, listRecords, putRecord } from '../storage/idb'

export type LedgerEntry = {
  id: string
  previousHash: string
  currentHash: string
  hmac: string
  timestamp: string
  operationId: string
  decision: string
  reason: string
  fieldsTransmitted: string[]
  blockedFields: string[]
  payloadHash: string
  resultStatus: 'pending' | 'completed' | 'failed' | 'blocked'
}

const DATABASE = 'ydu-shield-egress-ledger'
const STORE = 'entries'
const GENESIS = '0'.repeat(64)
let writing: Promise<unknown> = Promise.resolve()

const toHex = (value: ArrayBuffer) => Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('')
const digest = async (value: string) => toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

function core(entry: Pick<LedgerEntry, 'operationId' | 'decision' | 'timestamp' | 'fieldsTransmitted' | 'blockedFields' | 'payloadHash'>) {
  return {
    operationId: entry.operationId,
    decision: entry.decision,
    timestamp: entry.timestamp,
    fieldsTransmitted: entry.fieldsTransmitted,
    blockedFields: entry.blockedFields,
    payloadHash: entry.payloadHash,
  }
}

function ordered(entries: LedgerEntry[]): LedgerEntry[] {
  return entries.sort((a, b) => a.id.localeCompare(b.id))
}

export function appendLedger(
  operationId: string,
  policy: PolicyResult,
  payload: unknown,
  resultStatus: LedgerEntry['resultStatus'],
): Promise<LedgerEntry> {
  const task = writing.then(async () => {
    const entries = ordered(await listRecords<LedgerEntry>(DATABASE, STORE))
    const previousHash = entries.length ? entries[entries.length - 1].currentHash : GENESIS
    const timestamp = policy.timestamp
    const payloadHash = await digest(JSON.stringify(payload ?? {}))
    const partial = {
      operationId,
      decision: policy.decision,
      timestamp,
      fieldsTransmitted: policy.fieldsToTransmit,
      blockedFields: policy.blockedFields,
      payloadHash,
    }
    const currentHash = await digest(previousHash + JSON.stringify(core(partial)))
    const key = await getLedgerHmacKey()
    const signed = `${previousHash}|${currentHash}|${resultStatus}`
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed))
    const id = `${String(entries.length + 1).padStart(10, '0')}-${Date.now()}-${crypto.randomUUID()}`
    const entry: LedgerEntry = {
      id,
      previousHash,
      currentHash,
      hmac: toHex(signature),
      ...partial,
      reason: policy.reason,
      resultStatus,
    }
    await putRecord(DATABASE, STORE, entry)
    return entry
  })
  writing = task.catch(() => undefined)
  return task
}

export async function getAllEntries(): Promise<LedgerEntry[]> {
  return ordered(await listRecords<LedgerEntry>(DATABASE, STORE))
}

export async function verifyChain(): Promise<boolean> {
  const entries = await getAllEntries()
  if (entries.length === 0) return true
  let previousHash = GENESIS
  const key = await getLedgerHmacKey()
  for (const entry of entries) {
    if (entry.previousHash !== previousHash) return false
    const currentHash = await digest(previousHash + JSON.stringify(core(entry)))
    if (entry.currentHash !== currentHash) return false
    const signature = new Uint8Array(entry.hmac.match(/.{2}/g)?.map((part) => parseInt(part, 16)) ?? [])
    const signed = `${previousHash}|${currentHash}|${entry.resultStatus}`
    if (!await crypto.subtle.verify('HMAC', key, signature, new TextEncoder().encode(signed))) return false
    previousHash = currentHash
  }
  return true
}

export async function clearLedger(): Promise<void> {
  await clearRecords(DATABASE, STORE)
}

export async function entryCount(): Promise<number> {
  return (await getAllEntries()).length
}

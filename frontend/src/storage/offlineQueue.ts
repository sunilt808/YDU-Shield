import { clearRecords, deleteRecord, getRecord, listRecords, openStore, putRecord } from './idb'

export interface QueuedOperation {
  id: string
  opId: string
  label: string
  payload: unknown
  queuedAt: string
  retries: number
  status?: 'pending' | 'needs_attention'
  nextAttemptAt?: string
  lastError?: string
  ldpEpsilon?: number
}

const DATABASE = 'ydu-shield-offline-queue'
const STORE = 'queue'
const MAX_RETRIES = 5
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000]

function jitteredDelay(baseDelayMs: number): number {
  const unit = typeof crypto !== 'undefined' && crypto.getRandomValues
    ? crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
    : Math.random()
  // Spread retries within +-20% so reconnecting clients do not herd onto the API together.
  return Math.round(baseDelayMs * (0.8 + unit * 0.4))
}

export async function enqueueOperation(item: Omit<QueuedOperation, 'retries'>): Promise<void> {
  await putRecord(DATABASE, STORE, { ...item, retries: 0, status: 'pending' })
}

export async function updateQueuedOperation(item: QueuedOperation): Promise<void> {
  await putRecord(DATABASE, STORE, item)
}

export async function markQueueNeedsAttention(id: string, lastError: string): Promise<void> {
  const item = await getRecord<QueuedOperation>(DATABASE, STORE, id)
  if (!item) return
  await putRecord(DATABASE, STORE, { ...item, status: 'needs_attention', nextAttemptAt: undefined, lastError })
}

export async function getQueuedOperations(): Promise<QueuedOperation[]> {
  return listRecords<QueuedOperation>(DATABASE, STORE)
}

export async function dequeueOperation(id: string): Promise<void> {
  await deleteRecord(DATABASE, STORE, id)
}

export async function incrementRetry(id: string, lastError?: string): Promise<void> {
  const item = await getRecord<QueuedOperation>(DATABASE, STORE, id)
  if (!item) return
  const retries = item.retries + 1
  const status = retries >= MAX_RETRIES ? 'needs_attention' : 'pending'
  const delay = jitteredDelay(RETRY_DELAYS_MS[Math.min(retries - 1, RETRY_DELAYS_MS.length - 1)])
  await putRecord(DATABASE, STORE, {
    ...item,
    retries,
    status,
    ...(status === 'pending' ? { nextAttemptAt: new Date(Date.now() + delay).toISOString() } : { nextAttemptAt: undefined }),
    ...(lastError ? { lastError } : {}),
  })
}

export async function clearQueue(): Promise<void> {
  await clearRecords(DATABASE, STORE)
}

export async function getQueueCount(): Promise<number> {
  await openStore(DATABASE, STORE)
  const entries = await getQueuedOperations()
  return entries.length
}

import { clearRecords, deleteRecord, getRecord, listRecords, openStore, putRecord } from './idb'

export interface QueuedOperation {
  id: string
  opId: string
  label: string
  payload: unknown
  queuedAt: string
  retries: number
}

const DATABASE = 'ydu-shield-offline-queue'
const STORE = 'queue'

export async function enqueueOperation(item: Omit<QueuedOperation, 'retries'>): Promise<void> {
  await putRecord(DATABASE, STORE, { ...item, retries: 0 })
}

export async function getQueuedOperations(): Promise<QueuedOperation[]> {
  return listRecords<QueuedOperation>(DATABASE, STORE)
}

export async function dequeueOperation(id: string): Promise<void> {
  await deleteRecord(DATABASE, STORE, id)
}

export async function incrementRetry(id: string): Promise<void> {
  const item = await getRecord<QueuedOperation>(DATABASE, STORE, id)
  if (item) await putRecord(DATABASE, STORE, { ...item, retries: item.retries + 1 })
}

export async function clearQueue(): Promise<void> {
  await clearRecords(DATABASE, STORE)
}

export async function getQueueCount(): Promise<number> {
  await openStore(DATABASE, STORE)
  const entries = await getQueuedOperations()
  return entries.length
}

import { getRecord, openStore, putRecord } from './idb'
import { LDP_EPSILON_BUDGET } from '../core/ldp'

type EpsilonRecord = { version: 1; spent: number }

const DATABASE = 'ydu-shield-epsilon-budget'
const STORE = 'accounting'
const KEY = 'cohort-releases'

function validSpent(record: EpsilonRecord | undefined): number {
  if (record === undefined) return 0
  if (record.version !== 1 || !Number.isFinite(record.spent) || record.spent < 0 || record.spent > LDP_EPSILON_BUDGET + 1e-9) {
    throw new Error('Stored epsilon budget is invalid; remote randomized releases are disabled.')
  }
  return record.spent
}

export async function getEpsilonSpent(): Promise<number> {
  return validSpent(await getRecord<EpsilonRecord>(DATABASE, STORE, KEY))
}

export async function reserveEpsilon(epsilon: number): Promise<number> {
  if (!Number.isFinite(epsilon) || epsilon <= 0 || epsilon > LDP_EPSILON_BUDGET) {
    throw new RangeError('The requested epsilon must be positive and within the configured privacy budget.')
  }
  const db = await openStore(DATABASE, STORE)
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const objectStore = transaction.objectStore(STORE)
    let updatedSpent: number | undefined
    let failure: Error | undefined
    const request = objectStore.get(KEY)

    request.onsuccess = () => {
      try {
        const spent = validSpent(request.result as EpsilonRecord | undefined)
        if (spent + epsilon > LDP_EPSILON_BUDGET + 1e-9) {
          failure = new Error(`Local epsilon budget exhausted: ${spent.toFixed(2)} of ${LDP_EPSILON_BUDGET} epsilon has been spent.`)
          transaction.abort()
          return
        }
        updatedSpent = spent + epsilon
        objectStore.put({ version: 1, spent: updatedSpent }, KEY)
      } catch (reason) {
        failure = reason instanceof Error ? reason : new Error(String(reason))
        transaction.abort()
      }
    }

    request.onerror = () => {
      failure = request.error ?? new Error('Unable to read the local epsilon budget.')
      transaction.abort()
    }
    transaction.oncomplete = () => {
      if (updatedSpent === undefined) reject(new Error('Epsilon reservation completed without an accounting record.'))
      else resolve(updatedSpent)
    }
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Unable to reserve epsilon in local storage.'))
    transaction.onerror = () => reject(failure ?? transaction.error ?? new Error('Unable to reserve epsilon in local storage.'))
  })
}

export async function resetEpsilonBudget(): Promise<void> {
  await putRecord(DATABASE, STORE, { version: 1, spent: 0 } satisfies EpsilonRecord, KEY)
}

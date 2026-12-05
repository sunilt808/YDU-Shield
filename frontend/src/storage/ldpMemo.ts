import { deleteRecord, getRecord, putRecord } from './idb'
import { getLedgerHmacKey } from './cryptoKeyStore'
import { LDP_FIELD_NAMES, LDP_RELEASE_EPSILON, randomizeField } from '../core/ldp'
import { getEpsilonSpent, reserveEpsilon } from './epsilonBudget'
import type { CohortVector } from '../core/minimizer'

/**
 * Memoized ("permanent") randomized response.
 *
 * Re-randomizing the same true value on every click leaks more each time: an observer who sees
 * k independent draws can majority-vote the truth. Here each (field, true value) pair is randomized
 * once, remembered under a keyed hash, and replayed verbatim. A replay reveals nothing new, so it
 * costs 0 epsilon. Only a genuinely new (field, value) pair is charged epsilon / fields.
 */

const DATABASE = 'ydu-shield-ldp-memo'
const STORE = 'memo'
const KEY = 'state'

type MemoState = { version: 1; entries: Record<string, string> }
export type LdpReleasePlan = {
  vector: CohortVector
  /** epsilon that must be reserved before this release may leave the device (0 on a full replay) */
  cost: number
  newEntries: Record<string, string>
  replayedFields: number
  freshFields: number
}

function emptyState(): MemoState {
  return { version: 1, entries: {} }
}

function parse(value: unknown): MemoState {
  if (value === undefined) return emptyState()
  const record = value as { version?: unknown; entries?: unknown }
  if (!record || record.version !== 1 || typeof record.entries !== 'object' || record.entries === null || Array.isArray(record.entries)) {
    throw new Error('Stored randomized-response memo is invalid; randomized releases are disabled.')
  }
  for (const entry of Object.values(record.entries as Record<string, unknown>)) {
    if (typeof entry !== 'string') throw new Error('Stored randomized-response memo is invalid; randomized releases are disabled.')
  }
  return { version: 1, entries: { ...(record.entries as Record<string, string>) } }
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function memoKey(field: string, value: string, epsilonPerField: number): Promise<string> {
  const key = await getLedgerHmacKey()
  const message = new TextEncoder().encode(`ldp-memo|v1|${epsilonPerField}|${field}|${value}`)
  return toHex(await crypto.subtle.sign('HMAC', key, message))
}

function withLock<T>(action: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request('ydu-shield-ldp-memo', action) : action()
}

/** Builds the randomized vector for a release. Nothing is persisted or charged until commit. */
export function planLdpRelease(vector: CohortVector, epsilonTotal = LDP_RELEASE_EPSILON): Promise<LdpReleasePlan> {
  return withLock(async () => {
    const state = parse(await getRecord<unknown>(DATABASE, STORE, KEY))
    const epsilonPerField = epsilonTotal / LDP_FIELD_NAMES.length
    const out = {} as Record<string, string>
    const newEntries: Record<string, string> = {}
    let replayed = 0
    for (const field of LDP_FIELD_NAMES) {
      const truth = vector[field] as string
      const id = await memoKey(field, truth, epsilonPerField)
      const remembered = state.entries[id]
      if (remembered !== undefined) {
        out[field] = remembered
        replayed += 1
      } else {
        const draw = randomizeField(field, truth as never, epsilonPerField) as string
        out[field] = draw
        newEntries[id] = draw
      }
    }
    const fresh = Object.keys(newEntries).length
    return { vector: out as unknown as CohortVector, cost: fresh * epsilonPerField, newEntries, replayedFields: replayed, freshFields: fresh }
  })
}

/** Reserves epsilon, then persists the new draws. Returns the composed epsilon spent so far. */
export function commitLdpRelease(plan: LdpReleasePlan): Promise<number> {
  return withLock(async () => {
    if (plan.cost === 0) return getEpsilonSpent()
    const state = parse(await getRecord<unknown>(DATABASE, STORE, KEY))
    // A concurrent tab may have memoized any of these entries since we planned. Releasing
    // two plans would hand an observer two draws or double-charge epsilon, so fail closed and let the caller re-plan.
    for (const id of Object.keys(plan.newEntries)) {
      if (state.entries[id] !== undefined) {
        throw new Error('Randomized response memo changed in another tab; retry the operation.')
      }
    }
    const spent = await reserveEpsilon(plan.cost)
    for (const [id, draw] of Object.entries(plan.newEntries)) state.entries[id] = draw
    await putRecord(DATABASE, STORE, state, KEY)
    return spent
  })
}

export async function ldpMemoSize(): Promise<number> {
  return Object.keys(parse(await getRecord<unknown>(DATABASE, STORE, KEY)).entries).length
}

export async function resetLdpMemo(): Promise<void> {
  await deleteRecord(DATABASE, STORE, KEY)
}

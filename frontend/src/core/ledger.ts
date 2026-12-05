import type { PolicyResult } from './policy'
import { getLedgerHmacKey } from '../storage/cryptoKeyStore'
import { clearRecords, listRecords, putRecord } from '../storage/idb'

export type MerkleProofStep = { sibling: string; side: 'left' | 'right' }

export type LedgerEntry = {
  id: string
  previousHash: string
  currentHash: string
  leafHash: string
  merkleRoot: string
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

export type LedgerExport = {
  version: 2
  size: number
  merkleRoot: string
  entries: Array<LedgerEntry & { inclusionProof: MerkleProofStep[] }>
}

const DATABASE = 'ydu-shield-egress-ledger'
const STORE = 'entries'
const GENESIS = '0'.repeat(64)
let writing: Promise<unknown> = Promise.resolve()

const toHex = (value: ArrayBuffer) => Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('')
const digest = async (value: string) => toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

function content(entry: Pick<LedgerEntry,
  'id' | 'previousHash' | 'operationId' | 'decision' | 'reason' | 'timestamp'
  | 'fieldsTransmitted' | 'blockedFields' | 'payloadHash' | 'resultStatus'
>) {
  return {
    id: entry.id,
    previousHash: entry.previousHash,
    operationId: entry.operationId,
    decision: entry.decision,
    reason: entry.reason,
    timestamp: entry.timestamp,
    fieldsTransmitted: entry.fieldsTransmitted,
    blockedFields: entry.blockedFields,
    payloadHash: entry.payloadHash,
    resultStatus: entry.resultStatus,
  }
}

function ordered(entries: LedgerEntry[]): LedgerEntry[] {
  return entries.sort((a, b) => a.id.localeCompare(b.id))
}

async function merkleLayers(leaves: string[]): Promise<string[][]> {
  if (!leaves.length) return [[await digest('')]]
  const layers = [leaves]
  while (layers[layers.length - 1].length > 1) {
    const current = layers[layers.length - 1]
    const next: string[] = []
    for (let index = 0; index < current.length; index += 2) {
      const left = current[index]
      const right = current[index + 1] ?? left
      next.push(await digest(left + right))
    }
    layers.push(next)
  }
  return layers
}

async function merkleRoot(leaves: string[]): Promise<string> {
  const layers = await merkleLayers(leaves)
  return layers[layers.length - 1][0]
}

async function createInclusionProof(layers: string[][], leafIndex: number): Promise<MerkleProofStep[]> {
  const proof: MerkleProofStep[] = []
  let index = leafIndex
  for (const layer of layers.slice(0, -1)) {
    const siblingIndex = index ^ 1
    proof.push({
      sibling: layer[siblingIndex] ?? layer[index],
      side: siblingIndex < index ? 'left' : 'right',
    })
    index = Math.floor(index / 2)
  }
  return proof
}

export async function verifyMerkleProof(leaf: string, proof: MerkleProofStep[], root: string): Promise<boolean> {
  let value = leaf
  for (const step of proof) {
    value = await digest(step.side === 'left' ? step.sibling + value : value + step.sibling)
  }
  return value === root
}

async function addToFrontier(frontier: Array<string | undefined>, leaf: string): Promise<void> {
  let node = leaf
  let level = 0
  while (frontier[level]) {
    node = await digest(frontier[level]! + node)
    frontier[level] = undefined
    level += 1
  }
  frontier[level] = node
}

async function frontierRoot(frontier: Array<string | undefined>): Promise<string> {
  let root: string | undefined
  let rootLevel = 0
  for (let level = 0; level < frontier.length; level += 1) {
    const subtree = frontier[level]
    if (!subtree) continue
    if (root) {
      while (rootLevel < level) {
        root = await digest(root + root)
        rootLevel += 1
      }
      root = await digest(subtree + root)
      rootLevel = level + 1
    } else {
      root = subtree
      rootLevel = level
    }
  }
  return root ?? digest('')
}

export function appendLedger(
  operationId: string,
  policy: PolicyResult,
  payload: unknown,
  resultStatus: LedgerEntry['resultStatus'],
): Promise<LedgerEntry> {
  const task = writing.then(async () => {
    const append = async () => {
      const entries = ordered(await listRecords<LedgerEntry>(DATABASE, STORE))
      const previousHash = entries.length ? entries[entries.length - 1].currentHash : GENESIS
      const timestamp = policy.timestamp
      const payloadHash = await digest(JSON.stringify(payload ?? {}))
      const id = `${String(entries.length + 1).padStart(10, '0')}-${Date.now()}-${crypto.randomUUID()}`
      const partial = { id, previousHash, operationId, decision: policy.decision, reason: policy.reason,
        timestamp, fieldsTransmitted: policy.fieldsToTransmit, blockedFields: policy.blockedFields,
        payloadHash, resultStatus }
      const currentHash = await digest(previousHash + JSON.stringify(content(partial)))
      const leafHash = await digest(JSON.stringify({ ...content(partial), currentHash }))
      const leaves = [...entries.map((entry) => entry.leafHash), leafHash]
      const root = await merkleRoot(leaves)
      const key = await getLedgerHmacKey()
      const signed = `${previousHash}|${currentHash}|${leafHash}|${root}|${resultStatus}`
      const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed))
      const entry: LedgerEntry = {
        ...partial,
        currentHash,
        leafHash,
        merkleRoot: root,
        hmac: toHex(signature),
      }
      await putRecord(DATABASE, STORE, entry)
      return entry
    }
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    return locks ? locks.request('ydu-shield-ledger', append) : append()
  })
  writing = task.catch(() => undefined)
  return task
}

export async function getAllEntries(): Promise<LedgerEntry[]> {
  return ordered(await listRecords<LedgerEntry>(DATABASE, STORE))
}

export async function verifyChain(): Promise<boolean> {
  const entries = await getAllEntries()
  let previousHash = GENESIS
  const frontier: Array<string | undefined> = []
  const key = await getLedgerHmacKey()
  for (const entry of entries) {
    if (entry.previousHash !== previousHash) return false
    const expectedHash = await digest(previousHash + JSON.stringify(content(entry)))
    if (entry.currentHash !== expectedHash) return false
    const expectedLeaf = await digest(JSON.stringify({ ...content(entry), currentHash: entry.currentHash }))
    if (entry.leafHash !== expectedLeaf) return false
    await addToFrontier(frontier, entry.leafHash)
    const expectedRoot = await frontierRoot(frontier)
    if (entry.merkleRoot !== expectedRoot) return false
    const signature = new Uint8Array(entry.hmac.match(/.{2}/g)?.map((part) => parseInt(part, 16)) ?? [])
    const signed = `${previousHash}|${entry.currentHash}|${entry.leafHash}|${entry.merkleRoot}|${entry.resultStatus}`
    if (!await crypto.subtle.verify('HMAC', key, signature, new TextEncoder().encode(signed))) return false
    previousHash = entry.currentHash
  }
  return true
}

export async function createLedgerExport(): Promise<LedgerExport> {
  const entries = await getAllEntries()
  const leaves = entries.map((entry) => entry.leafHash)
  const layers = await merkleLayers(leaves)
  const root = layers[layers.length - 1][0]
  return {
    version: 2,
    size: entries.length,
    merkleRoot: root,
    entries: await Promise.all(entries.map(async (entry, index) => ({
      ...entry,
      inclusionProof: await createInclusionProof(layers, index),
    }))),
  }
}

export async function clearLedger(): Promise<void> {
  await clearRecords(DATABASE, STORE)
}

export async function entryCount(): Promise<number> {
  return (await getAllEntries()).length
}

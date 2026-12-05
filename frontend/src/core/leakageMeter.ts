import type { CohortVector } from './minimizer'
import { getRecord, putRecord } from '../storage/idb'

type Interval = { start: number; end: number }
type ProfileConstraints = {
  income: Interval
  dti: Interval
  utilization: Interval
  city: Interval
  purpose: Interval
}

const PROFILE_DOMAIN: ProfileConstraints = {
  income: { start: 0, end: 100 },
  dti: { start: 0, end: 200 },
  utilization: { start: 0, end: 300 },
  city: { start: 0, end: 3 },
  purpose: { start: 0, end: 5 },
}

const INCOME_INTERVALS: Record<CohortVector['income_band'], Interval> = {
  '0-5L': { start: 0, end: 5 },
  '5-10L': { start: 5, end: 10 },
  '10-20L': { start: 10, end: 20 },
  '20L+': { start: 20, end: 100 },
}
const DTI_INTERVALS: Record<CohortVector['dti_bucket'], Interval> = {
  low: { start: 0, end: 30 },
  medium: { start: 30, end: 50 },
  high: { start: 50, end: 200 },
}
const UTILIZATION_INTERVALS: Record<CohortVector['credit_tier'], Interval> = {
  unknown: { start: 0, end: 300 },
  prime: { start: 0, end: 30 },
  'near-prime': { start: 30, end: 60 },
  subprime: { start: 60, end: 300 },
}
const CITY_INDEX: Record<CohortVector['city_tier'], number> = { metro: 0, tier1: 1, tier2: 2 }
const PURPOSE_INDEX: Record<CohortVector['loan_purpose'], number> = {
  home: 0, vehicle: 1, education: 2, personal: 3, business: 4,
}

export const INITIAL_ENTROPY_BITS = Number(Math.log2(
  (PROFILE_DOMAIN.income.end - PROFILE_DOMAIN.income.start)
  * (PROFILE_DOMAIN.dti.end - PROFILE_DOMAIN.dti.start)
  * (PROFILE_DOMAIN.utilization.end - PROFILE_DOMAIN.utilization.start)
  * (PROFILE_DOMAIN.city.end - PROFILE_DOMAIN.city.start)
  * (PROFILE_DOMAIN.purpose.end - PROFILE_DOMAIN.purpose.start),
).toFixed(2))
export const MINIMUM_ENTROPY_BITS = 6

type PersistedLeakageState = {
  version: 1
  constraints: ProfileConstraints
  emittedVectorKeys: string[]
}

const DATABASE = 'ydu-shield-qif-budget'
const STORE = 'budget'
const KEY = 'state'
const PROFILE_KEYS = ['income', 'dti', 'utilization', 'city', 'purpose'] as const
let constraints: ProfileConstraints = structuredClone(PROFILE_DOMAIN)
let emittedVectors = new Set<string>()
let writing: Promise<unknown> = Promise.resolve()

function initialState(): PersistedLeakageState {
  return { version: 1, constraints: structuredClone(PROFILE_DOMAIN), emittedVectorKeys: [] }
}

function withBudgetLock<T>(action: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks) return locks.request('ydu-shield-qif-budget', action)
  const task = writing.then(action)
  writing = task.catch(() => undefined)
  return task
}

function parseState(value: unknown): PersistedLeakageState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Stored QIF budget is invalid; remote cohort queries are disabled.')
  }
  const record = value as Record<string, unknown>
  const savedConstraints = record.constraints
  const emitted = record.emittedVectorKeys
  if (record.version !== 1 || !savedConstraints || typeof savedConstraints !== 'object' ||
      Array.isArray(savedConstraints) || !Array.isArray(emitted) ||
      emitted.some((key) => typeof key !== 'string')) {
    throw new Error('Stored QIF budget is invalid; remote cohort queries are disabled.')
  }
  const parsed = {} as ProfileConstraints
  const constraintRecord = savedConstraints as Record<string, unknown>
  for (const key of PROFILE_KEYS) {
    const interval = constraintRecord[key]
    if (!interval || typeof interval !== 'object' || Array.isArray(interval)) {
      throw new Error('Stored QIF budget constraints are invalid; remote cohort queries are disabled.')
    }
    const bounds = interval as Record<string, unknown>
    const domain = PROFILE_DOMAIN[key]
    if (typeof bounds.start !== 'number' || !Number.isFinite(bounds.start) ||
        typeof bounds.end !== 'number' || !Number.isFinite(bounds.end) ||
        bounds.start < domain.start || bounds.end > domain.end || bounds.start > bounds.end) {
      throw new Error('Stored QIF budget constraints are invalid; remote cohort queries are disabled.')
    }
    parsed[key] = { start: bounds.start, end: bounds.end }
  }
  return { version: 1, constraints: parsed, emittedVectorKeys: emitted as string[] }
}

function applyState(state: PersistedLeakageState): void {
  constraints = structuredClone(state.constraints)
  emittedVectors = new Set(state.emittedVectorKeys)
}

async function loadState(): Promise<PersistedLeakageState> {
  const stored = await getRecord<unknown>(DATABASE, STORE, KEY)
  return stored === undefined ? initialState() : parseState(stored)
}

async function saveState(): Promise<void> {
  await putRecord(DATABASE, STORE, {
    version: 1,
    constraints,
    emittedVectorKeys: [...emittedVectors],
  } satisfies PersistedLeakageState, KEY)
}

export async function initializeLeakageBudget(): Promise<void> {
  await withBudgetLock(async () => {
    const state = await loadState()
    applyState(state)
    if (await getRecord<unknown>(DATABASE, STORE, KEY) === undefined) await saveState()
  })
}

function keyOf(vector: CohortVector): string {
  return [vector.income_band, vector.dti_bucket, vector.credit_tier, vector.city_tier, vector.loan_purpose].join('|')
}

function intervalsFor(vector: CohortVector): ProfileConstraints {
  const city = CITY_INDEX[vector.city_tier]
  const purpose = PURPOSE_INDEX[vector.loan_purpose]
  return {
    income: INCOME_INTERVALS[vector.income_band],
    dti: DTI_INTERVALS[vector.dti_bucket],
    utilization: UTILIZATION_INTERVALS[vector.credit_tier],
    city: { start: city, end: city + 1 },
    purpose: { start: purpose, end: purpose + 1 },
  }
}

function intersect(left: ProfileConstraints, right: ProfileConstraints): ProfileConstraints {
  return Object.fromEntries(
    (Object.keys(left) as Array<keyof ProfileConstraints>).map((key) => [
      key,
      { start: Math.max(left[key].start, right[key].start), end: Math.min(left[key].end, right[key].end) },
    ]),
  ) as ProfileConstraints
}

function supportSize(value: ProfileConstraints): number {
  return Object.values(value).reduce((size, interval) => size * Math.max(0, interval.end - interval.start), 1)
}

function entropyBits(value: ProfileConstraints): number {
  const count = supportSize(value)
  return count > 0 ? Math.log2(count) : 0
}

function candidateConstraints(candidate: CohortVector): ProfileConstraints {
  return intersect(constraints, intervalsFor(candidate))
}

export function projectRemainingEntropyBits(candidate: CohortVector): number {
  if (emittedVectors.has(keyOf(candidate))) return getLeakageSnapshot().remainingEntropyBits
  return Number(entropyBits(candidateConstraints(candidate)).toFixed(2))
}

export async function recordCohortEmission(candidate: CohortVector): Promise<number> {
  return withBudgetLock(async () => {
    applyState(await loadState())
    const key = keyOf(candidate)
    if (!emittedVectors.has(key)) {
      const nextConstraints = candidateConstraints(candidate)
      if (entropyBits(nextConstraints) < MINIMUM_ENTROPY_BITS) {
        throw new Error('Privacy budget exhausted: this cohort query would reduce remaining min-entropy below the configured threshold.')
      }
      constraints = nextConstraints
      emittedVectors.add(key)
      await saveState()
    }
    return getLeakageSnapshot().remainingEntropyBits
  })
}

export function getLeakageSnapshot() {
  const remaining = Number(entropyBits(constraints).toFixed(2))
  return {
    initialEntropyBits: INITIAL_ENTROPY_BITS,
    remainingEntropyBits: remaining,
    leakedBits: Number((INITIAL_ENTROPY_BITS - remaining).toFixed(2)),
    uniqueVectorsEmitted: emittedVectors.size,
    boundaryTransitions: Math.max(0, emittedVectors.size - 1),
    budgetThresholdBits: MINIMUM_ENTROPY_BITS,
    budgetExhausted: remaining < MINIMUM_ENTROPY_BITS,
  }
}

export async function resetLeakageBudget(): Promise<void> {
  await withBudgetLock(async () => {
    applyState(initialState())
    await saveState()
  })
}

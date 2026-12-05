import type { CohortVector } from './minimizer'

export const INITIAL_ENTROPY_BITS = 22.52
export const MINIMUM_ENTROPY_BITS = 6

let emittedVectors: CohortVector[] = []
let lastVector: CohortVector | null = null
let transitions = 0

const keyOf = (vector: CohortVector) =>
  `${vector.income_band}|${vector.dti_bucket}|${vector.credit_tier}|${vector.city_tier}|${vector.loan_purpose}`

function remainingFor(vectors: CohortVector[], shifts: number): number {
  if (!vectors.length) return INITIAL_ENTROPY_BITS
  const latest = vectors[vectors.length - 1]
  const incomeCells = { '0-5L': 50, '5-10L': 50, '10-20L': 100, '20L+': 400 }[latest.income_band]
  const debtCells = { low: 30, medium: 20, high: 50 }[latest.dti_bucket]
  const creditCells = { prime: 30, 'near-prime': 30, subprime: 40 }[latest.credit_tier]
  return Math.max(0, Math.log2(incomeCells * debtCells * creditCells) - Math.max(0, vectors.length - 1) * 1.75 - shifts * 2.5)
}

export function projectRemainingEntropyBits(candidate: CohortVector): number {
  if (emittedVectors.some((vector) => keyOf(vector) === keyOf(candidate))) {
    return remainingFor(emittedVectors, transitions)
  }
  const extraTransitions = lastVector
    ? Number(lastVector.income_band !== candidate.income_band)
      + Number(lastVector.dti_bucket !== candidate.dti_bucket)
      + Number(lastVector.credit_tier !== candidate.credit_tier)
    : 0
  return remainingFor([...emittedVectors, candidate], transitions + extraTransitions)
}

export function recordCohortEmission(candidate: CohortVector): number {
  if (!emittedVectors.some((vector) => keyOf(vector) === keyOf(candidate))) {
    if (lastVector) {
      transitions += Number(lastVector.income_band !== candidate.income_band)
        + Number(lastVector.dti_bucket !== candidate.dti_bucket)
        + Number(lastVector.credit_tier !== candidate.credit_tier)
    }
    emittedVectors = [...emittedVectors, candidate]
    lastVector = candidate
  }
  return remainingFor(emittedVectors, transitions)
}

export function getLeakageSnapshot() {
  const remaining = remainingFor(emittedVectors, transitions)
  return {
    initialEntropyBits: INITIAL_ENTROPY_BITS,
    remainingEntropyBits: Number(remaining.toFixed(2)),
    leakedBits: Number((INITIAL_ENTROPY_BITS - remaining).toFixed(2)),
    uniqueVectorsEmitted: emittedVectors.length,
    boundaryTransitions: transitions,
    budgetThresholdBits: MINIMUM_ENTROPY_BITS,
    budgetExhausted: remaining < MINIMUM_ENTROPY_BITS,
  }
}

export function resetLeakageBudget() {
  emittedVectors = []
  lastVector = null
  transitions = 0
  return getLeakageSnapshot()
}

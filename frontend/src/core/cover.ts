import { operationEndpoints, postMinimized, validateEgress, isFirewallReady, type MinimizedRequest } from './egress'
import { randomCohortVector, randomIndex } from './ldp'
import type { PolicyResult } from './policy'

/**
 * Cover traffic: after a real cohort query, optionally send 1-2 decoy queries carrying uniformly random
 * vectors at randomized delays.
 *
 * What it does: the server (or anyone watching timing) can no longer assume that every request is a
 * real question, nor read query counts as a proxy for how often the user checks their finances.
 * Decoy vectors are drawn independently of the profile, so they carry zero information about it:
 * they spend no epsilon and no QIF budget by construction.
 *
 * What it does NOT do: hide the client IP. That needs an OHTTP relay (see docs/v2-roadmap.md).
 */

export const DECOY_MIN_DELAY_MS = 400
export const DECOY_MAX_DELAY_MS = 3000
export const DECOY_MAX_PER_QUERY = 2

const COHORT_OPERATIONS = ['benchmark_comparison', 'loan_eligibility', 'rate_percentile'] as const

export function decoyCount(): number {
  return 1 + randomIndex(DECOY_MAX_PER_QUERY)
}

export function decoyDelayMs(): number {
  return DECOY_MIN_DELAY_MS + randomIndex(DECOY_MAX_DELAY_MS - DECOY_MIN_DELAY_MS + 1)
}

export function buildDecoy(): MinimizedRequest {
  const operation = COHORT_OPERATIONS[randomIndex(COHORT_OPERATIONS.length)]
  return {
    operation_id: operation,
    schema_version: '1.0',
    request_id: crypto.randomUUID(),
    derived_inputs: randomCohortVector(),
  }
}

/** Sends one decoy through the same validated egress path as a real query. Never throws. */
export async function sendDecoy(policy: PolicyResult, signal?: AbortSignal): Promise<boolean> {
  try {
    if (!isFirewallReady()) return false
    const payload = buildDecoy()
    validateEgress(payload)
    await postMinimized(operationEndpoints[payload.operation_id], payload, policy, signal)
    return true
  } catch {
    return false
  }
}

/** Schedules decoys after a real query. Returns a cancel function (used on strict-local-only or unmount). */
export function scheduleDecoys(policy: PolicyResult, onSent: () => void, signal: AbortSignal): () => void {
  const timers: ReturnType<typeof setTimeout>[] = []
  let elapsed = 0
  for (let i = 0; i < decoyCount(); i++) {
    elapsed += decoyDelayMs()
    timers.push(setTimeout(() => {
      if (signal.aborted) return
      void sendDecoy(policy, signal).then((ok) => { if (ok) onSent() })
    }, elapsed))
  }
  return () => timers.forEach(clearTimeout)
}

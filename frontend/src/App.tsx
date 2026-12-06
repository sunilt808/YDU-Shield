import { useCallback, useEffect, useRef, useState } from 'react'
import { Frame } from './components/Frame'
import { type OperationResult } from './pages/Pages'
import { EMPTY_PROFILE, SAMPLE_PROFILE, type FinanceProfile, type Screen } from './core/model'
import { buildCohortVector, getTransformLog } from './core/minimizer'
import { decide } from './core/policy'
import { findOperation } from './core/operations'
import { postLdpAggregate, postMinimized, resolveApiUrl, validateEgress, validateLdpAggregate, validateLdpAggregateResult, isFirewallReady, FIREWALL_NOT_READY, EgressDenied, RetryableRequestError, type LdpAggregateResult, type MinimizedRequest } from './core/egress'
import { initializeLeakageBudget, projectRemainingEntropyBits, recordCohortEmission, resetLeakageBudget } from './core/leakageMeter'
import { generateSyntheticLdpReports, LDP_RELEASE_EPSILON } from './core/ldp'
import { scheduleDecoys } from './core/cover'
import { commitLdpRelease, planLdpRelease, resetLdpMemo, type LdpReleasePlan } from './storage/ldpMemo'
import { appendLedger, clearLedger as wipeLedger, createLedgerExport, getAllEntries, verifyChain, type LedgerEntry } from './core/ledger'
import { clearLedgerHmacKey } from './storage/cryptoKeyStore'
import { loadProfile, saveProfile, clearProfile as wipeProfile, enablePassphraseProtection, unlockProfileVault, lockProfileVault, disablePassphraseProtection, hasPassphraseVault, VaultLockedError } from './storage/profileStorage'
import { clearQueue as wipeQueue, dequeueOperation, enqueueOperation, getQueuedOperations, incrementRetry, markQueueNeedsAttention, updateQueuedOperation, type QueuedOperation } from './storage/offlineQueue'
import { getEpsilonSpent, resetEpsilonBudget } from './storage/epsilonBudget'
import { calculateInsight, reconstructRate } from './core/finance'
import { runLocalWorker } from './worker/client'
import { Pages as PageSet } from './pages/Pages'
import type { PolicyResult } from './core/policy'
import type { CohortVector } from './core/minimizer'

type ServerEnvelope = {
  status: string
  operation_id: string
  request_id?: string
  result?: Record<string, unknown> | null
  error?: string | null
}

type TrustedScriptUrlValue = { toString: () => string }
type TrustedTypesApi = {
  createPolicy: (
    name: string,
    rules: { createScriptURL: (value: string) => string },
  ) => { createScriptURL: (value: string) => TrustedScriptUrlValue }
}
type WindowWithTrustedTypes = Window & { trustedTypes?: TrustedTypesApi }
type ServiceWorkerWithTrustedTypes = ServiceWorkerContainer & {
  register: (scriptURL: string | TrustedScriptUrlValue, options?: RegistrationOptions) => Promise<ServiceWorkerRegistration>
}

const visibleScreens: Screen[] = ['home', 'dashboard', 'data-vault', 'insights', 'inspector', 'audit-log', 'adversarial-simulator', 'settings']

function readScreen(): Screen {
  const hash = window.location.hash.replace(/^#\/?/, '')
  return visibleScreens.includes(hash as Screen) ? hash as Screen : 'home'
}

async function withAbortableRequest<T>(
  controllers: Set<AbortController>,
  strictLocalOnly: boolean,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (strictLocalOnly) throw new DOMException('Remote request cancelled by local-only consent.', 'AbortError')
  const controller = new AbortController()
  controllers.add(controller)
  try {
    return await request(controller.signal)
  } finally {
    controllers.delete(controller)
  }
}

async function reserveLdpBudget(plan: LdpReleasePlan | undefined, updateSpent: (spent: number) => void): Promise<void> {
  try {
    if (!plan) throw new Error('No randomized release plan is available.')
    updateSpent(await commitLdpRelease(plan))
  } catch (reason) {
    throw new EgressDenied(
      ['epsilon_budget'],
      `LDP release blocked because its local epsilon reservation failed: ${reason instanceof Error ? reason.message : String(reason)}`,
    )
  }
}

function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  const trustedTypesApi = (window as WindowWithTrustedTypes).trustedTypes
  if (!trustedTypesApi) return navigator.serviceWorker.register('/sw.js')
  const policy = trustedTypesApi.createPolicy('ydu-shield-service-worker', {
    createScriptURL: (value) => {
      const url = new URL(value, window.location.href)
      if (url.origin !== window.location.origin || url.pathname !== '/sw.js') {
        throw new TypeError('Service worker script URL must be the same-origin /sw.js asset.')
      }
      return url.href
    },
  })
  // The DOM library does not yet type the TrustedScriptURL service-worker overload.
  return (navigator.serviceWorker as ServiceWorkerWithTrustedTypes).register(policy.createScriptURL('/sw.js'))
}

function localResult(opId: string, label: string, policy: PolicyResult, result: Awaited<ReturnType<typeof runLocalWorker>>, durationMs: number, entry: LedgerEntry): OperationResult {
  const parsed = 'operationId' in result ? result : calculateInsight(opId, {})
  return { id: entry.id, opId, label, value: Number.parseFloat(parsed.value.replace(/[^\d.-]/g, '')) || 0, formatted: parsed.value, note: parsed.caption, details: parsed.details, policy, durationMs, timestamp: policy.timestamp }
}

function remoteResult(
  opId: string,
  label: string,
  profile: FinanceProfile,
  policy: PolicyResult,
  envelope: ServerEnvelope,
  vector: CohortVector,
  wirePayload: string,
  wireBytes: number,
  durationMs: number,
  entry: LedgerEntry,
): OperationResult {
  const result = envelope.result ?? {}
  const details: Record<string, string> = {}
  let formatted = ''
  let note = ''
  let value = 0
  if (opId === 'benchmark_comparison') {
    const band = String(result.percentile_band ?? '')
    const benchmark = String(result.benchmark_band ?? '')
    const standing = String(result.comparison ?? '').replace(/_/g, ' ')
    const cohort = Number(result.cohort_size ?? 0)
    const income = profile.monthlyIncome ?? 0
    const localSavings = income > 0 ? `${(((income - (profile.monthlySpending ?? 0)) / income) * 100).toFixed(1)}%` : 'N/A'
    formatted = band || 'Benchmark Ready'
    value = cohort
    note = `${result.explanation ?? ''} Your local savings rate: ${localSavings}.`
    details['Cohort Savings Band'] = benchmark || '—'
    details.Standing = standing || '—'
    details['Cohort Size'] = cohort.toLocaleString('en-IN')
    details['Your Local Savings'] = localSavings
  } else if (opId === 'loan_eligibility') {
    const tiers = Array.isArray(result.eligible_tiers) ? result.eligible_tiers.map(String) : []
    const products = Array.isArray(result.recommended_products) ? result.recommended_products.map(String) : []
    formatted = String(result.max_amount_band ?? `${tiers.length} Tiers`)
    value = tiers.length
    note = String(result.explanation ?? '')
    details['Max Amount Band'] = formatted
    details['Eligible Lenders'] = tiers.join(', ') || '—'
    details.Recommended = products.join(', ') || '—'
  } else {
    const base = Number(result.base_rate ?? 0)
    const coefficient = Number(result.dti_coefficient ?? 0)
    const meanDti = Number(result.mean_dti ?? 0)
    const minimumRate = Number(result.minimum_rate ?? base)
    const maximumRate = Number(result.maximum_rate ?? base)
    const displayedBase = Number(base.toFixed(2))
    const personalized = Number(reconstructRate(profile, { base_rate: base, mean_dti: meanDti, dti_coefficient: coefficient, minimum_rate: minimumRate, maximum_rate: maximumRate }).toFixed(2))
    const localAdjustment = personalized - displayedBase
    formatted = `${personalized.toFixed(2)}% p.a.`
    value = personalized
    note = `Reconstructed in your browser from cohort curve parameters and your private local DTI. ${String(result.explanation ?? '')}`
    details['Your Reconstructed Rate'] = formatted
    details['Cohort Base Rate'] = `${displayedBase.toFixed(2)}%`
    details['Applied DTI Adjustment'] = `${localAdjustment >= 0 ? '+' : ''}${localAdjustment.toFixed(2)}%`
    details['Cohort Mean DTI'] = `${(meanDti * 100).toFixed(1)}%`
    details['Cohort Rate Range'] = `${minimumRate.toFixed(2)}–${maximumRate.toFixed(2)}%`
    details['Percentile Bracket'] = String(result.percentile_band ?? '—')
  }
  return {
    id: entry.id, opId, label, value, formatted, note, details, policy,
    cohortVector: vector, transformLog: getTransformLog(profile, vector),
    wirePayload, wireBytes, serverResult: envelope, durationMs, timestamp: policy.timestamp,
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(readScreen)
  const [profile, setProfileState] = useState<FinanceProfile>(EMPTY_PROFILE)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [strictLocalOnly, setStrictLocalOnly] = useState(() => {
    try { return localStorage.getItem('ydu-shield-strict-local') === 'true' } catch { return false }
  })
  const [localLdpEnabled, setLocalLdpEnabled] = useState(() => {
    try { return localStorage.getItem('ydu-shield-local-ldp') === 'true' } catch { return false }
  })
  const [coverTrafficEnabled, setCoverTrafficEnabled] = useState(() => {
    try { return localStorage.getItem('ydu-shield-cover-traffic') === 'true' } catch { return false }
  })
  const coverTrafficRef = useRef(coverTrafficEnabled)
  const [decoysSent, setDecoysSent] = useState(0)
  const decoyController = useRef(new AbortController())
  const [epsilonSpent, setEpsilonSpent] = useState(0)
  const strictLocalOnlyRef = useRef(strictLocalOnly)
  const remoteRequests = useRef(new Set<AbortController>())
  const [results, setResults] = useState<OperationResult[]>([])
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [queue, setQueue] = useState<QueuedOperation[]>([])
  const [entries, setEntries] = useState<LedgerEntry[]>([])
  const [chainOk, setChainOk] = useState<boolean | null>(null)
  const [apiReady, setApiReady] = useState<boolean | null>(null)
  const [swActive, setSwActive] = useState(false)
  const [vaultPassphraseEnabled, setVaultPassphraseEnabled] = useState(false)
  const [vaultLocked, setVaultLocked] = useState(false)
  const [leakageRevision, setLeakageRevision] = useState(0)
  const [drainingQueue, setDrainingQueue] = useState(false)
  const draining = useRef(false)
  const lastResult = results[0] ?? null

  const refreshDiagnostics = useCallback(async () => {
    try {
      const [nextQueue, nextEntries, valid] = await Promise.all([
        getQueuedOperations(),
        getAllEntries(),
        verifyChain(),
      ])
      setQueue(nextQueue)
      setEntries(nextEntries)
      setChainOk(valid)
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration()
        setSwActive(Boolean(registration?.active))
      }
    } catch (reason) {
      setStorageError(`Local diagnostics failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }, [])

  useEffect(() => {
    const updateRoute = () => setScreen(readScreen())
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('hashchange', updateRoute)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('hashchange', updateRoute)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  useEffect(() => {
    let active = true
    void loadProfile()
      .then((stored) => {
        if (!active) return
        if (stored) setProfileState(stored)
        setVaultLocked(false)
        void hasPassphraseVault().then((protectedByPassphrase) => {
          if (active) setVaultPassphraseEnabled(protectedByPassphrase)
        })
      })
      .catch((reason: unknown) => {
        if (!active) return
        if (reason instanceof VaultLockedError) {
          setVaultPassphraseEnabled(true)
          setVaultLocked(true)
        } else {
          setStorageError(`Profile vault could not be loaded: ${reason instanceof Error ? reason.message : String(reason)}`)
        }
      })
    void getEpsilonSpent().then((spent) => { if (active) setEpsilonSpent(spent) }).catch((reason: unknown) => {
      if (active) setStorageError(`Local privacy accounting could not be loaded: ${reason instanceof Error ? reason.message : String(reason)}`)
    })
    void initializeLeakageBudget().then(() => {
      if (active) setLeakageRevision((revision) => revision + 1)
    }).catch((reason: unknown) => {
      if (active) setStorageError(`QIF privacy accounting could not be loaded: ${reason instanceof Error ? reason.message : String(reason)}`)
    })
    void refreshDiagnostics()
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void registerServiceWorker()
        .then((registration) => setSwActive(Boolean(registration.active || registration.installing)))
        .catch((reason: unknown) => {
          if (active) setStorageError(`Service worker registration failed: ${reason instanceof Error ? reason.message : String(reason)}`)
        })
    }
    return () => { active = false }
  }, [refreshDiagnostics])

  useEffect(() => {
    let active = true
    let controller: AbortController | undefined
    const checkApi = async () => {
      controller?.abort()
      const requestController = new AbortController()
      controller = requestController
      try {
        const response = await fetch(resolveApiUrl('/api/v1/health'), {
          credentials: 'omit',
          cache: 'no-store',
          signal: requestController.signal,
        })
        if (!response.ok) throw new Error(`Health check returned ${response.status}.`)
        const data = await response.json() as { status?: string }
        if (active) setApiReady(data.status === 'ready')
      } catch {
        if (active && !requestController.signal.aborted) setApiReady(false)
      }
    }
    void checkApi()
    const onOnline = () => { void checkApi() }
    window.addEventListener('online', onOnline)
    const interval = window.setInterval(() => { void checkApi() }, 15_000)
    return () => {
      active = false
      controller?.abort()
      window.removeEventListener('online', onOnline)
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    const syncChoices = (event: StorageEvent) => {
      if (event.key === 'ydu-shield-strict-local') {
        const next = event.newValue === 'true'
        strictLocalOnlyRef.current = next
        if (next) {
      remoteRequests.current.forEach((controller) => controller.abort())
      decoyController.current.abort()
      decoyController.current = new AbortController()
    }
        setStrictLocalOnly(next)
      }
      if (event.key === 'ydu-shield-local-ldp') setLocalLdpEnabled(event.newValue === 'true')
      if (event.key === 'ydu-shield-cover-traffic') {
        const next = event.newValue === 'true'
        coverTrafficRef.current = next
        if (!next) {
          decoyController.current.abort()
          decoyController.current = new AbortController()
        }
        setCoverTrafficEnabled(next)
      }
    }
    window.addEventListener('storage', syncChoices)
    return () => window.removeEventListener('storage', syncChoices)
  }, [])

  const setProfile = useCallback((next: FinanceProfile) => {
    setProfileState(next)
    void saveProfile(next).then(() => setStorageError(null)).catch((reason: unknown) => {
      setStorageError(`Profile vault save failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    })
  }, [])

  const refreshQueueAndLedger = useCallback(async () => {
    await refreshDiagnostics()
  }, [refreshDiagnostics])

  const execute = useCallback(async (opId: string, queuedItem?: QueuedOperation): Promise<OperationResult | null> => {
    const operation = findOperation(opId)
    if (!operation) return null
    let vector = buildCohortVector(profile)
    let replayPayload: MinimizedRequest | undefined
    if (queuedItem) {
      try {
        const queuedPayload = queuedItem.payload
        validateEgress(queuedPayload)
        if (queuedPayload.operation_id !== opId) {
          throw new EgressDenied(['queued request metadata'], 'Queued request does not match its stored operation.')
        }
        if (queuedItem.ldpEpsilon !== undefined && queuedItem.ldpEpsilon !== LDP_RELEASE_EPSILON) {
          throw new EgressDenied(['queued privacy metadata'], 'Queued LDP epsilon metadata is invalid.')
        }
        replayPayload = queuedPayload
        vector = queuedPayload.derived_inputs
      } catch (reason) {
        setError(`Queued operation refused: ${reason instanceof Error ? reason.message : String(reason)}`)
        return null
      }
    }
    const shouldRandomize = operation.mode === 'cohort' && localLdpEnabled && queuedItem?.ldpEpsilon === undefined
    let ldpPlan: LdpReleasePlan | undefined
    if (shouldRandomize) {
      try {
        ldpPlan = await planLdpRelease(vector)
        vector = ldpPlan.vector
      } catch (reason) {
        setError(`Local randomized response failed closed: ${reason instanceof Error ? reason.message : String(reason)}`)
        return null
      }
    }
    // The QIF lock assumes truthful bands. Gating a randomized vector on it would let a user re-draw
    // for free until one passed, which skews the output and breaks the epsilon bound.
    const randomized = shouldRandomize || queuedItem?.ldpEpsilon !== undefined
    const projected = operation.mode === 'cohort' && !randomized ? projectRemainingEntropyBits(vector) : Number.POSITIVE_INFINITY
    let policy = decide(operation, profile, online, strictLocalOnlyRef.current, projected)
    if (operation.mode === 'cohort' &&
        (policy.decision === 'TRANSFORM_AND_SEND' || policy.decision === 'QUEUED') &&
        (shouldRandomize || queuedItem?.ldpEpsilon !== undefined)) {
      policy = { ...policy, reason: `${policy.reason} Local randomized response enabled (ε=${queuedItem?.ldpEpsilon ?? LDP_RELEASE_EPSILON} for this release; repeat values are replayed from a keyed memo and cost no extra ε).` }
    }
    if (operation.mode === 'cohort' && apiReady === false && policy.decision === 'TRANSFORM_AND_SEND') {
      policy = { ...policy, decision: 'QUEUED', reason: 'Cohort API health check reports unavailable; only the minimized request is queued for retry.' }
    }
    const started = performance.now()
    let attemptedPayload: MinimizedRequest | undefined
    try {
      if (policy.decision === 'LOCAL_ONLY') {
        const computed = await runLocalWorker(opId, profile)
        const entry = await appendLedger(opId, policy, {}, 'completed')
        return localResult(opId, operation.label, policy, computed, performance.now() - started, entry)
      }

      if (policy.decision === 'QUEUED') {
        const id = queuedItem?.id ?? crypto.randomUUID()
        const payload = { operation_id: opId, schema_version: '1.0' as const, request_id: id, derived_inputs: vector }
        validateEgress(payload)
        if (shouldRandomize) await reserveLdpBudget(ldpPlan, setEpsilonSpent)
        await enqueueOperation({
          id, opId, label: operation.label, payload,
          queuedAt: queuedItem?.queuedAt ?? new Date().toISOString(),
          ...(shouldRandomize ? { ldpEpsilon: LDP_RELEASE_EPSILON } : {}),
        })
        if ('serviceWorker' in navigator) {
          void navigator.serviceWorker.ready.then((registration) => {
            const syncRegistration = registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }
            return syncRegistration.sync?.register('ydu-shield-queue-sync')
          }).catch(() => undefined)
        }
        const entry = await appendLedger(opId, policy, payload, 'pending')
        return { id: entry.id, opId, label: operation.label, value: 0, formatted: 'Queued', note: policy.reason, details: { 'Queue ID': id }, policy, cohortVector: vector, durationMs: performance.now() - started, timestamp: policy.timestamp }
      }

      if (policy.decision === 'TRANSFORM_AND_SEND') {
        const endpoint = operation.endpoint
        if (!endpoint) throw new Error('No cohort endpoint is configured.')
        const payload: MinimizedRequest = replayPayload ?? { operation_id: opId, schema_version: '1.0', request_id: crypto.randomUUID(), derived_inputs: vector }
        // Check before charging any budget: nothing can be sent without the firewall.
        if (!isFirewallReady()) throw new EgressDenied(['service_worker'], FIREWALL_NOT_READY)
        if (shouldRandomize) {
          await reserveLdpBudget(ldpPlan, setEpsilonSpent)
          payload.derived_inputs = vector
          if (queuedItem) {
            await updateQueuedOperation({ ...queuedItem, payload, ldpEpsilon: LDP_RELEASE_EPSILON })
          }
        }
        validateEgress(payload)
        attemptedPayload = payload
        const wirePayload = JSON.stringify(payload)
        const wireBytes = new TextEncoder().encode(wirePayload).length
        const envelope = await withAbortableRequest(
          remoteRequests.current,
          strictLocalOnlyRef.current,
          (signal) => {
            const accounted = randomized ? Promise.resolve(0) : recordCohortEmission(vector)
            return accounted.catch((reason: unknown) => {
              throw new EgressDenied(
                ['qif_budget'],
                `Cohort request refused because local QIF accounting could not be persisted: ${reason instanceof Error ? reason.message : String(reason)}`,
              )
            }).then(() => postMinimized<ServerEnvelope>(endpoint, payload, policy, signal))
          },
        )
        if (envelope.status !== 'success') throw new Error(envelope.error ?? 'Cohort API returned an unsuccessful response.')
        // Decoys are never ledgered as user operations: they carry no profile information and the counter
        // in Settings reports them separately.
        if (coverTrafficRef.current && !strictLocalOnlyRef.current) {
          scheduleDecoys(policy, () => setDecoysSent((count) => count + 1), decoyController.current.signal)
        }
        const entry = await appendLedger(opId, policy, payload, 'completed')
        return remoteResult(opId, operation.label, profile, policy, envelope, vector, wirePayload, wireBytes, performance.now() - started, entry)
      }

      if (policy.decision === 'REMOTE_SAFE') {
        const endpoint = operation.endpoint
        if (!endpoint) throw new Error('No public reference endpoint is configured.')
        if (!isFirewallReady()) throw new EgressDenied(['service_worker'], FIREWALL_NOT_READY)
        const response = await withAbortableRequest(
          remoteRequests.current,
          strictLocalOnlyRef.current,
          (signal) => fetch(resolveApiUrl(endpoint), { method: 'GET', credentials: 'omit', cache: 'no-store', signal }),
        )
        if (!response.ok) throw new Error(`Public reference returned ${response.status}.`)
        const envelope = await response.json() as ServerEnvelope
        const data = envelope.result ?? {}
        const entry = await appendLedger(opId, policy, {}, 'completed')
        return {
          id: entry.id, opId, label: operation.label, value: Number(data.total_profiles ?? 0),
          formatted: `${String(data.prime_avg_rate ?? '—')} Prime Avg`,
          note: String(data.explanation ?? operation.outputDescription),
          details: {
            'Prime Avg Rate': String(data.prime_avg_rate ?? '—'),
            'Subprime Avg Rate': String(data.subprime_avg_rate ?? '—'),
            'Population Avg Savings': String(data.population_avg_savings ?? '—'),
            'Reference Cohort': Number(data.total_profiles ?? 0).toLocaleString('en-IN'),
          }, policy, serverResult: envelope, durationMs: performance.now() - started, timestamp: policy.timestamp,
        }
      }

      const entry = await appendLedger(opId, policy, {}, 'blocked')
      return { id: entry.id, opId, label: operation.label, value: 0, formatted: '', note: policy.reason, details: {}, policy, durationMs: performance.now() - started, timestamp: policy.timestamp }
    } catch (reason) {
      let message = reason instanceof Error ? reason.message : String(reason)
      const cancelledByConsent = reason instanceof Error && reason.name === 'AbortError' && strictLocalOnlyRef.current
      if (queuedItem && attemptedPayload && reason instanceof RetryableRequestError && reason.status === 409) {
        try {
          await updateQueuedOperation({
            ...queuedItem,
            payload: { ...attemptedPayload, request_id: crypto.randomUUID() },
          })
          message = 'The prior request ID was already processed; a fresh ID is scheduled with the same minimized payload.'
        } catch (queueReason) {
          message = `The prior request ID was already processed, but the queue could not be updated: ${queueReason instanceof Error ? queueReason.message : String(queueReason)}`
        }
      }
      if (!queuedItem && operation.queueable && policy.decision === 'TRANSFORM_AND_SEND' &&
          attemptedPayload && reason instanceof RetryableRequestError && !strictLocalOnlyRef.current) {
        try {
          const retryPayload = { ...attemptedPayload, request_id: crypto.randomUUID() }
          const id = retryPayload.request_id
          await enqueueOperation({
            id,
            opId,
            label: operation.label,
            payload: retryPayload,
            queuedAt: new Date().toISOString(),
            ...(shouldRandomize ? { ldpEpsilon: LDP_RELEASE_EPSILON } : {}),
          })
          await incrementRetry(id, message)
          const queuedPolicy = {
            ...policy,
            decision: 'QUEUED' as const,
            reason: `The cohort service failed transiently. The same minimized request is queued for retry. ${message}`,
          }
          const entry = await appendLedger(opId, queuedPolicy, retryPayload, 'pending')
          setError(null)
          return {
            id: entry.id,
            opId,
            label: operation.label,
            value: 0,
            formatted: 'Queued for retry',
            note: queuedPolicy.reason,
            details: { 'Queue ID': id },
            policy: queuedPolicy,
            cohortVector: attemptedPayload.derived_inputs,
            durationMs: performance.now() - started,
            timestamp: queuedPolicy.timestamp,
          }
        } catch (queueReason) {
          message = `Request failed and could not be queued: ${queueReason instanceof Error ? queueReason.message : String(queueReason)}`
        }
      }
      if (!cancelledByConsent) setError(message)
      const failedPolicy = reason instanceof EgressDenied
        ? { ...policy, decision: 'BLOCKED' as const, reason: message, blockedFields: reason.fields }
        : cancelledByConsent
          ? { ...policy, decision: 'BLOCKED' as const, reason: 'Remote request cancelled by Strict Local-Only consent.', fieldsToTransmit: [], blockedFields: policy.fieldsToTransmit }
          : policy
      const entry = await appendLedger(opId, failedPolicy, {}, reason instanceof EgressDenied ? 'blocked' : 'failed').catch(() => null)
      if (entry) return { id: entry.id, opId, label: operation.label, value: 0, formatted: '', note: message, details: {}, policy: failedPolicy, durationMs: performance.now() - started, timestamp: policy.timestamp, retryable: reason instanceof RetryableRequestError }
      return null
    }
  }, [profile, online, localLdpEnabled, apiReady])

  const runOperation = useCallback((opId: string) => {
    if (loadingId) return
    setLoadingId(opId)
    setError(null)
    void execute(opId).then((result) => {
      if (result) setResults((current) => [result, ...current].slice(0, 50))
    }).finally(() => {
      setLoadingId(null)
      void refreshQueueAndLedger()
    })
  }, [execute, loadingId, refreshQueueAndLedger])

  const drainQueue = useCallback(async (force = false) => {
    if (!online || apiReady !== true || draining.current || strictLocalOnlyRef.current || !isFirewallReady()) return
    draining.current = true
    setDrainingQueue(true)
    try {
      const pending = await getQueuedOperations()
      for (const item of pending) {
        if (strictLocalOnlyRef.current) break
        if (item.status === 'needs_attention') continue
        if (!force && item.nextAttemptAt && Date.parse(item.nextAttemptAt) > Date.now()) continue
        const op = findOperation(item.opId)
        if (!op) { await markQueueNeedsAttention(item.id, 'The queued operation is no longer available.'); continue }
        try {
          validateEgress(item.payload)
          const result = await execute(item.opId, item)
          if (result?.policy.decision === 'TRANSFORM_AND_SEND' && result.serverResult) {
            setResults((current) => [result, ...current].slice(0, 50))
            await dequeueOperation(item.id)
          } else if (result?.policy.decision === 'BLOCKED') {
            if (strictLocalOnlyRef.current) break
            await markQueueNeedsAttention(item.id, result.note)
          } else if (result?.policy.decision === 'TRANSFORM_AND_SEND') {
            if (result.retryable) await incrementRetry(item.id, result.note)
            else await markQueueNeedsAttention(item.id, result.note)
          } else if (result?.policy.decision === 'QUEUED') {
            break
          } else if (result) {
            await dequeueOperation(item.id)
          } else {
            await markQueueNeedsAttention(item.id, 'The queued operation did not return a result.')
          }
        } catch (reason) {
          if (strictLocalOnlyRef.current) break
          await markQueueNeedsAttention(item.id, reason instanceof Error ? reason.message : String(reason))
        }
      }
    } finally {
      draining.current = false
      setDrainingQueue(false)
      await refreshQueueAndLedger()
    }
  }, [online, apiReady, execute, refreshQueueAndLedger])

  const runLdpAggregate = useCallback(async (reportCount: number, epsilonTotal: number): Promise<LdpAggregateResult> => {
    if (strictLocalOnlyRef.current) throw new EgressDenied([], 'LDP aggregation is disabled by Strict Local-Only consent.')
    if (!online) throw new Error('LDP aggregation requires an online connection.')
    if (apiReady !== true) throw new Error('LDP aggregation is unavailable until the cohort API reports ready.')
    const payload = {
      schema_version: '1.0' as const,
      epsilon_total: epsilonTotal,
      reports: generateSyntheticLdpReports(reportCount, epsilonTotal),
    }
    validateLdpAggregate(payload)
    const policy: PolicyResult = {
      decision: 'TRANSFORM_AND_SEND',
      reason: 'Only locally generated synthetic randomized reports are sent; no personal profile is used.',
      fieldsUsed: [],
      fieldsToTransmit: ['synthetic randomized cohort reports'],
      blockedFields: [],
      computedLocally: [],
      timestamp: new Date().toISOString(),
    }
    const envelope = await withAbortableRequest(
      remoteRequests.current,
      strictLocalOnlyRef.current,
      (signal) => postLdpAggregate<ServerEnvelope>(payload, policy, signal),
    )
    if (envelope.status !== 'success' || !envelope.result) {
      throw new Error(envelope.error ?? 'LDP aggregate API returned an unsuccessful response.')
    }
    validateLdpAggregateResult(envelope.result)
    await appendLedger('ldp_marginal_aggregate', policy, payload, 'completed')
    await refreshDiagnostics()
    return envelope.result
  }, [apiReady, online, refreshDiagnostics])

  useEffect(() => {
    if (!online || apiReady !== true || queue.length === 0 || strictLocalOnly) return
    const pending = queue.filter((item) => item.status !== 'needs_attention')
    if (pending.length === 0) return
    const nextAttempt = Math.min(...pending.map((item) => item.nextAttemptAt ? Date.parse(item.nextAttemptAt) : Date.now()))
    const timer = window.setTimeout(() => { void drainQueue() }, Math.max(0, nextAttempt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [online, apiReady, queue, strictLocalOnly, drainQueue])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const wakeQueue = () => { if (navigator.onLine) void drainQueue() }
    const onControl = () => {
      setSwActive(Boolean(navigator.serviceWorker.controller))
      void refreshDiagnostics()
      if (navigator.onLine) void drainQueue(true)
    }
    const onMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'QUEUE_DRAIN') wakeQueue()
    }
    window.addEventListener('ydu-queue-drain', wakeQueue)
    navigator.serviceWorker.addEventListener('controllerchange', onControl)
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('ydu-queue-drain', wakeQueue)
      navigator.serviceWorker.removeEventListener('controllerchange', onControl)
      navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [drainQueue, refreshDiagnostics])

  const exportLedger = useCallback(async () => {
    try {
      const [ledger, integrityVerified] = await Promise.all([createLedgerExport(), verifyChain()])
      const blob = new Blob([JSON.stringify({ ...ledger, integrityVerified }, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `ydu-shield-audit-${Date.now()}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      setStorageError(null)
    } catch (reason) {
      setStorageError(`Audit export failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }, [])

  const clearProfile = useCallback(async () => {
    try {
      await wipeProfile()
      setProfileState(EMPTY_PROFILE)
      setVaultLocked(false)
      setVaultPassphraseEnabled(false)
      setStorageError(null)
      return true
    } catch (reason) {
      setStorageError(`Profile vault clear failed: ${reason instanceof Error ? reason.message : String(reason)}`)
      return false
    }
  }, [])

  const clearAll = useCallback(async () => {
    try {
      await Promise.all([wipeProfile(), wipeLedger(), clearLedgerHmacKey(), wipeQueue(), resetEpsilonBudget(), resetLeakageBudget(), resetLdpMemo()])
      setProfileState(EMPTY_PROFILE)
      setVaultLocked(false)
      setVaultPassphraseEnabled(false)
      setResults([])
      setEpsilonSpent(0)
      setLeakageRevision((revision) => revision + 1)
      setStorageError(null)
      await refreshDiagnostics()
      return true
    } catch (reason) {
      setStorageError(`Local data wipe was incomplete: ${reason instanceof Error ? reason.message : String(reason)}`)
      return false
    }
  }, [refreshDiagnostics])

  const clearQueue = useCallback(async () => {
    try {
      await wipeQueue()
      setStorageError(null)
      await refreshDiagnostics()
    } catch (reason) {
      setStorageError(`Offline queue clear failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }, [refreshDiagnostics])

  const clearLedger = useCallback(async () => {
    try {
      await wipeLedger()
      setStorageError(null)
      await refreshDiagnostics()
    } catch (reason) {
      setStorageError(`Audit ledger clear failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }, [refreshDiagnostics])

  const resetQifBudget = useCallback(async () => {
    try {
      await resetLeakageBudget()
      setLeakageRevision((revision) => revision + 1)
      setStorageError(null)
    } catch (reason) {
      setStorageError(`QIF privacy budget reset failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }
  }, [])

  const toggleStrictLocalOnly = useCallback(() => {
    const next = !strictLocalOnlyRef.current
    strictLocalOnlyRef.current = next
    if (next) remoteRequests.current.forEach((controller) => controller.abort())
    setStrictLocalOnly(next)
    try { localStorage.setItem('ydu-shield-strict-local', String(next)) } catch { /* Browser storage is optional. */ }
  }, [])

  const toggleCoverTraffic = useCallback(() => {
    const next = !coverTrafficRef.current
    coverTrafficRef.current = next
    if (!next) {
      decoyController.current.abort()
      decoyController.current = new AbortController()
    }
    setCoverTrafficEnabled(next)
    try { localStorage.setItem('ydu-shield-cover-traffic', String(next)) } catch { /* Browser storage is optional. */ }
  }, [])

  const toggleLocalLdp = useCallback(() => {
    const next = !localLdpEnabled
    setLocalLdpEnabled(next)
    try { localStorage.setItem('ydu-shield-local-ldp', String(next)) } catch { /* Browser storage is optional. */ }
  }, [localLdpEnabled])

  const setProbe = useCallback((field: string, value: string, blocked: boolean, reason: string) => {
    void value
    const policy: PolicyResult = {
      decision: blocked ? 'BLOCKED' : 'LOCAL_ONLY',
      reason: `${reason} Test values are not stored in the ledger.`,
      fieldsUsed: [field],
      fieldsToTransmit: [],
      blockedFields: blocked ? [field] : [],
      computedLocally: [],
      timestamp: new Date().toISOString(),
    }
    void appendLedger(`adversarial_probe_${field}`, policy, {}, blocked ? 'blocked' : 'completed').then(refreshDiagnostics)
  }, [refreshDiagnostics])

  const enablePassphraseLock = useCallback(async (passphrase: string) => {
    await enablePassphraseProtection(passphrase, profile)
    setVaultPassphraseEnabled(true)
    setVaultLocked(false)
    setStorageError(null)
  }, [profile])

  const unlockVault = useCallback(async (passphrase: string) => {
    const loaded = await unlockProfileVault(passphrase)
    setProfileState(loaded)
    setVaultPassphraseEnabled(true)
    setVaultLocked(false)
    setStorageError(null)
  }, [])

  const lockVault = useCallback(() => {
    lockProfileVault()
    setProfileState(EMPTY_PROFILE)
    setResults([])
    setVaultLocked(true)
    setStorageError(null)
  }, [])

  const disablePassphraseLock = useCallback(async () => {
    await disablePassphraseProtection(profile)
    setVaultPassphraseEnabled(false)
    setVaultLocked(false)
    setStorageError(null)
  }, [profile])

  const pageProps = {
    screen, profile, setProfile,
    loadSample: () => setProfile(SAMPLE_PROFILE),
    clearProfile, online, strictLocalOnly, toggleStrictLocalOnly,
    localLdpEnabled, toggleLocalLdp, epsilonSpent, coverTrafficEnabled, toggleCoverTraffic, decoysSent,
    results, lastResult, loadingId, error, runOperation,
    queue, drainQueue: (force?: boolean) => { void drainQueue(force) }, drainingQueue, runLdpAggregate,
    leakageRevision, resetQifBudget,
    clearQueue: () => { void clearQueue() },
    entries, chainOk, refreshDiagnostics: () => { void refreshDiagnostics() },
    clearLedger: () => { void clearLedger() },
    clearAll: () => { void clearAll() }, exportLedger, apiReady, swActive, setProbe,
    vaultPassphraseEnabled, vaultLocked, enablePassphraseLock, unlockVault, lockVault, disablePassphraseLock,
  }

  return <Frame
    screen={screen}
    profile={profile}
    online={online}
    eventCount={entries.length}
    queueCount={queue.length}
    strictLocalOnly={strictLocalOnly}
    apiReady={apiReady}
  >
    {storageError && <div className="notice error-notice" role="alert">Storage error: {storageError}</div>}
    <PageSet {...pageProps} />
  </Frame>
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Frame } from './components/Frame'
import { type OperationResult } from './pages/Pages'
import { EMPTY_PROFILE, SAMPLE_PROFILE, type FinanceProfile, type Screen } from './core/model'
import { buildCohortVector, getTransformLog } from './core/minimizer'
import { decide } from './core/policy'
import { findOperation } from './core/operations'
import { postMinimized, resolveApiUrl, validateEgress, EgressDenied } from './core/egress'
import { projectRemainingEntropyBits, recordCohortEmission, resetLeakageBudget } from './core/leakageMeter'
import { appendLedger, clearLedger as wipeLedger, createLedgerExport, getAllEntries, verifyChain, type LedgerEntry } from './core/ledger'
import { clearLedgerHmacKey } from './storage/cryptoKeyStore'
import { loadProfile, saveProfile, clearProfile as wipeProfile } from './storage/profileStorage'
import { clearQueue as wipeQueue, dequeueOperation, enqueueOperation, getQueuedOperations, incrementRetry, type QueuedOperation } from './storage/offlineQueue'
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
    const adjustment = Number(result.tier_adjustment ?? 0)
    const dti = (profile.monthlyIncome ?? 0) > 0 ? (profile.monthlyDebt ?? 0) / (profile.monthlyIncome ?? 1) : 0.5
    const personalized = reconstructRate(profile, { base_rate: base, dti_coefficient: coefficient, tier_adjustment: adjustment })
    const localAdjustment = dti * coefficient
    formatted = `${personalized.toFixed(2)}% p.a.`
    value = personalized
    note = `Reconstructed in your browser from cohort curve parameters and your private local DTI. ${String(result.explanation ?? '')}`
    details['Your Reconstructed Rate'] = formatted
    details['Cohort Base Rate'] = `${base}%`
    details['Local DTI Adjustment'] = `${localAdjustment >= 0 ? '+' : ''}${localAdjustment.toFixed(2)}%`
    details['Credit Tier Adj'] = `${adjustment >= 0 ? '+' : ''}${adjustment}%`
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
    try { return sessionStorage.getItem('ydu-shield-strict-local') === 'true' } catch { return false }
  })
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
    void loadProfile().then((stored) => { if (stored && active) setProfileState(stored) }).catch((reason: unknown) => {
      if (active) setStorageError(`Profile vault could not be loaded: ${reason instanceof Error ? reason.message : String(reason)}`)
    })
    void refreshDiagnostics()
    fetch(resolveApiUrl('/api/v1/health')).then((response) => response.ok ? response.json() : Promise.reject()).then((data: { status?: string }) => {
      if (active) setApiReady(data.status === 'ready')
    }).catch(() => { if (active) setApiReady(false) })
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void registerServiceWorker()
        .then((registration) => setSwActive(Boolean(registration.active || registration.installing)))
        .catch((reason: unknown) => {
          if (active) setStorageError(`Service worker registration failed: ${reason instanceof Error ? reason.message : String(reason)}`)
        })
    }
    return () => { active = false }
  }, [refreshDiagnostics])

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
    const vector = buildCohortVector(profile)
    const projected = operation.mode === 'cohort' ? projectRemainingEntropyBits(vector) : Number.POSITIVE_INFINITY
    const policy = decide(operation, profile, online, strictLocalOnlyRef.current, projected)
    const started = performance.now()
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
        await enqueueOperation({ id, opId, label: operation.label, payload, queuedAt: queuedItem?.queuedAt ?? new Date().toISOString() })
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
        const payload = { operation_id: opId, schema_version: '1.0' as const, request_id: queuedItem?.id ?? crypto.randomUUID(), derived_inputs: vector }
        validateEgress(payload)
        const wirePayload = JSON.stringify(payload)
        const wireBytes = new TextEncoder().encode(wirePayload).length
        const envelope = await withAbortableRequest(
          remoteRequests.current,
          strictLocalOnlyRef.current,
          (signal) => postMinimized<ServerEnvelope>(endpoint, payload, policy, signal),
        )
        if (envelope.status !== 'success') throw new Error(envelope.error ?? 'Cohort API returned an unsuccessful response.')
        recordCohortEmission(vector)
        const entry = await appendLedger(opId, policy, payload, 'completed')
        return remoteResult(opId, operation.label, profile, policy, envelope, vector, wirePayload, wireBytes, performance.now() - started, entry)
      }

      if (policy.decision === 'REMOTE_SAFE') {
        const endpoint = operation.endpoint
        if (!endpoint) throw new Error('No public reference endpoint is configured.')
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
      const message = reason instanceof Error ? reason.message : String(reason)
      const cancelledByConsent = reason instanceof Error && reason.name === 'AbortError' && strictLocalOnlyRef.current
      if (!cancelledByConsent) setError(message)
      const failedPolicy = reason instanceof EgressDenied
        ? { ...policy, decision: 'BLOCKED' as const, reason: message, blockedFields: reason.fields }
        : cancelledByConsent
          ? { ...policy, decision: 'BLOCKED' as const, reason: 'Remote request cancelled by Strict Local-Only consent.', fieldsToTransmit: [], blockedFields: policy.fieldsToTransmit }
          : policy
      const entry = await appendLedger(opId, failedPolicy, {}, reason instanceof EgressDenied ? 'blocked' : 'failed').catch(() => null)
      if (entry) return { id: entry.id, opId, label: operation.label, value: 0, formatted: '', note: message, details: {}, policy: failedPolicy, durationMs: performance.now() - started, timestamp: policy.timestamp }
      return null
    }
  }, [profile, online])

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

  const drainQueue = useCallback(async () => {
    if (!online || draining.current || strictLocalOnlyRef.current) return
    draining.current = true
    setDrainingQueue(true)
    try {
      const pending = await getQueuedOperations()
      for (const item of pending) {
        if (strictLocalOnlyRef.current) break
        const op = findOperation(item.opId)
        if (!op) { await incrementRetry(item.id); continue }
        try {
          validateEgress(item.payload)
          const result = await execute(item.opId, item)
          if (result?.policy.decision === 'TRANSFORM_AND_SEND' && result.serverResult) {
            setResults((current) => [result, ...current].slice(0, 50))
            await dequeueOperation(item.id)
          } else if (result?.policy.decision === 'BLOCKED') {
            if (strictLocalOnlyRef.current) break
            await incrementRetry(item.id)
          } else if (result) {
            await dequeueOperation(item.id)
          } else {
            await incrementRetry(item.id)
          }
        } catch {
          if (strictLocalOnlyRef.current) break
          await incrementRetry(item.id)
        }
      }
    } finally {
      draining.current = false
      setDrainingQueue(false)
      await refreshQueueAndLedger()
    }
  }, [online, execute, refreshQueueAndLedger])

  useEffect(() => {
    if (online && queue.length > 0 && !strictLocalOnly) void drainQueue()
  }, [online, queue.length, strictLocalOnly, drainQueue])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const wakeQueue = () => { if (navigator.onLine) void drainQueue() }
    const onMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'QUEUE_DRAIN') wakeQueue()
    }
    window.addEventListener('ydu-queue-drain', wakeQueue)
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('ydu-queue-drain', wakeQueue)
      navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [drainQueue])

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
      setStorageError(null)
      return true
    } catch (reason) {
      setStorageError(`Profile vault clear failed: ${reason instanceof Error ? reason.message : String(reason)}`)
      return false
    }
  }, [])

  const clearAll = useCallback(async () => {
    try {
      await Promise.all([wipeProfile(), wipeLedger(), clearLedgerHmacKey(), wipeQueue()])
      setProfileState(EMPTY_PROFILE)
      setResults([])
      setStorageError(null)
      resetLeakageBudget()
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

  const toggleStrictLocalOnly = useCallback(() => {
    const next = !strictLocalOnlyRef.current
    strictLocalOnlyRef.current = next
    if (next) remoteRequests.current.forEach((controller) => controller.abort())
    setStrictLocalOnly(next)
    try { sessionStorage.setItem('ydu-shield-strict-local', String(next)) } catch { /* Browser storage is optional. */ }
  }, [])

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

  const pageProps = {
    screen, profile, setProfile,
    loadSample: () => setProfile(SAMPLE_PROFILE),
    clearProfile, online, strictLocalOnly, toggleStrictLocalOnly,
    results, lastResult, loadingId, error, runOperation,
    queue, drainQueue: () => { void drainQueue() }, drainingQueue,
    clearQueue: () => { void clearQueue() },
    entries, chainOk, refreshDiagnostics: () => { void refreshDiagnostics() },
    clearLedger: () => { void clearLedger() },
    clearAll: () => { void clearAll() }, exportLedger, apiReady, swActive, setProbe,
  }

  return <Frame screen={screen} profile={profile} online={online} eventCount={entries.length}>
    {storageError && <div className="notice error-notice" role="alert">Storage error: {storageError}</div>}
    <PageSet {...pageProps} />
  </Frame>
}

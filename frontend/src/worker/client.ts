import { calculateInsight } from '../core/finance'
import type { FinanceProfile, InsightResult } from '../core/model'
import computeWorkerUrl from './computeWorker.ts?worker&url'

type TrustedScriptUrlValue = { toString: () => string }
type TrustedTypesApi = {
  createPolicy: (
    name: string,
    rules: { createScriptURL: (value: string) => string },
  ) => { createScriptURL: (value: string) => TrustedScriptUrlValue }
}
type WindowWithTrustedTypes = Window & { trustedTypes?: TrustedTypesApi }

let worker: Worker | null = null
let workerPolicy: { createScriptURL: (value: string) => TrustedScriptUrlValue } | null = null

function resolveWorkerScriptUrl(): string | TrustedScriptUrlValue {
  const rawUrl = new URL(computeWorkerUrl, window.location.href).href
  const trustedTypesApi = typeof window === 'undefined' ? undefined : (window as WindowWithTrustedTypes).trustedTypes
  if (!trustedTypesApi) return rawUrl
  workerPolicy ??= trustedTypesApi.createPolicy('ydu-shield-worker', {
    createScriptURL: (value) => {
      const parsed = new URL(value, window.location.href)
      if (parsed.origin !== window.location.origin || (!parsed.pathname.startsWith('/assets/') && !parsed.pathname.startsWith('/src/worker/'))) {
        throw new TypeError('Worker script URL must be a same-origin local compute bundle.')
      }
      return parsed.href
    },
  })
  return workerPolicy.createScriptURL(rawUrl)
}

export function runLocalWorker(operationId: string, profile: FinanceProfile): Promise<InsightResult> {
  const localInputs: FinanceProfile = {
    monthlyIncome: profile.monthlyIncome,
    monthlySpending: profile.monthlySpending,
    liquidSavings: profile.liquidSavings,
    monthlyDebt: profile.monthlyDebt,
    creditCeiling: profile.creditCeiling,
    creditOutstanding: profile.creditOutstanding,
    deductions: profile.deductions,
  }
  if (typeof Worker === 'undefined') return Promise.resolve(calculateInsight(operationId, localInputs))
  return new Promise((resolve, reject) => {
    try {
      worker ??= new Worker(resolveWorkerScriptUrl() as unknown as string, { type: 'module' })
      const requestId = crypto.randomUUID()
      const timeout = window.setTimeout(() => {
        cleanup()
        resolve(calculateInsight(operationId, localInputs))
      }, 2500)
      const cleanup = () => {
        window.clearTimeout(timeout)
        worker?.removeEventListener('message', onMessage)
        worker?.removeEventListener('error', onError)
      }
      const onMessage = (event: MessageEvent<{ id: string; result?: InsightResult; error?: string }>) => {
        if (event.data.id !== requestId) return
        cleanup()
        if (event.data.result) resolve(event.data.result)
        else reject(new Error(event.data.error ?? 'Local worker returned no result.'))
      }
      const onError = () => {
        cleanup()
        resolve(calculateInsight(operationId, localInputs))
      }
      worker.addEventListener('message', onMessage)
      worker.addEventListener('error', onError)
      worker.postMessage({ id: requestId, operationId, profile: localInputs })
    } catch {
      resolve(calculateInsight(operationId, localInputs))
    }
  })
}

import { calculateInsight } from '../core/finance'
import type { FinanceProfile, InsightResult } from '../core/model'

let worker: Worker | null = null

export function runLocalWorker(operationId: string, profile: FinanceProfile): Promise<InsightResult> {
  const localInputs: FinanceProfile = {
    monthlyIncome: profile.monthlyIncome,
    monthlySpending: profile.monthlySpending,
    liquidSavings: profile.liquidSavings,
    monthlyDebt: profile.monthlyDebt,
    creditCeiling: profile.creditCeiling,
    deductions: profile.deductions,
  }
  if (typeof Worker === 'undefined') return Promise.resolve(calculateInsight(operationId, localInputs))
  return new Promise((resolve, reject) => {
    try {
      worker ??= new Worker(new URL('./computeWorker.ts', import.meta.url), { type: 'module' })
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

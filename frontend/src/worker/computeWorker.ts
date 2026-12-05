import { calculateInsight } from '../core/finance'
import type { FinanceProfile } from '../core/model'

type Request = { id: string; operationId: string; profile: FinanceProfile }

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, operationId, profile } = event.data
  const started = performance.now()
  try {
    const result = calculateInsight(operationId, profile)
    self.postMessage({ id, result, durationMs: performance.now() - started })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : 'Local computation failed.' })
  }
}

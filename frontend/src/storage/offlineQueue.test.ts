import { beforeEach, describe, expect, it } from 'vitest'
import { clearQueue, enqueueOperation, getQueuedOperations, incrementRetry } from './offlineQueue'

describe('offline queue retry and jitter', () => {
  beforeEach(async () => {
    await clearQueue()
  })

  it('schedules jittered backoff and escalates to needs_attention at max retries', async () => {
    await enqueueOperation({
      id: 'q-1',
      opId: 'benchmark_comparison',
      label: 'Market Benchmark',
      payload: { ok: true },
      queuedAt: new Date().toISOString(),
    })

    const before = Date.now()
    await incrementRetry('q-1', 'network timeout')
    const [firstRetry] = await getQueuedOperations()
    expect(firstRetry.retries).toBe(1)
    expect(firstRetry.status).toBe('pending')
    const scheduledMs = Date.parse(firstRetry.nextAttemptAt!) - before
    expect(scheduledMs).toBeGreaterThanOrEqual(3_800)
    expect(scheduledMs).toBeLessThanOrEqual(6_200)

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      await incrementRetry('q-1', `fail-${attempt}`)
    }
    const [escalated] = await getQueuedOperations()
    expect(escalated.retries).toBe(5)
    expect(escalated.status).toBe('needs_attention')
    expect(escalated.nextAttemptAt).toBeUndefined()
  })
})

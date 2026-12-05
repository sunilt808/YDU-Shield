import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const serviceWorkerPath = fileURLToPath(new URL('../../public/sw.js', import.meta.url))
const serviceWorkerSource = readFileSync(serviceWorkerPath, 'utf8')

function makeServiceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {}
  let forwarded = 0
  const context = {
    self: {
      location: { origin: 'https://app.test' },
      addEventListener: (name: string, callback: (event: unknown) => void) => { listeners[name] = callback },
    },
    URL,
    Response,
    fetch: async () => {
      forwarded += 1
      return new Response('forwarded', { status: 200 })
    },
    caches: {},
  }
  runInNewContext(serviceWorkerSource, context)
  return {
    get forwarded() { return forwarded },
    async post(url: string, payload: unknown) {
      let response: Promise<Response> | undefined
      listeners.fetch({
        request: { url, method: 'POST', clone: () => ({ text: async () => JSON.stringify(payload) }) },
        respondWith: (value: Promise<Response>) => { response = value },
      })
      return response ? response : null
    },
  }
}

describe('service worker egress firewall', () => {
  it('blocks nested sensitive fields without forwarding the request', async () => {
    const worker = makeServiceWorker()
    const response = await worker.post('https://app.test/api/v1/insights/benchmark', {
      operation_id: 'benchmark_comparison',
      schema_version: '1.0',
      request_id: '123e4567-e89b-42d3-a456-426614174000',
      derived_inputs: { income_band: '5-10L', exactIncome: 85_000 },
    })
    expect(response?.status).toBe(403)
    expect(worker.forwarded).toBe(0)
  })

  it('forwards a valid cohort payload and leaves cross-origin requests outside its scope', async () => {
    const worker = makeServiceWorker()
    const payload = {
      operation_id: 'benchmark_comparison',
      schema_version: '1.0',
      request_id: '123e4567-e89b-42d3-a456-426614174000',
      derived_inputs: {
        income_band: '5-10L',
        dti_bucket: 'low',
        credit_tier: 'prime',
        city_tier: 'metro',
        loan_purpose: 'home',
      },
    }
    const response = await worker.post('https://app.test/api/v1/insights/benchmark', payload)
    expect(response?.status).toBe(200)
    expect(worker.forwarded).toBe(1)
    expect(await worker.post('https://api.test/api/v1/insights/benchmark', payload)).toBeNull()
  })
})

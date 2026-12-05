import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const serviceWorkerPath = fileURLToPath(new URL('../../public/sw.js', import.meta.url))
const serviceWorkerSource = readFileSync(serviceWorkerPath, 'utf8')

function makeServiceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {}
  let forwarded = 0
  let sentBody = ''
  const context = {
    self: {
      location: { origin: 'https://app.test' },
      addEventListener: (name: string, callback: (event: unknown) => void) => { listeners[name] = callback },
    },
    URL,
    Response,
    Request,
    Headers,
    fetch: async (request: Request | { url: string }) => {
      if (request instanceof Request) sentBody = await request.clone().text()
      forwarded += 1
      return new Response('forwarded', { status: 200 })
    },
    caches: {},
  }
  runInNewContext(serviceWorkerSource, context)
  return {
    get forwarded() { return forwarded },
    get sentBody() { return sentBody },
    post(url: string, payload: unknown) {
      return this.send('POST', url, JSON.stringify(payload))
    },
    async send(method: string, url: string, body = '') {
      let response: Promise<Response> | undefined
      listeners.fetch({
        request: { url, method, clone: () => ({ text: async () => body }) },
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

const valid = () => ({
  operation_id: 'benchmark_comparison',
  schema_version: '1.0',
  request_id: '123e4567-e89b-42d3-a456-426614174000',
  derived_inputs: { income_band: '5-10L', dti_bucket: 'low', credit_tier: 'prime', city_tier: 'metro', loan_purpose: 'home' },
})
const BENCHMARK = 'https://app.test/api/v1/insights/benchmark'

describe('service worker default deny', () => {
  it('blocks missing, extra, invalid and malformed payloads', async () => {
    const worker = makeServiceWorker()
    const { city_tier: _omitted, ...missing } = valid().derived_inputs
    const bad = [
      { ...valid(), derived_inputs: missing },
      { ...valid(), note: 'x' },
      { ...valid(), derived_inputs: { ...valid().derived_inputs, income_band: '987654' } },
      { ...valid(), operation_id: 'rate_percentile' },
      null,
      [],
    ]
    for (const payload of bad) expect((await worker.post(BENCHMARK, payload))?.status).toBe(403)
    expect((await worker.send('POST', BENCHMARK, '{not json'))?.status).toBe(403)
    expect(worker.forwarded).toBe(0)
  })

  it('blocks other methods, other routes and query strings', async () => {
    const worker = makeServiceWorker()
    const attempts = [
      ['PUT', BENCHMARK],
      ['PATCH', BENCHMARK],
      ['DELETE', BENCHMARK],
      ['POST', 'https://app.test/collect'],
      ['POST', 'https://app.test/api/v1/other'],
      ['POST', BENCHMARK + '?exact_income=987654'],
      ['GET', 'https://app.test/api/v1/health?exact_income=987654'],
      ['GET', 'https://app.test/api/v1/privacy/policy?exact_income=987654'],
      ['GET', 'https://app.test/api/v1/anything'],
      ['HEAD', 'https://app.test/api/v1/health'],
    ]
    for (const [method, url] of attempts) {
      expect((await worker.send(method, url, JSON.stringify(valid())))?.status).toBe(403)
    }
    expect(worker.forwarded).toBe(0)
  })

  it('does not forward text hidden behind a duplicate JSON key', async () => {
    const worker = makeServiceWorker()
    const smuggled = JSON.stringify(valid()).replace('"income_band"', '"income_band":"salary=987654","income_band"')
    expect((await worker.send('POST', BENCHMARK, smuggled))?.status).toBe(200)
    expect(worker.sentBody.includes('987654')).toBe(false)
    expect(worker.sentBody).toBe(JSON.stringify(valid()))
    const reported = (await worker.post(BENCHMARK, valid()))?.headers.get('x-ydu-forwarded')
    expect(decodeURIComponent(reported ?? '')).toBe(worker.sentBody)
  })
})

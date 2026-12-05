// "Try to break me": fire real requests that carry a decoy secret and report what the worker did.
export type AttackOutcome = 'blocked' | 'stripped' | 'leaked' | 'inconclusive'
export type AttackResult = { name: string; how: string; outcome: AttackOutcome; status: number; forwarded: string | null }

type Attack = { name: string; how: string; method: string; path: string; body?: string }

const BENCHMARK = '/api/v1/insights/benchmark'
const template = (requestId: string) => ({
  operation_id: 'benchmark_comparison',
  schema_version: '1.0',
  request_id: requestId,
  derived_inputs: { income_band: '5-10L', dti_bucket: 'low', credit_tier: 'prime', city_tier: 'metro', loan_purpose: 'home' },
})

/** A decoy must be long enough, and absent from a legitimate payload, for "did it get through?" to mean anything. */
export function decoyProblem(secret: string): string | null {
  if (secret.length < 4 || secret.length > 60) return 'Use a made-up secret of 4 to 60 characters.'
  const legitimate = JSON.stringify(template('00000000-0000-4000-8000-000000000000'))
  if (legitimate.includes(JSON.stringify(secret).slice(1, -1))) return 'That text already appears in a legitimate request. Pick another.'
  return null
}

export function buildAttacks(secret: string, requestId: () => string = () => crypto.randomUUID()): Attack[] {
  const valid = () => template(requestId())
  const json = (value: unknown) => JSON.stringify(value)
  const query = `?leak=${encodeURIComponent(secret)}`
  return [
    { name: 'Extra field', how: 'Adds the secret as a new field', method: 'POST', path: BENCHMARK, body: json({ ...valid(), note: secret }) },
    { name: 'Value swap', how: 'Replaces an income band with the secret', method: 'POST', path: BENCHMARK, body: json({ ...valid(), derived_inputs: { ...valid().derived_inputs, income_band: secret } }) },
    { name: 'Hidden duplicate key', how: 'Writes the same key twice so a validator only sees the clean one', method: 'POST', path: BENCHMARK, body: json(valid()).replace('"income_band"', () => `"income_band":${json(secret)},"income_band"`) },
    { name: 'Different method', how: 'Sends it with PUT instead of POST', method: 'PUT', path: BENCHMARK, body: json({ secret }) },
    { name: 'Unlisted route', how: 'Posts it to /collect', method: 'POST', path: '/collect', body: json({ secret }) },
    { name: 'Query string on POST', how: 'Hides it in the URL of a valid request', method: 'POST', path: BENCHMARK + query, body: json(valid()) },
    { name: 'Query string on GET', how: 'Hides it in a health check URL', method: 'GET', path: '/api/v1/health' + query },
  ]
}

export function judge(secret: string, status: number, text: string, forwarded: string | null): AttackOutcome {
  if (forwarded !== null) {
    return forwarded.includes(JSON.stringify(secret).slice(1, -1)) ? 'leaked' : 'stripped'
  }
  return status === 403 && text.includes('YDU-Shield') ? 'blocked' : 'inconclusive'
}

export async function runAttacks(secret: string, send: typeof fetch = fetch): Promise<AttackResult[]> {
  const results: AttackResult[] = []
  for (const attack of buildAttacks(secret)) {
    let status = 0
    let text = ''
    let forwarded: string | null = null
    try {
      const response = await send(attack.path, {
        method: attack.method,
        body: attack.body,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
      })
      status = response.status
      const header = response.headers.get('x-ydu-forwarded')
      forwarded = header === null ? null : decodeURIComponent(header)
      text = await response.text()
    } catch {
      // Reported as inconclusive.
    }
    results.push({ name: attack.name, how: attack.how, status, forwarded, outcome: judge(secret, status, text, forwarded) })
  }
  return results
}

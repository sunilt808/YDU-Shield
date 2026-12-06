import { describe, expect, it } from 'vitest'
import { buildAttacks, decoyProblem, judge, runAttacks } from './attacks'
import { buildReceipt } from './receipt'

describe('break-me attacks', () => {
  it('rejects decoys that would make the verdict meaningless', () => {
    expect(decoyProblem('abc') === null).toBe(false)
    expect(decoyProblem('metro') === null).toBe(false)
    expect(decoyProblem('MY-PIN-4821')).toBeNull()
  })

  it('really carries the secret in every attack', () => {
    for (const attack of buildAttacks('MY-PIN-4821')) {
      expect((attack.path + (attack.body ?? '')).includes('MY-PIN-4821')).toBe(true)
    }
  })

  it('never calls an unexplained response blocked', () => {
    expect(judge('s3cret', 404, '', null)).toBe('inconclusive')
    expect(judge('s3cret', 403, 'some proxy', null)).toBe('inconclusive')
    expect(judge('s3cret', 403, 'Blocked by YDU-Shield', null)).toBe('blocked')
    expect(judge('s3cret', 200, '', '{"a":"b"}')).toBe('stripped')
    expect(judge('s3cret', 200, '', '{"a":"s3cret"}')).toBe('leaked')
  })

  it('runs all seven attacks against a custom fetch transport and judges outcomes', async () => {
    const results = await runAttacks('SECRET-999', async () => new Response(JSON.stringify({ detail: 'Blocked by YDU-Shield service-worker egress firewall.' }), { status: 403 }))
    expect(results).toHaveLength(7)
    expect(results.every((row) => row.outcome === 'blocked')).toBe(true)
  })
})

describe('privacy receipt', () => {
  it('does not claim nothing was sent when a remote request failed', () => {
    const rows = Object.fromEntries(buildReceipt({ opId: 'benchmark_comparison', policy: { decision: 'TRANSFORM_AND_SEND', reason: 'x', fieldsUsed: [] } }))
    expect(rows['What left the device'].includes('may have reached')).toBe(true)
  })
})

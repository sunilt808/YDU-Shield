import { describe, expect, it } from 'vitest'
import { guessProbability, keepProbability, profileGuessProbability, reportsNeeded } from './attacker'

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9

describe('attacker model', () => {
  it('matches closed forms', () => {
    expect(close(guessProbability(4, 0.2, 0), 1 / 4)).toBe(true)
    expect(close(guessProbability(4, 0.2, 1), keepProbability(4, 0.2))).toBe(true)
  })

  it('respects the differential privacy bound and weakens with repeats', () => {
    for (const epsilon of [0.5, 1, 2, 4]) {
      let previous = profileGuessProbability(epsilon, 0)
      expect(close(previous, 1 / 720)).toBe(true)
      for (let releases = 1; releases <= 4; releases += 1) {
        const now = profileGuessProbability(epsilon, releases)
        expect(now >= previous - 1e-12).toBe(true)
        expect(now <= Math.exp(epsilon * releases) / 720 + 1e-12).toBe(true)
        previous = now
      }
    }
  })

  it('needs fewer reports when there is less noise', () => {
    expect(reportsNeeded(4, 0.8, 0.05) < reportsNeeded(4, 0.2, 0.05)).toBe(true)
  })
})

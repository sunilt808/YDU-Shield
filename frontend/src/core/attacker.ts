// Exact success rate of the best possible guesser against k-ary randomized response.
// Assumes every category is equally likely beforehand; a real attacker with a skewed prior does better.
export const FIELD_SIZES = { income_band: 4, dti_bucket: 3, credit_tier: 4, city_tier: 3, loan_purpose: 5 } as const

export function keepProbability(k: number, epsilonField: number): number {
  return Math.exp(epsilonField) / (Math.exp(epsilonField) + k - 1)
}

/**
 * P(correct guess of one field) after `releases` independent randomized copies of the same value.
 * Equals (1/k) * sum over every observable sequence of the largest likelihood among the k true values.
 */
export function guessProbability(k: number, epsilonField: number, releases: number): number {
  const p = keepProbability(k, epsilonField)
  const q = (1 - p) / (k - 1)
  const counts = new Array<number>(k).fill(0)
  let total = 0
  const walk = (depth: number) => {
    if (depth === releases) {
      total += Math.max(...counts.map((c) => p ** c * q ** (releases - c)))
      return
    }
    for (let seen = 0; seen < k; seen += 1) {
      counts[seen] += 1
      walk(depth + 1)
      counts[seen] -= 1
    }
  }
  walk(0)
  return total / k
}

/** Fields are randomized independently, so with a uniform prior the whole-profile rate is the product. */
export function profileGuessProbability(epsilonTotal: number, releases: number): number {
  const sizes = Object.values(FIELD_SIZES)
  return sizes.reduce((product, k) => product * guessProbability(k, epsilonTotal / sizes.length, releases), 1)
}

/** Reports needed for a 95% margin of `margin` on one category's population share (normal approximation). */
export function reportsNeeded(k: number, epsilonField: number, margin: number): number {
  const p = keepProbability(k, epsilonField)
  const q = (1 - p) / (k - 1)
  const observed = q + (p - q) / k
  return Math.ceil((1.96 / margin) ** 2 * observed * (1 - observed) / (p - q) ** 2)
}

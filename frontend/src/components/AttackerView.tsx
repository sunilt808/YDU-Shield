import { useState } from 'react'
import { FIELD_SIZES, keepProbability, profileGuessProbability, reportsNeeded } from '../core/attacker'
import { randomizeCohortVector } from '../core/ldp'

const percent = (value: number) => `${(value * 100).toFixed(value < 0.01 ? 2 : 1)}%`
const SAMPLE = { income_band: '5-10L', dti_bucket: 'low', credit_tier: 'prime', city_tier: 'metro', loan_purpose: 'home' } as const
const RUNS = 20_000

export function AttackerView() {
  const [epsilon, setEpsilon] = useState(1)
  const [observed, setObserved] = useState<number | null>(null)
  const perField = epsilon / 5
  const theory = keepProbability(FIELD_SIZES.income_band, perField)

  const measure = () => {
    let kept = 0
    for (let run = 0; run < RUNS; run += 1) {
      if (randomizeCohortVector(SAMPLE, epsilon).income_band === SAMPLE.income_band) kept += 1
    }
    setObserved(kept / RUNS)
  }

  return (
    <section className="card table-card attacker-view">
      <h3>What can the server guess?</h3>
      <p>Chance that the best possible guesser gets all five of your bands right (720 combinations, assumed equally likely beforehand).</p>
      <label className="inline-select">
        <span>ε per release</span>
        <select value={epsilon} onChange={(event) => { setEpsilon(Number(event.target.value)); setObserved(null) }}>
          {[0.5, 1, 2, 4].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <dl className="receipt">
        <dt>Seeing nothing</dt><dd>{percent(1 / 720)}</dd>
        {[1, 2, 3, 4].flatMap((n) => [
          <dt key={n}>{n} randomized release{n > 1 ? 's' : ''}</dt>,
          <dd key={`${n}-value`}>{percent(profileGuessProbability(epsilon, n))}</dd>,
        ])}
        <dt>LDP off (truthful bands)</dt><dd><strong>100%</strong></dd>
      </dl>
      <p>The price of privacy: about <strong>{reportsNeeded(4, perField, 0.05).toLocaleString('en-IN')}</strong> reports are needed to estimate an income band's share within ±5 points.</p>
      <button type="button" className="button" onClick={measure}>Check the real randomizer ({RUNS.toLocaleString('en-IN')} runs)</button>
      {observed !== null && <p role="status">Income band kept: measured {percent(observed)}, theory {percent(theory)}.</p>}
      <p>This menu only changes the model. The app releases at ε = 1 and stops at a total of 4. Nothing here is sent anywhere. Repeats add information, which is why the budget exists.</p>
    </section>
  )
}

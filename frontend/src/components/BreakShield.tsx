import { useState } from 'react'
import { decoyProblem, runAttacks, type AttackResult } from '../core/attacks'

const VERDICT = { blocked: 'BLOCKED', stripped: 'SECRET REMOVED', leaked: 'LEAKED', inconclusive: 'INCONCLUSIVE' }
const TONE = { blocked: 'green', stripped: 'green', leaked: 'red', inconclusive: 'amber' }

export function BreakShield({ strictLocalOnly }: { strictLocalOnly: boolean }) {
  const [secret, setSecret] = useState('MY-PIN-4821')
  const [results, setResults] = useState<AttackResult[]>([])
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState(false)

  const run = async () => {
    setResults([])
    const problem = decoyProblem(secret)
    // Attacks are only safe to fire when the worker is really in front of them.
    if (problem) return setMessage(problem)
    if (!navigator.serviceWorker?.controller) return setMessage('The service worker is not controlling this page, so no attack was sent. Use the production build and reload.')
    setMessage('')
    setRunning(true)
    try {
      setResults(await runAttacks(secret))
    } finally {
      setRunning(false)
    }
  }

  const held = results.filter((row) => row.outcome === 'blocked' || row.outcome === 'stripped').length

  return (
    <section className="card table-card">
      <h3>Try to break me</h3>
      <p>Type a made-up secret. Seven real requests will try to carry it off this page. Never type a real one: if the firewall failed, it would be sent.</p>
      <form className="probe-fields" onSubmit={(event) => { event.preventDefault(); void run() }}>
        <input aria-label="Decoy secret" value={secret} onChange={(event) => setSecret(event.target.value)} />
        <button type="submit" className="button" disabled={running || strictLocalOnly}>{running ? 'Attacking…' : 'Attack the firewall'}</button>
      </form>
      {strictLocalOnly && <p>Strict Local-Only consent prevents all network probes.</p>}
      {message && <p role="alert">{message}</p>}
      {results.length > 0 && (
        <>
          <p role="status"><strong>{held} of {results.length} attacks held.</strong></p>
          <div className="table-scroll">
            <table className="attack-results">
              <thead><tr><th>Attack</th><th>Verdict</th><th>HTTP</th><th>What the worker forwarded</th></tr></thead>
              <tbody>
                {results.map((row) => (
                  <tr key={row.name}>
                    <td><b>{row.name}</b><br /><small>{row.how}</small></td>
                    <td><span className={`tag tag-${TONE[row.outcome]}`}>{VERDICT[row.outcome]}</span></td>
                    <td>{row.status || '—'}</td>
                    <td>{row.forwarded ? <code className="forwarded">{row.forwarded}</code> : 'Nothing reported'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>This is the worker reporting on itself. Check it independently in DevTools → Network.</p>
        </>
      )}
      <p><b>Not covered:</b> hostile code or extensions already running in this origin, other origins, WebSockets, and static-file URLs.</p>
    </section>
  )
}

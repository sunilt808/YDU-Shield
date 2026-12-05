import { useState } from 'react'
import { Button, Panel, SectionHead, Tag } from '../components/Primitives'
import { inspectField } from '../core/privacy'

const examples = [
  { field: 'contact_email', label: 'Contact detail' },
  { field: 'salary_detail', label: 'Exact income' },
  { field: 'account_reference', label: 'Account identifier' },
  { field: 'income_range', label: 'Broad range' },
]

type Verdict = { field: string; allowed: boolean; reason: string; at: string }

export function SimulatorPage({ onProbe }: { onProbe: (field: string, allowed: boolean, reason: string) => void }) {
  const [field, setField] = useState('')
  const [verdicts, setVerdicts] = useState<Verdict[]>([])

  const run = (candidate: string) => {
    const checked = inspectField(candidate)
    const next = { field: candidate, allowed: checked.allowed, reason: checked.reason, at: new Date().toLocaleTimeString() }
    setVerdicts((current) => [next, ...current])
    onProbe(candidate, checked.allowed, checked.reason)
    setField('')
  }

  return (
    <div className="page-stack">
      <div className="lab-intro">
        <span className="lab-rune">⌖</span>
        <div><strong>A dry run, not an attack.</strong><p>Try a field name against the local allowlist. No test value is kept and no request is ever attempted.</p></div>
      </div>

      <div className="lab-layout">
        <Panel className="lab-controls">
          <SectionHead title="Choose a test field" note="The rule is intentionally small: allow a few coarse categories, reject everything else." />
          <div className="preset-list">
            {examples.map((example) => {
              const check = inspectField(example.field)
              return <button key={example.field} onClick={() => run(example.field)} className="preset-row">
                <span className={`preset-indicator ${check.allowed ? 'preset-ok' : ''}`}>{check.allowed ? '✓' : '×'}</span>
                <span><b>{example.label}</b><small>{example.field}</small></span>
                <Tag tone={check.allowed ? 'mint' : 'red'}>{check.allowed ? 'ALLOWLIST' : 'DENY'}</Tag>
              </button>
            })}
          </div>
          <form className="custom-test" onSubmit={(event) => { event.preventDefault(); if (field.trim()) run(field.trim()) }}>
            <label htmlFor="custom-field">Try a field name</label>
            <div><input id="custom-field" value={field} onChange={(event) => setField(event.currentTarget.value)} placeholder="for example, home_address" />
              <Button type="submit" disabled={!field.trim()}>Check →</Button></div>
            <small>Only the field name is evaluated. No value is requested.</small>
          </form>
        </Panel>

        <Panel className="verdict-panel">
          <div className="panel-overline">LOCAL POLICY EVALUATOR</div>
          <div className="verdict-title"><span>?</span><div><strong>Unknown means no</strong><p>Nothing is permitted unless it matches a listed broad category.</p></div></div>
          <div className="policy-rules">
            <div><span>01</span><b>Known coarse category</b><Tag tone="mint">PASS</Tag></div>
            <div><span>02</span><b>Sensitive marker</b><Tag tone="red">REFUSE</Tag></div>
            <div><span>03</span><b>Anything unfamiliar</b><Tag tone="red">REFUSE</Tag></div>
          </div>
          <div className="verdict-disclaimer">SIMULATED DECISION · NO NETWORK PATH IS CONNECTED</div>
        </Panel>
      </div>

      <Panel className="verdict-history">
        <SectionHead title="Dry-run results" note="Each check is also added to your local audit trail." action={<button className="small-link" onClick={() => setVerdicts([])} disabled={!verdicts.length}>Clear results</button>} />
        {verdicts.length ? (
          <div className="probe-results">
            {verdicts.map((verdict, index) => <div className="probe-result" key={`${verdict.field}-${index}`}>
              <span className={`probe-icon ${verdict.allowed ? 'probe-allowed' : 'probe-blocked'}`}>{verdict.allowed ? '✓' : '×'}</span>
              <div><strong>{verdict.field}</strong><p>{verdict.reason}</p></div>
              <Tag tone={verdict.allowed ? 'mint' : 'red'}>{verdict.allowed ? 'LOCAL PREVIEW' : 'BLOCKED'}</Tag>
              <time>{verdict.at}</time>
            </div>)}
          </div>
        ) : <div className="quiet-empty"><span>⌁</span><strong>Awaiting a dry run</strong><p>Choose an example above to see a transparent policy decision.</p></div>}
      </Panel>
    </div>
  )
}

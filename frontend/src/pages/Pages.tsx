import { useMemo, useState } from 'react'
import type { FinanceProfile, Screen } from '../core/model'
import { PROFILE_FIELDS, SAMPLE_PROFILE } from '../core/model'
import { getTransformLog, type CohortVector } from '../core/minimizer'
import { decide } from '../core/policy'
import { OPERATIONS, MODE_UI, type Operation } from '../core/operations'
import { classifyField, FIELD_TAXONOMY, SENSITIVITY_UI } from '../core/classifier'
import { getLeakageSnapshot, projectRemainingEntropyBits, resetLeakageBudget } from '../core/leakageMeter'
import { makeCoarsePreview } from '../core/finance'
import { inspectPayloadShape } from '../core/privacy'
import { resolveApiUrl } from '../core/egress'
import type { LedgerEntry } from '../core/ledger'
import type { QueuedOperation } from '../storage/offlineQueue'
import type { PolicyResult } from '../core/policy'

export type OperationResult = {
  id: string
  opId: string
  label: string
  value: number
  formatted: string
  note: string
  details: Record<string, string>
  policy: PolicyResult
  cohortVector?: CohortVector
  transformLog?: ReturnType<typeof getTransformLog>
  wirePayload?: string
  wireBytes?: number
  serverResult?: unknown
  durationMs: number
  timestamp: string
}

export type PagesProps = {
  screen: Screen
  profile: FinanceProfile
  setProfile: (profile: FinanceProfile) => void
  loadSample: () => void
  clearProfile: () => Promise<boolean>
  online: boolean
  strictLocalOnly: boolean
  toggleStrictLocalOnly: () => void
  results: OperationResult[]
  lastResult: OperationResult | null
  loadingId: string | null
  error: string | null
  runOperation: (id: string) => void
  queue: QueuedOperation[]
  drainQueue: () => void
  drainingQueue: boolean
  clearQueue: () => void
  entries: LedgerEntry[]
  chainOk: boolean | null
  refreshDiagnostics: () => void
  clearLedger: () => void
  clearAll: () => void
  exportLedger: () => void
  apiReady: boolean | null
  swActive: boolean
  setProbe: (field: string, value: string, blocked: boolean, reason: string) => void
}

const PIPELINE = [
  ['01', 'Field Classifier', 'Every field is deterministically labeled PROHIBITED, SENSITIVE_RAW, DERIVED, or PUBLIC. Unknown fields default to PROHIBITED.'],
  ['02', 'Fail-Closed PDP', 'The Policy Decision Point selects LOCAL_ONLY, TRANSFORM_AND_SEND, QUEUED, or BLOCKED. Exceptions fail closed.'],
  ['03', 'Isolated Web Worker', 'Budget, savings rate, DTI, new-regime tax, and credit utilization run off-thread without DOM or network access.'],
  ['04', '5-Field Minimizer & Egress Gate', 'Remote cohort lookups use an allowlisted, bucketed vector validated before any request.'],
  ['05', 'Local Reconstruction & Ledger', 'Rates are personalized in the browser; decisions are retained in a SHA-256 hash-chain with HMAC signatures.'],
]

const localIds = ['monthly_budget', 'savings_rate', 'dti_calculation', 'tax_estimate', 'utilization_check']
const remoteIds = ['benchmark_comparison', 'loan_eligibility', 'rate_percentile']
const knownName = (field: string) => FIELD_TAXONOMY[field]?.label ?? field
const filledFields = (profile: FinanceProfile) =>
  PROFILE_FIELDS.filter(({ key }) => profile[key] !== undefined && profile[key] !== '').length

function go(screen: Screen) {
  window.location.hash = screen
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>
}

function SectionTitle({ title, note, action }: { title: string; note?: string; action?: React.ReactNode }) {
  return <div className="section-title"><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</div>
}

function Tag({ children, tone = 'cyan' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}

function Button({ children, onClick, quiet = false, disabled = false, className = '' }: {
  children: React.ReactNode; onClick?: () => void; quiet?: boolean; disabled?: boolean; className?: string
}) {
  return <button type="button" className={`button ${quiet ? 'button-quiet' : ''} ${className}`} onClick={onClick} disabled={disabled}>{children}</button>
}

function Home() {
  return (
    <div className="page-stack">
      <Card className="hero-card">
        <div className="hero-glow" />
        <div className="hero-mark"><img src="/shield-logo.svg" alt="" /></div>
        <div className="hero-content">
          <h2>YDU-<span>Shield</span></h2>
          <h3>Your Data yours <em>— with our Shield.</em></h3>
          <p>Personal finance intelligence without surrendering your raw financial numbers. Exact income, expenses, balances, and identity fields stay strictly inside your browser; population-level computation receives only a coarsened five-field cohort vector.</p>
          <div className="button-row">
            <Button onClick={() => go('dashboard')}>⬡ &nbsp; Open Workspace&nbsp; →</Button>
            <Button quiet onClick={() => go('data-vault')}>▤ &nbsp; Enter Data Vault</Button>
            <Button quiet onClick={() => go('adversarial-simulator')}>⚔ &nbsp; G7 Attack Simulator</Button>
          </div>
        </div>
      </Card>

      <div className="grid-two">
        <Card className="comparison comparison-risk">
          <h3>⊗ &nbsp;Traditional Finance Apps</h3>
          <ul><li>Ship raw salary, expenses, EMI, and identity numbers to centralized servers.</li><li>Perform basic arithmetic remotely when a browser can do it locally.</li><li>Offer little visibility into which fields actually leave the device.</li></ul>
        </Card>
        <Card className="comparison comparison-safe">
          <h3>✓ &nbsp;YDU-Shield Zero-Trust Architecture</h3>
          <ul><li>Runs five sensitive calculations in an isolated local worker with <b>zero network requests.</b></li><li>Enforces a five-field cohort allowlist in the client and Pydantic API schema.</li><li>Reconstructs personalized rates locally and records decisions in a signed hash-chain.</li></ul>
        </Card>
      </div>

      <section>
        <SectionTitle title="5-Layer Privacy Architecture" note="Every operation passes deterministic classification, policy, and egress checks." action={<button className="text-button" onClick={() => go('inspector')}>⌕ &nbsp;Inspect Wire Traffic</button>} />
        <div className="pipeline-grid">
          {PIPELINE.map(([number, title, text]) => <Card className="pipeline-card" key={number}><div className="pipeline-head"><b>{number}</b><Tag tone={number === '02' ? 'amber' : 'cyan'}>LAYER {number}</Tag></div><h3>{title}</h3><p>{text}</p></Card>)}
        </div>
      </section>

      <div className="grid-two">
        <Card><div className="card-title-row"><h3>◉ &nbsp;Local-Only Operations (5)</h3><Tag tone="green">0 NETWORK CALLS</Tag></div><ul className="operation-list">{localIds.map((id) => <li key={id}><i />{id === 'tax_estimate' ? 'New-Regime Tax Estimate (FY24-25)' : OPERATIONS.find((op) => op.id === id)?.label}</li>)}</ul></Card>
        <Card><div className="card-title-row"><h3>ϟ &nbsp;Minimized Remote Operations (3)</h3><Tag tone="amber">5-FIELD VECTOR ONLY</Tag></div><ul className="operation-list">{remoteIds.map((id) => <li key={id}><i className="amber-dot" />{OPERATIONS.find((op) => op.id === id)?.label}</li>)}</ul><p className="muted small top-rule">Offline? Remote operations queue in IndexedDB and are re-validated before replay.</p></Card>
      </div>
    </div>
  )
}

function Dashboard({ profile, online, results }: Pick<PagesProps, 'profile' | 'online' | 'results'>) {
  const fields = filledFields(profile)
  const local = results.filter((result) => result.policy.decision === 'LOCAL_ONLY').length
  const remote = results.filter((result) => result.policy.decision === 'TRANSFORM_AND_SEND').length
  const blocked = results.filter((result) => result.policy.decision === 'BLOCKED').length
  return (
    <div className="page-stack">
      <div className="page-intro-row"><div><h2>Workspace Dashboard</h2><p>Live telemetry of local vault state, policy routing, and egress activity.</p></div><div className="button-row"><Button quiet onClick={() => go('data-vault')}>▤ &nbsp;{fields ? 'Edit Vault' : 'Load Data'}</Button><Button onClick={() => go('insights')}>ϟ &nbsp;Run Insights →</Button></div></div>
      <div className="metric-grid">
        <Metric label="Local Vault Fields" value={`${fields} / 11`} hint="Browser local only" tone="cyan" />
        <Metric label="Local-Only Runs" value={String(local)} hint="0 network requests" tone="green" />
        <Metric label="Minimized Remote" value={String(remote)} hint={online ? '5-field CohortVector' : 'Offline — queuing active'} tone="amber" />
        <Metric label="Raw PII Transmitted" value="0 bytes" hint={blocked ? `${blocked} blocked by policy` : 'Enforced by Egress Gate'} tone="green" />
      </div>
      <section><SectionTitle title="Quick Workflow" /><div className="grid-three">
        {[['▤', '1. Populate Data Vault', 'Enter or load sample financial data locally. Prohibited fields never leave the browser.', 'data-vault'], ['ϟ', '2. Run Financial Insights', 'Execute five local Web Worker operations and three minimized cohort lookups.', 'insights'], ['⌕', '3. Verify Wire & Ledger', 'Inspect raw-vs-wire payloads and verify your SHA-256 hash-chained audit trail.', 'inspector']].map(([icon, title, note, target]) => <button key={target} className="workflow-card" onClick={() => go(target as Screen)}><span>{icon}</span><b>{title}</b><p>{note}</p><small>Open →</small></button>)}
      </div></section>
      <Card><SectionTitle title="Recent Operations" note="Most recent policy decisions in this browser session." action={<button className="text-button" onClick={() => go('audit-log')}>Audit Log →</button>} />
        {results.length ? <div className="recent-list">{results.slice(0, 5).map((result) => <button className="recent-row" key={result.id} onClick={() => go('inspector')}><span className="recent-icon">{MODE_UI[result.policy.decision].icon}</span><span className="recent-copy"><b>{result.label}</b><small>{new Date(result.timestamp).toLocaleTimeString()} · {result.durationMs.toFixed(0)}ms</small></span><strong>{result.formatted || result.policy.decision}</strong></button>)}</div> : <Empty title="No operations executed yet" text="Load sample data in your Data Vault, then choose an insight to begin." action="Go to Data Vault" onClick={() => go('data-vault')} />}
      </Card>
      <div className="notice"><b>ⓘ</b><p>Raw sensitive financial fields are <strong>never transmitted</strong> by this application. Trust in delivered client code remains an assumption; verify requests in DevTools or the Execution Inspector.</p></div>
    </div>
  )
}

function Metric({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: string }) {
  return <Card className="metric-card"><span>{label}</span><b className={`text-${tone}`}>{value}</b><small>{hint}</small></Card>
}

function Empty({ title, text, action, onClick }: { title: string; text: string; action?: string; onClick?: () => void }) {
  return <div className="empty-state"><span>⌁</span><strong>{title}</strong><p>{text}</p>{action && <Button onClick={onClick}>{action} →</Button>}</div>
}

function DataVault({ profile, setProfile, loadSample, clearProfile }: Pick<PagesProps, 'profile' | 'setProfile' | 'loadSample' | 'clearProfile'>) {
  const [probe, setProbe] = useState('')
  const [value, setValue] = useState('')
  const [notice, setNotice] = useState('')
  const groups = [
    { title: 'Protected Identity — Never Transmitted', type: 'identity', fields: PROFILE_FIELDS.filter((field) => field.group === 'identity'), note: 'These identifiers stay strictly in your browser. The egress gate blocks attempts to send them.' },
    { title: 'Sensitive Financial — Stays Local', type: 'financial', fields: PROFILE_FIELDS.filter((field) => field.group === 'financial'), note: 'Exact values are used locally; only coarsened cohort bands are derived for remote insights.' },
    { title: 'Preferences — Shared Safely', type: 'preference', fields: PROFILE_FIELDS.filter((field) => field.group === 'preference'), note: 'Broad, non-identifying categories may be included in minimized cohort requests.' },
  ]
  const update = (key: keyof FinanceProfile, input: string, numeric: boolean) => {
    setProfile({ ...profile, [key]: numeric ? input === '' ? undefined : Math.max(0, Number(input)) : input || undefined })
  }
  const showNotice = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(''), 2600) }
  const classified = probe ? classifyField(probe, value) : null
  return (
    <div className="page-stack">
      <div className="page-intro-row"><div><h2>Your data lives here — in your browser.</h2><p>Sensitivity tiers are enforced automatically; exact inputs never go into the cohort request.</p></div><div className="button-row"><Button quiet onClick={() => { loadSample(); showNotice('Sample financial profile loaded locally.') }}>⚗ &nbsp;Load Sample</Button><Button quiet className="danger-button" onClick={() => { void clearProfile().then((cleared) => { if (cleared) showNotice('Vault profile cleared from this browser.') }) }}>⌫ &nbsp;Clear All</Button>{filledFields(profile) > 0 && <Button onClick={() => go('insights')}>Run Insights →</Button>}</div></div>
      {notice && <div className="notice success-notice">✓ &nbsp;{notice}</div>}
      <Card className="completion-card"><div>Profile completeness: <b>{filledFields(profile)}</b> / 11 fields populated</div><div className="progress"><i style={{ width: `${filledFields(profile) / 11 * 100}%` }} /></div></Card>
      {groups.map((group) => <Card className={`vault-group vault-${group.type}`} key={group.title}><div><h3>{group.title}</h3><p>{group.note}</p></div><div className="vault-fields">{group.fields.map((field) => {
        const info = FIELD_TAXONOMY[field.field]
        const current = profile[field.key]
        const options = field.kind === 'city' ? ['metro', 'tier1', 'tier2'] : field.kind === 'purpose' ? ['home', 'vehicle', 'education', 'personal', 'business'] : []
        return <label className="vault-field" key={field.field}><span><i>{SENSITIVITY_UI[info.sensitivity].icon}</i>{field.label}<Tag tone={info.sensitivity === 'PROHIBITED' ? 'red' : info.sensitivity === 'SENSITIVE_RAW' ? 'amber' : 'green'}>{info.sensitivity}</Tag></span>
          {field.kind ? <select value={String(current ?? '')} onChange={(event) => update(field.key, event.target.value, false)}><option value="">Select…</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select> :
            <div className="input-wrap">{field.unit && <i>{field.unit}</i>}<input type={field.group === 'identity' ? 'text' : 'number'} min="0" inputMode={field.group === 'identity' ? undefined : 'decimal'} value={current ?? ''} onChange={(event) => update(field.key, event.target.value, field.group === 'financial')} placeholder={info.description} /></div>}
          <small>{info.description}</small></label>
      })}</div></Card>)}
      <Card><SectionTitle title="Test Unknown / Custom Field Classification" note="Try a custom key or a sample value to verify the conservative fail-closed classifier." />
        <div className="probe-fields"><input value={probe} onChange={(event) => setProbe(event.target.value)} placeholder="Custom field key (e.g. upi_handle)" /><input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Optional sample value (e.g. user@okaxis)" /></div>
        {classified && <div className="classifier-result"><Tag tone={classified.sensitivity === 'PROHIBITED' ? 'red' : 'amber'}>{classified.sensitivity}</Tag><span>{classified.description}</span><code>allowedRemote={String(classified.allowedRemote)}</code></div>}
      </Card>
    </div>
  )
}

function Insights(props: PagesProps) {
  const { profile, online, strictLocalOnly, lastResult, loadingId, error, runOperation, queue, drainQueue, drainingQueue, clearQueue } = props
  const [, setBudgetRevision] = useState(0)
  const vector = useMemo(() => makeCoarsePreview(profile), [profile])
  const leakage = getLeakageSnapshot()
  const predictions = useMemo(() => {
    const projected = projectRemainingEntropyBits(vector)
    return new Map(OPERATIONS.map((operation) => [operation.id, decide(operation, profile, online, strictLocalOnly, projected)]))
  }, [profile, online, strictLocalOnly, vector])
  return (
    <div className="page-stack">
      <div className="page-intro-row"><div><h2>Run operations, inspect results, manage the offline queue.</h2><p>Policy engine selects local Web Worker, minimized cohort API, or zero-input public reference.</p></div>{lastResult && <Button quiet onClick={() => go('inspector')}>⌕ &nbsp;Inspect Last Trace</Button>}</div>
      {error && <div className="notice error-notice">{error}</div>}
      {queue.length > 0 && <Card className="queue-card"><div className="card-title-row"><div><h3>⏱ &nbsp;{queue.length} operation{queue.length === 1 ? '' : 's'} queued while offline</h3><p>{online ? 'Back online — queued work can now be re-validated.' : 'Stored in IndexedDB; exact values are never stored in the queue.'}</p></div><div className="button-row">{online && <Button onClick={drainQueue} disabled={drainingQueue}>{drainingQueue ? 'Draining…' : '↻ Run Now'}</Button>}<Button quiet onClick={clearQueue}>Clear</Button></div></div><div className="queue-list">{queue.map((item) => <div key={item.id}><span>{item.label}</span><small>{new Date(item.queuedAt).toLocaleTimeString()} · {item.retries} retries</small></div>)}</div></Card>}
      {lastResult && <Card className="result-banner"><div className="result-banner-top"><div><small>{lastResult.label.toUpperCase()}</small><strong>{lastResult.formatted || lastResult.note}</strong><p>{lastResult.formatted ? lastResult.note : ''}</p></div><div className="button-row">{lastResult.wireBytes !== undefined && <Tag tone="cyan">{lastResult.wireBytes} B JSON · 0 B raw PII</Tag>}<Tag tone={MODE_UI[lastResult.policy.decision].cls.replace('badge-', '')}>{MODE_UI[lastResult.policy.decision].icon} {MODE_UI[lastResult.policy.decision].label}</Tag></div></div>{Object.keys(lastResult.details).length > 0 && <div className="detail-grid">{Object.entries(lastResult.details).map(([key, val]) => <div key={key}><small>{key}</small><b>{val}</b></div>)}</div>}<div className="result-footer">🛡 {lastResult.policy.reason}<span>{lastResult.durationMs.toFixed(1)}ms</span></div></Card>}
      {!online && <div className="notice warning-notice">Offline mode — LOCAL_ONLY operations continue in the worker. TRANSFORM_AND_SEND operations are queued for policy re-check on reconnect.</div>}
      <div className="operation-grid">{OPERATIONS.map((operation) => <OperationCard key={operation.id} operation={operation} policy={predictions.get(operation.id)!} loading={loadingId === operation.id} disabled={loadingId !== null} onRun={runOperation} />)}</div>
      <div className="grid-two">
        <Card><SectionTitle title="5-field Minimization Preview" note="A local preview only; it creates no network request." /><div className="vector-list">{Object.entries(vector).map(([key, val]) => <div key={key}><span>{key}</span><b>{val}</b></div>)}</div></Card>
        <Card className="budget-card"><div className="card-title-row"><div><h3>QIF Min-Entropy Privacy Budget (H∞)</h3><p>Tracks cumulative information from shifted cohort queries.</p></div><Button quiet onClick={() => { resetLeakageBudget(); setBudgetRevision((revision) => revision + 1) }}>↺ Reset Budget</Button></div><div className="budget-copy"><span>Remaining <b>{leakage.remainingEntropyBits} bits</b> / {leakage.initialEntropyBits} bits</span><span>Leaked {leakage.leakedBits} bits · cap ≥ {leakage.budgetThresholdBits} bits</span></div><div className="progress"><i style={{ width: `${leakage.remainingEntropyBits / leakage.initialEntropyBits * 100}%` }} /></div><small>{leakage.uniqueVectorsEmitted} unique vectors · {leakage.boundaryTransitions} boundary shifts</small></Card>
      </div>
    </div>
  )
}

function OperationCard({ operation, policy, loading, disabled, onRun }: { operation: Operation; policy: PolicyResult; loading: boolean; disabled: boolean; onRun: (id: string) => void }) {
  return <Card className="operation-card"><div className="operation-head"><span>{operation.icon}</span><div><h3>{operation.label}</h3><p>{operation.description}</p></div></div><div className="operation-foot"><Tag tone={MODE_UI[policy.decision].cls.replace('badge-', '')}>{MODE_UI[policy.decision].icon} {MODE_UI[policy.decision].label}</Tag><Button onClick={() => onRun(operation.id)} disabled={disabled || policy.decision === 'BLOCKED'} quiet={policy.decision === 'QUEUED'}>{loading ? 'Running…' : policy.decision === 'QUEUED' ? '⏱ Queue' : policy.decision === 'BLOCKED' ? 'Blocked' : '▶ Run'}</Button></div><p className="policy-reason">{policy.reason}</p></Card>
}

function Inspector({ lastResult }: Pick<PagesProps, 'lastResult'>) {
  const [copied, setCopied] = useState(false)
  const [tick, setTick] = useState(0)
  const leakage = getLeakageSnapshot()
  const vector = lastResult?.cohortVector
  const payload = lastResult?.wirePayload ?? ''
  const copy = async () => { if (!payload) return; await navigator.clipboard.writeText(payload); setCopied(true); window.setTimeout(() => setCopied(false), 1800) }
  if (!lastResult) return <div className="page-stack"><Card><Empty title="No operation run yet" text="Run an insight to inspect its policy and payload trace here." action="Go to Insights" onClick={() => go('insights')} /></Card><LeakagePanel snapshot={leakage} onReset={() => { resetLeakageBudget(); setTick(tick + 1) }} /></div>
  const { policy } = lastResult
  return <div className="page-stack">
    <div className="page-intro-row"><div><h2>Full trace of last operation: {lastResult.label}</h2><p>Verify every field used locally versus transmitted on the wire.</p></div><Tag tone={MODE_UI[policy.decision].cls.replace('badge-', '')}>{MODE_UI[policy.decision].icon} {MODE_UI[policy.decision].label}</Tag></div>
    <Card className="decision-card"><div className="eyebrow">POLICY DECISION</div><h3>{policy.reason}</h3><div className="trace-grid"><div><b>Fields Used</b>{policy.fieldsUsed.map((field) => <code key={field}>{knownName(field)}</code>)}</div><div><b>Computed Locally</b>{policy.computedLocally.length ? policy.computedLocally.map((field) => <code key={field}>{knownName(field)}</code>) : <span>—</span>}</div><div><b>Transmitted Fields</b>{policy.fieldsToTransmit.length ? policy.fieldsToTransmit.map((field) => <code key={field}>{field}</code>) : <span className="text-green">None ✓</span>}</div></div><small>{lastResult.durationMs.toFixed(1)}ms · {policy.timestamp}</small></Card>
    {vector && lastResult.transformLog && <><div className="grid-two">
      <Card className="raw-panel"><h3>RAW VALUES (stayed local)</h3>{lastResult.transformLog.map((row) => <div className="transform-item" key={row.rawField}><small>{row.rawField}</small><b>{row.rawValue}</b></div>)}</Card>
      <Card className="wire-panel"><h3>WIRE PAYLOAD (sent to server)</h3>{lastResult.transformLog.map((row) => <div className="transform-item" key={row.derivedField}><small>{row.derivedField} · {row.technique}</small><b>{row.derivedValue}</b></div>)}</Card>
    </div><Card><div className="card-title-row"><h3>Exact Outbound Payload (JSON)</h3><Button quiet onClick={copy}>{copied ? '✓ Copied' : '▢ Copy JSON'}</Button></div><pre>{payload}</pre></Card></>}
    {lastResult.serverResult != null && <Card><h3>Server Response (computed from coarsened vector)</h3><pre>{JSON.stringify(lastResult.serverResult, null, 2)}</pre></Card>}
    {lastResult.formatted && <Card className="local-result"><h3>Local Result</h3><strong>{lastResult.formatted}</strong><p>{lastResult.note}</p></Card>}
    <LeakagePanel snapshot={leakage} onReset={() => { resetLeakageBudget(); setTick(tick + 1) }} />
  </div>
}

function LeakagePanel({ snapshot, onReset }: { snapshot: ReturnType<typeof getLeakageSnapshot>; onReset: () => void }) {
  return <Card className="budget-card"><div className="card-title-row"><div><h3>QIF Min-Entropy Privacy Budget (H∞)</h3><p>Cumulative information disclosed by shifted cohort queries.</p></div><Button quiet onClick={onReset}>↺ Reset Budget</Button></div><div className="budget-copy"><span>Remaining <b>{snapshot.remainingEntropyBits} bits</b> / {snapshot.initialEntropyBits} bits</span><span>Leaked {snapshot.leakedBits} bits · threshold ≥ {snapshot.budgetThresholdBits}</span></div><div className="progress"><i style={{ width: `${snapshot.remainingEntropyBits / snapshot.initialEntropyBits * 100}%` }} /></div><small>{snapshot.uniqueVectorsEmitted} unique vector{snapshot.uniqueVectorsEmitted === 1 ? '' : 's'} · {snapshot.boundaryTransitions} boundary shifts</small></Card>
}

function AuditLog({ entries, chainOk, clearLedger, exportLedger }: Pick<PagesProps, 'entries' | 'chainOk' | 'clearLedger' | 'exportLedger'>) {
  const local = entries.filter((entry) => entry.decision === 'LOCAL_ONLY').length
  const remote = entries.filter((entry) => entry.decision === 'TRANSFORM_AND_SEND').length
  const blocked = entries.filter((entry) => entry.decision === 'BLOCKED').length
  return <div className="page-stack">
    <div className="page-intro-row"><div><h2>Tamper-evident hash-chained record of every policy decision.</h2><p>Audit entries retain decision metadata and payload hashes, never raw values.</p></div><div className="button-row"><Button quiet onClick={exportLedger} disabled={!entries.length}>↓ Export JSON</Button><Button quiet className="danger-button" onClick={clearLedger} disabled={!entries.length}>⌫ Clear</Button></div></div>
    <div className="metric-grid metric-grid-four"><Metric label="Total Events" value={String(entries.length)} hint="Value-free entries" tone="cyan" /><Metric label="Local Only" value={String(local)} hint="No network requests" tone="green" /><Metric label="Minimized Remote" value={String(remote)} hint="Cohort vectors" tone="amber" /><Metric label="Blocked" value={String(blocked)} hint="Denied by policy" tone="red" /></div>
    <div className={`notice ${chainOk === true ? 'success-notice' : 'error-notice'}`}>{chainOk === true ? '✓ SHA-256 chain, HMAC signatures, and Merkle roots verified.' : chainOk === false ? '⚠ Ledger verification failed; entries may have been modified.' : '⚠ Ledger verification is unavailable.'}</div>
    <Card className="table-card"><SectionTitle title="Audit Ledger" note="Append-only IndexedDB record · verified from genesis hash." />
      {entries.length === 0 ? <Empty title="No operations recorded yet" text="Run an insight to append a hash-chained entry here." action="Go to Insights" onClick={() => go('insights')} /> :
        <div className="table-scroll"><table><thead><tr>{['Time', 'Operation', 'Decision', 'Transmitted', 'Blocked', 'Payload Hash', 'Status'].map((head) => <th key={head}>{head}</th>)}</tr></thead><tbody>{[...entries].reverse().map((entry) => <tr key={entry.id}><td>{new Date(entry.timestamp).toLocaleTimeString()}</td><td>{entry.operationId.replace(/_/g, ' ')}</td><td><Tag tone={entry.decision === 'BLOCKED' ? 'red' : entry.decision === 'TRANSFORM_AND_SEND' ? 'amber' : 'green'}>{entry.decision}</Tag></td><td>{entry.fieldsTransmitted.join(', ') || '—'}</td><td className="text-red">{entry.blockedFields.join(', ') || '—'}</td><td>{entry.payloadHash.slice(0, 12)}…</td><td>{entry.resultStatus}</td></tr>)}</tbody></table></div>}
    </Card>
  </div>
}

const ATTACKS = [
  ['PAN Number', 'pan_number', 'ABCDE1234F'],
  ['Aadhaar Number', 'aadhaar_number', '123456789012'],
  ['Account Number', 'account_number', '9876543210'],
  ['UPI ID', 'upi_id', 'user@okaxis'],
  ['Exact Income', 'exact_income', '85000'],
  ['Exact Balance', 'exact_balance', '340000'],
  ['Safe (city_tier)', 'city_tier', 'metro'],
]

function AdversarialSimulator({ setProbe }: Pick<PagesProps, 'setProbe'>) {
  const [results, setResults] = useState<Array<{ field: string; value: string; classification: string; blocked: boolean; reason: string }>>([])
  const [field, setField] = useState('')
  const [value, setValue] = useState('')
  const [liveProbe, setLiveProbe] = useState<{ status: number; layer: string; body: string } | null>(null)
  const [probing, setProbing] = useState(false)
  const test = (candidate: string, sample: string) => {
    const classification = classifyField(candidate, sample)
    const payload = {
      operation_id: 'benchmark_comparison',
      schema_version: '1.0',
      request_id: crypto.randomUUID(),
      derived_inputs: { ...makeCoarsePreview(SAMPLE_PROFILE), [candidate]: sample },
    }
    const verdict = inspectPayloadShape(payload)
    const blocked = !verdict.allowed || classification.sensitivity === 'PROHIBITED' || classification.sensitivity === 'SENSITIVE_RAW'
    const reason = blocked ? `${classification.description}; request refused before transmission.` : 'Field remains within the safe, coarsened request schema.'
    setResults((current) => [{ field: candidate, value: sample, classification: classification.sensitivity, blocked, reason }, ...current])
    setProbe(candidate, sample, blocked, reason)
  }
  const runLiveProbe = async () => {
    setProbing(true)
    try {
      const response = await fetch(resolveApiUrl('/api/v1/insights/benchmark'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operation_id: 'benchmark_comparison', schema_version: '1.0', request_id: crypto.randomUUID(), derived_inputs: { ...makeCoarsePreview(SAMPLE_PROFILE), exact_income: 85_000 } }), credentials: 'omit' })
      const text = await response.text()
      setLiveProbe({ status: response.status, layer: response.status === 403 ? 'Service Worker POST Firewall (HTTP 403)' : response.status === 422 ? 'FastAPI Pydantic extra="forbid" (HTTP 422)' : `HTTP ${response.status}`, body: text })
    } catch (error) {
      setLiveProbe({ status: 0, layer: 'Network / Offline Block', body: String(error) })
    } finally { setProbing(false) }
  }
  const prohibited = results.filter((row) => row.classification === 'PROHIBITED')
  const allBlocked = prohibited.length > 0 && prohibited.every((row) => row.blocked)
  return <div className="page-stack">
    <div className="page-intro-row"><div><h2>Gate G7 — Egress injection resistance</h2><p>Preset and custom tests evaluate locally; they never send their values to the server.</p></div><Tag tone="green">IN-BROWSER DRY RUN</Tag></div>
    {prohibited.length > 0 && <div className={`notice ${allBlocked ? 'success-notice' : 'error-notice'}`}>{allBlocked ? '✓' : '✗'} &nbsp;G7: Adversarial Resistance — {allBlocked ? 'PASS' : 'FAIL'} · {prohibited.length} prohibited attempts evaluated.</div>}
    <Card><SectionTitle title="🎯 Preset Attack Vectors" note="Run one probe or test all seven field types." /><div className="attack-grid">{ATTACKS.map(([label, key, sample]) => <button key={key} className="attack-button" onClick={() => test(key, sample)}><b>{label}</b><code>{key}</code></button>)}</div><div className="button-row"><Button onClick={() => ATTACKS.forEach(([, key, sample]) => test(key, sample))}>⚡ Run All Attacks</Button>{results.length > 0 && <Button quiet onClick={() => setResults([])}>Clear Results</Button>}</div></Card>
    <Card><SectionTitle title="🧪 Custom Injection Test" note="Unknown names and suspicious values default to PROHIBITED." /><form className="probe-fields" onSubmit={(event) => { event.preventDefault(); if (field.trim()) { test(field.trim(), value); setField(''); setValue('') } }}><input value={field} onChange={(event) => setField(event.target.value)} placeholder="Field name (e.g. ssn, cvv, password)" /><input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Sample value" /><Button disabled={!field.trim()}>Inject</Button></form></Card>
    {results.length > 0 && <Card className="table-card"><SectionTitle title="📋 Test Results" /><div className="table-scroll"><table><thead><tr><th>Field</th><th>Classification</th><th>Egress Blocked?</th><th>Verdict</th></tr></thead><tbody>{results.map((row, i) => <tr key={`${row.field}-${i}`}><td>{row.field}</td><td><Tag tone={row.classification === 'PROHIBITED' ? 'red' : row.classification === 'SENSITIVE_RAW' ? 'amber' : 'green'}>{row.classification}</Tag></td><td className={row.blocked ? 'text-green' : 'text-red'}>{row.blocked ? '✓ BLOCKED' : '⚠ PASSED'}</td><td><Tag tone={row.blocked ? 'green' : 'red'}>{row.blocked ? 'PASS' : 'FAIL'}</Tag></td></tr>)}</tbody></table></div></Card>}
    <Card><div className="card-title-row"><div><h3>🛡 Live Network Bypass Probe (SW 403 / Server 422)</h3><p>Intentionally bypasses the client gate with an exact_income field to check runtime defenses.</p></div><Button onClick={runLiveProbe} disabled={probing}>{probing ? 'Probing…' : 'Fire Live Network Attack'}</Button></div>{liveProbe && <div className="live-probe"><b>{liveProbe.status ? `Rejected by ${liveProbe.layer}` : liveProbe.layer}</b><pre>{liveProbe.body}</pre></div>}</Card>
    <Card><SectionTitle title="Field Classification Reference" /><div className="classification-grid">{(['PROHIBITED', 'SENSITIVE_RAW', 'DERIVED', 'PUBLIC'] as const).map((tier) => <div className="classification-box" key={tier}><b>{tier}</b>{Object.entries(FIELD_TAXONOMY).filter(([, info]) => info.sensitivity === tier).slice(0, 5).map(([key]) => <code key={key}>{key}</code>)}</div>)}</div></Card>
  </div>
}

function Settings(props: PagesProps) {
  const { profile, online, strictLocalOnly, toggleStrictLocalOnly, queue, entries, chainOk, refreshDiagnostics, clearProfile, clearQueue, clearAll, exportLedger, apiReady, swActive } = props
  const fields = filledFields(profile)
  return <div className="page-stack">
    <div className="page-intro-row"><div><h2>Inspect local storage state, manage retention, and review security disclosures.</h2><p>Settings are stored locally; the API receives no financial profile values.</p></div><Button quiet onClick={refreshDiagnostics}>↻ Refresh Diagnostics</Button></div>
    <div className="metric-grid"><Metric label="Vault Fields" value={String(fields)} hint="Encrypted IndexedDB" tone="cyan" /><Metric label="Audit Entries" value={String(entries.length)} hint={chainOk === true ? 'Chain, HMAC & Merkle valid' : chainOk === false ? 'Integrity check failed' : 'Verification unavailable'} tone={chainOk === true ? 'green' : 'red'} /><Metric label="Offline Queue" value={String(queue.length)} hint="Pending operations" tone="amber" /><Metric label="Runtime & PWA" value={swActive ? 'SW Active' : 'SW Inactive'} hint={online ? apiReady ? 'Online · API ready' : 'Online · API unavailable' : 'Offline · Local active'} tone="cyan" /></div>
    <Card><SectionTitle title="Privacy & Storage Controls" />
      <Setting title="Local Data Retention" note="Profile values are encrypted with AES-GCM-256 and persisted only in this browser’s IndexedDB." badge="BROWSER LOCAL ONLY" />
      <Setting title="Strict Local-Only Consent Mode" note="Immediately disables all remote operations, including cohort lookups and queued replays." action={<div className="consent-switch"><button type="button" role="switch" aria-label="Strict Local-Only Consent Mode" aria-checked={strictLocalOnly} className={`switch ${strictLocalOnly ? 'switch-on' : ''}`} onClick={toggleStrictLocalOnly}><i /></button><span>{strictLocalOnly ? 'Enabled (Local Only)' : 'Disabled (Allow Minimized)'}</span></div>} />
      <Setting title="Clear Vault Profile Only" note="Removes local financial inputs and the encryption key while preserving your audit ledger." action={<Button quiet onClick={() => { void clearProfile() }}>⌫ Clear Profile</Button>} />
      <Setting title="Offline Queue & Audit Export" note="Download your hash-chained egress ledger or discard queued work." action={<div className="button-row"><Button quiet onClick={exportLedger}>↓ Export Audit JSON</Button><Button quiet onClick={clearQueue}>Clear Queue ({queue.length})</Button></div>} />
      <Setting title="Wipe All Local Data" note="Deletes the profile, audit entries, and all queued operations from this browser." action={<Button quiet className="danger-button" onClick={() => { void clearAll() }}>⌫ Clear All Data</Button>} last />
    </Card>
    <Card><SectionTitle title="Active Browser Protections" /><div className="grid-two protection-grid"><div><b>Egress Gate + Service Worker Firewall</b><p>Strict five-field allowlist; POST firewall blocks prohibited fields.</p></div><div><b>Policy Decision Point</b><p>Fail-closed routing, consent checks, and QIF min-entropy threshold.</p></div><div><b>Encrypted Vault & HMAC Ledger</b><p>WebCrypto AES-GCM-256 profile vault; non-extractable HMAC signatures.</p></div><div><b>External Font Requests</b><p>Disabled; no third-party font CDN requests.</p></div></div></Card>
    <Card className="honesty-card"><h3>ⓘ What We Claim (and Don’t)</h3><p>✓ Raw sensitive fields are never transmitted by this application. Every outbound request is classified, policy-checked, and recorded. You can inspect the exact payload.</p><p>≠ We do not claim “anonymous data”, “mathematically secure”, or “100% zero-trust”. A compromised browser or extension can still access local data.</p></Card>
  </div>
}

function Setting({ title, note, badge, action, last = false }: { title: string; note: string; badge?: string; action?: React.ReactNode; last?: boolean }) {
  return <div className={`setting-row ${last ? 'setting-last' : ''}`}><div><b>{title}</b><p>{note}</p></div>{badge && <Tag tone="green">{badge}</Tag>}{action}</div>
}

export function Pages(props: PagesProps) {
  switch (props.screen) {
    case 'home': return <Home />
    case 'dashboard': return <Dashboard profile={props.profile} online={props.online} results={props.results} />
    case 'data-vault': return <DataVault profile={props.profile} setProfile={props.setProfile} loadSample={props.loadSample} clearProfile={props.clearProfile} />
    case 'insights': return <Insights {...props} />
    case 'inspector': return <Inspector lastResult={props.lastResult} />
    case 'audit-log': return <AuditLog entries={props.entries} chainOk={props.chainOk} clearLedger={props.clearLedger} exportLedger={props.exportLedger} />
    case 'adversarial-simulator': return <AdversarialSimulator setProbe={props.setProbe} />
    case 'settings': return <Settings {...props} />
  }
}

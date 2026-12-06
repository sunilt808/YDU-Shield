import { useMemo, useState, type ReactNode } from 'react'
import type { FinanceProfile, Screen } from '../core/model'
import { PROFILE_FIELDS, SAMPLE_PROFILE } from '../core/model'
import { buildCohortVector, getTransformLog, type CohortVector } from '../core/minimizer'
import { decide } from '../core/policy'
import { OPERATIONS, MODE_UI, type Operation } from '../core/operations'
import { classifyField, FIELD_TAXONOMY, SENSITIVITY_UI } from '../core/classifier'
import { getLeakageSnapshot, projectRemainingEntropyBits } from '../core/leakageMeter'
import { inspectPayloadShape } from '../core/privacy'
import { getEgressMetrics, recordBlockedRawAttempt, resolveApiUrl, type LdpAggregateResult } from '../core/egress'
import { LDP_EPSILON_BUDGET } from '../core/ldp'
import type { LedgerEntry } from '../core/ledger'
import type { QueuedOperation } from '../storage/offlineQueue'
import type { PolicyResult } from '../core/policy'
import {
  AlertIcon,
  ArrowRightIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  FlaskIcon,
  InsightsIcon,
  InspectorIcon,
  LockIcon,
  PlayIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SimulatorIcon,
  TrashIcon,
  VaultIcon,
} from '../components/Icons'
import { BreakShield } from '../components/BreakShield'
import { AttackerView } from '../components/AttackerView'
import { buildReceipt } from '../core/receipt'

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
  retryable?: boolean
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
  localLdpEnabled: boolean
  toggleLocalLdp: () => void
  epsilonSpent: number
  coverTrafficEnabled: boolean
  toggleCoverTraffic: () => void
  decoysSent: number
  results: OperationResult[]
  lastResult: OperationResult | null
  loadingId: string | null
  error: string | null
  runOperation: (id: string) => void
  queue: QueuedOperation[]
  drainQueue: (force?: boolean) => void
  drainingQueue: boolean
  runLdpAggregate: (reportCount: number, epsilonTotal: number) => Promise<LdpAggregateResult>
  leakageRevision: number
  resetQifBudget: () => Promise<void>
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
  vaultPassphraseEnabled: boolean
  vaultLocked: boolean
  enablePassphraseLock: (passphrase: string) => Promise<void>
  unlockVault: (passphrase: string) => Promise<void>
  lockVault: () => void
  disablePassphraseLock: () => Promise<void>
}

const PIPELINE = [
  ['01', 'Field Classifier', 'Every field is deterministically labeled PROHIBITED, SENSITIVE_RAW, DERIVED, or PUBLIC. Unknown fields fail closed as PROHIBITED.'],
  ['02', 'Fail-Closed PDP', 'The Policy Decision Point selects LOCAL_ONLY, TRANSFORM_AND_SEND, REMOTE_SAFE, QUEUED, or BLOCKED. Exceptions fail closed.'],
  ['03', 'Isolated Web Worker', 'Budget, savings rate, DTI, new-regime tax, and credit utilization run off-thread without DOM or network access.'],
  ['04', '5-Field Minimizer & Egress Gate', 'Remote cohort lookups transmit only an allowlisted, coarsened 5-field vector validated before any request leaves the browser.'],
  ['05', 'Local Reconstruction & Ledger', 'Rates are personalized locally from cohort curves; decisions are recorded in a SHA-256 hash-chain with HMAC signatures.'],
] as const

const FIELD_PLACEHOLDERS: Partial<Record<keyof FinanceProfile, string>> = {
  panNumber: 'e.g. ABCDE1234F',
  accountNumber: 'e.g. 1234567890',
  monthlyIncome: 'e.g. 85000',
  monthlySpending: 'e.g. 52000',
  liquidSavings: 'e.g. 18000',
  loanAmount: 'e.g. 500000',
  creditCeiling: 'e.g. 60000',
  creditOutstanding: 'e.g. 12000',
  monthlyDebt: 'e.g. 12000',
  deductions: 'e.g. 50000',
}

const localIds = ['monthly_budget', 'savings_rate', 'dti_calculation', 'tax_estimate', 'utilization_check']
const remoteIds = ['benchmark_comparison', 'loan_eligibility', 'rate_percentile']
const knownName = (field: string) => FIELD_TAXONOMY[field]?.label ?? field
const filledFields = (profile: FinanceProfile) =>
  PROFILE_FIELDS.filter(({ key }) => profile[key] !== undefined && profile[key] !== '').length

function go(screen: Screen) {
  window.location.hash = screen
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>
}

function SectionTitle({ title, note, action }: { title: string; note?: string; action?: ReactNode }) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {action}
    </div>
  )
}

function Tag({ children, tone = 'cyan' }: { children: ReactNode; tone?: string }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}

function Button({
  children,
  onClick,
  quiet = false,
  disabled = false,
  className = '',
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  quiet?: boolean
  disabled?: boolean
  className?: string
  type?: 'button' | 'submit'
}) {
  return (
    <button
      type={type}
      className={`button ${quiet ? 'button-quiet' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

function Metric({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: string }) {
  return (
    <Card className="metric-card">
      <span>{label}</span>
      <b className={`text-${tone}`}>{value}</b>
      <small>{hint}</small>
    </Card>
  )
}

function Empty({ title, text, action, onClick }: { title: string; text: string; action?: string; onClick?: () => void }) {
  return (
    <div className="empty-state">
      <span aria-hidden="true"><ShieldCheckIcon size={28} /></span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action && (
        <Button onClick={onClick}>
          {action} <ArrowRightIcon size={15} />
        </Button>
      )}
    </div>
  )
}

function Home() {
  return (
    <div className="page-stack">
      <Card className="hero-card">
        <div className="hero-glow" />
        <div className="hero-mark"><img src="/shield-logo.svg" alt="" /></div>
        <div className="hero-content">
          <div className="hero-pills">
            <Tag tone="cyan"><LockIcon size={11} /> AES-GCM-256 Vault</Tag>
            <Tag tone="green"><ShieldCheckIcon size={11} /> 5-Field Egress Gate</Tag>
            <Tag tone="blue">SHA-256 + HMAC Ledger</Tag>
          </div>
          <h2>YDU-<span>Shield</span></h2>
          <h3>Your Data yours <em>— with our Shield.</em></h3>
          <p>Personal finance intelligence without surrendering raw financial numbers. Exact income, expenses, balances, and identity fields stay strictly inside your browser; remote cohort computation receives only a coarsened five-field vector.</p>
          <div className="button-row">
            <Button onClick={() => go('dashboard')}>
              Open Workspace <ArrowRightIcon size={15} />
            </Button>
            <Button quiet onClick={() => go('data-vault')}>
              <VaultIcon size={15} /> Enter Data Vault
            </Button>
            <Button quiet onClick={() => go('adversarial-simulator')}>
              <SimulatorIcon size={15} /> G7 Attack Simulator
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid-two">
        <Card className="comparison comparison-risk">
          <h3><AlertIcon size={15} /> Traditional Finance Apps</h3>
          <ul>
            <li>Ship raw salary, expenses, EMI, and identity numbers to centralized servers.</li>
            <li>Perform basic arithmetic remotely when a browser can compute it locally.</li>
            <li>Offer little visibility into which fields actually leave the device.</li>
          </ul>
        </Card>
        <Card className="comparison comparison-safe">
          <h3><ShieldCheckIcon size={15} /> YDU-Shield Defense-in-Depth Architecture</h3>
          <ul>
            <li>Runs five sensitive calculations in an isolated local worker with <strong>zero network requests</strong>.</li>
            <li>Enforces a five-field cohort allowlist in the client, Service Worker, and FastAPI schema.</li>
            <li>Reconstructs personalized rates locally and records decisions in a signed hash-chain.</li>
          </ul>
        </Card>
      </div>

      <section>
        <SectionTitle
          title="5-Layer Privacy Architecture"
          note="Every operation passes deterministic classification, policy routing, and egress validation."
          action={
            <button type="button" className="text-button" onClick={() => go('inspector')}>
              <InspectorIcon size={13} /> Inspect Wire Traffic
            </button>
          }
        />
        <div className="pipeline-grid">
          {PIPELINE.map(([number, title, text]) => (
            <Card className="pipeline-card" key={number}>
              <div className="pipeline-head">
                <b>{number}</b>
                <Tag tone={number === '02' ? 'amber' : 'cyan'}>LAYER {number}</Tag>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </Card>
          ))}
        </div>
      </section>

      <div className="grid-two">
        <Card>
          <div className="card-title-row">
            <h3><LockIcon size={14} /> Local-Only Operations (5)</h3>
            <Tag tone="green">0 NETWORK CALLS</Tag>
          </div>
          <ul className="operation-list">
            {localIds.map((id) => (
              <li key={id}>
                <i />
                {id === 'tax_estimate' ? 'New-Regime Tax Estimate (FY24-25)' : OPERATIONS.find((op) => op.id === id)?.label}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <div className="card-title-row">
            <h3><InsightsIcon size={14} /> Minimized Remote Operations (3)</h3>
            <Tag tone="amber">5-FIELD VECTOR ONLY</Tag>
          </div>
          <ul className="operation-list">
            {remoteIds.map((id) => (
              <li key={id}>
                <i className="amber-dot" />
                {OPERATIONS.find((op) => op.id === id)?.label}
              </li>
            ))}
          </ul>
          <p className="muted small top-rule">Offline? Remote operations queue in IndexedDB and are re-validated before replay.</p>
        </Card>
      </div>
    </div>
  )
}

function Dashboard({ profile, online, results, strictLocalOnly }: Pick<PagesProps, 'profile' | 'online' | 'results' | 'strictLocalOnly'>) {
  const fields = filledFields(profile)
  const local = results.filter((result) => result.policy.decision === 'LOCAL_ONLY').length
  const remote = results.filter((result) => result.policy.decision === 'TRANSFORM_AND_SEND').length
  const completeness = Math.round((fields / PROFILE_FIELDS.length) * 100)

  const { outboundBytes, blockedRawAttempts } = getEgressMetrics()

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Workspace Dashboard</h2>
          <p>Live telemetry of local vault state, policy routing, and egress activity.</p>
        </div>
        <div className="button-row">
          <Button quiet onClick={() => go('data-vault')}>
            <VaultIcon size={15} /> {fields ? 'Edit Vault' : 'Load Data'}
          </Button>
          <Button onClick={() => go('insights')}>
            <InsightsIcon size={15} /> Run Insights <ArrowRightIcon size={15} />
          </Button>
        </div>
      </div>

      <div className="grid-three">
        <Metric label="Local Vault Fields" value={`${fields} / ${PROFILE_FIELDS.length}`} hint={`${completeness}% populated locally`} tone="cyan" />
        <Metric label="Local-Only Runs" value={String(local)} hint="0 network requests" tone="green" />
        <Metric label="Minimized Remote" value={String(remote)} hint={strictLocalOnly ? 'Strict Local-Only active' : online ? '5-field CohortVector' : 'Offline — queuing active'} tone="amber" />
      </div>

      <div className="grid-two">
        <Card className="metric-card">
          <span>Outbound payload this session: {outboundBytes} B (banded fields only)</span>
          <b className="text-cyan">{outboundBytes} B</b>
          <small>Measured serialized JSON passed through the egress gate</small>
        </Card>
        <Card className="metric-card">
          <span>Raw-field requests blocked: {blockedRawAttempts}</span>
          <b className="text-green">{blockedRawAttempts}</b>
          <small>Requests rejected by the egress gate or service worker</small>
        </Card>
      </div>

      <section>
        <SectionTitle title="Quick Workflow" note="Follow the three-step local-first flow from vault entry to cryptographic verification." />
        <div className="grid-three">
          {[
            { Icon: VaultIcon, title: '1. Populate Data Vault', note: 'Enter or load sample financial data locally. Prohibited fields never leave the browser.', target: 'data-vault' as const },
            { Icon: InsightsIcon, title: '2. Run Financial Insights', note: 'Execute five local Web Worker operations and three minimized cohort lookups.', target: 'insights' as const },
            { Icon: InspectorIcon, title: '3. Verify Wire & Ledger', note: 'Inspect raw-vs-wire payloads and verify your SHA-256 hash-chained audit trail.', target: 'inspector' as const },
          ].map(({ Icon, title, note, target }) => (
            <button type="button" key={target} className="workflow-card" onClick={() => go(target)}>
              <span><Icon size={17} /></span>
              <b>{title}</b>
              <p>{note}</p>
              <small>Open <ArrowRightIcon size={12} /></small>
            </button>
          ))}
        </div>
      </section>

      <Card>
        <SectionTitle
          title="Recent Operations"
          note="Most recent policy decisions in this browser session."
          action={
            <button type="button" className="text-button" onClick={() => go('audit-log')}>
              Audit Log <ArrowRightIcon size={12} />
            </button>
          }
        />
        {results.length ? (
          <div className="recent-list">
            {results.slice(0, 6).map((result) => (
              <button type="button" className="recent-row" key={result.id} onClick={() => go('inspector')}>
                <span className="recent-icon">{MODE_UI[result.policy.decision].icon}</span>
                <span className="recent-copy">
                  <b>{result.label}</b>
                  <small>{new Date(result.timestamp).toLocaleTimeString()} · {result.durationMs.toFixed(0)}ms</small>
                </span>
                <Tag tone={MODE_UI[result.policy.decision].cls.replace('badge-', '')}>{MODE_UI[result.policy.decision].label}</Tag>
                <strong>{result.formatted || result.policy.decision}</strong>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title="No operations executed yet"
            text="Load sample data in your Data Vault, then choose an insight to begin."
            action="Go to Data Vault"
            onClick={() => go('data-vault')}
          />
        )}
      </Card>

      <div className="notice">
        <ShieldCheckIcon size={16} />
        <p>Raw sensitive financial fields are <strong>never transmitted</strong> by this application. Trust in delivered client code remains an assumption; verify requests in DevTools or the Execution Inspector.</p>
      </div>
    </div>
  )
}

function DataVault(props: Pick<PagesProps, 'profile' | 'setProfile' | 'loadSample' | 'clearProfile' | 'vaultPassphraseEnabled' | 'vaultLocked' | 'enablePassphraseLock' | 'unlockVault' | 'lockVault' | 'disablePassphraseLock'>) {
  const { profile, setProfile, loadSample, clearProfile, vaultPassphraseEnabled, vaultLocked, enablePassphraseLock, unlockVault, lockVault, disablePassphraseLock } = props
  const [probe, setProbe] = useState('')
  const [value, setValue] = useState('')
  const [notice, setNotice] = useState('')
  const filled = filledFields(profile)
  const completeness = Math.round((filled / PROFILE_FIELDS.length) * 100)
  const previewVector = useMemo(() => buildCohortVector(profile), [profile])

  const groups = [
    { title: 'Protected Identity — Never Transmitted', type: 'identity', fields: PROFILE_FIELDS.filter((field) => field.group === 'identity'), note: 'These identifiers stay strictly in your browser. The egress gate blocks attempts to send them.' },
    { title: 'Sensitive Financial — Stays Local', type: 'financial', fields: PROFILE_FIELDS.filter((field) => field.group === 'financial'), note: 'Exact values are used locally; only coarsened cohort bands are derived for remote insights.' },
    { title: 'Preferences — Shared Safely', type: 'preference', fields: PROFILE_FIELDS.filter((field) => field.group === 'preference'), note: 'Broad, non-identifying categories may be included in minimized cohort requests.' },
  ]

  const update = (key: keyof FinanceProfile, input: string, numeric: boolean) => {
    const parsed = Number(input)
    const nextValue = numeric
      ? (input === '' || !Number.isFinite(parsed) ? undefined : Math.max(0, parsed))
      : (input || undefined)
    if (nextValue === undefined) {
      const next = { ...profile }
      delete next[key]
      setProfile(next)
      return
    }
    setProfile({ ...profile, [key]: nextValue })
  }

  const showNotice = (message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2600)
  }

  const classified = probe ? classifyField(probe, value) : null

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Your data lives here — in your browser.</h2>
          <p>Sensitivity tiers are enforced automatically; exact inputs stay in your AES-GCM-256 vault.</p>
        </div>
        <div className="button-row">
          <Button quiet disabled={vaultLocked} onClick={() => { loadSample(); showNotice('Sample financial profile loaded locally.') }}>
            <FlaskIcon size={15} /> Load Sample
          </Button>
          <Button
            quiet
            className="danger-button"
            onClick={() => {
              void clearProfile().then((cleared) => {
                if (cleared) showNotice('Vault profile cleared from this browser.')
              })
            }}
          >
            <TrashIcon size={15} /> Clear All
          </Button>
          {filled > 0 && !vaultLocked && (
            <Button onClick={() => go('insights')}>
              Run Insights <ArrowRightIcon size={15} />
            </Button>
          )}
        </div>
      </div>

      {notice && <div className="notice success-notice" role="status"><ShieldCheckIcon size={15} /> {notice}</div>}

      <PassphraseVaultCard
        vaultPassphraseEnabled={vaultPassphraseEnabled}
        vaultLocked={vaultLocked}
        enablePassphraseLock={enablePassphraseLock}
        unlockVault={unlockVault}
        lockVault={lockVault}
        disablePassphraseLock={disablePassphraseLock}
      />

      <Card className="completion-card">
        <div>
          Profile completeness: <b>{filled}</b> / {PROFILE_FIELDS.length} fields populated <span className="muted">({completeness}%)</span>
        </div>
        <progress className="progress" value={completeness} max={100} aria-label="Profile completeness" />
      </Card>

      <fieldset className="vault-fieldset" disabled={vaultLocked}>
      {groups.map((group) => (
        <Card className={`vault-group vault-${group.type}`} key={group.title}>
          <div>
            <h3>{group.title}</h3>
            <p>{group.note}</p>
          </div>
          <div className="vault-fields">
            {group.fields.map((field) => {
              const info = FIELD_TAXONOMY[field.field]
              const current = profile[field.key]
              const options = field.kind === 'city' ? ['metro', 'tier1', 'tier2'] : field.kind === 'purpose' ? ['home', 'vehicle', 'education', 'personal', 'business'] : []
              const tone = info.sensitivity === 'PROHIBITED' ? 'red' : info.sensitivity === 'SENSITIVE_RAW' ? 'amber' : 'green'
              return (
                <label className="vault-field" key={field.field}>
                  <span>
                    <i aria-hidden="true">{SENSITIVITY_UI[info.sensitivity].icon}</i>
                    {field.label}
                    <Tag tone={tone}>{info.sensitivity}</Tag>
                  </span>
                  {field.kind ? (
                    <select value={String(current ?? '')} onChange={(event) => update(field.key, event.target.value, false)}>
                      <option value="">Select…</option>
                      {options.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : (
                    <div className="input-wrap">
                      {field.unit && <i>{field.unit}</i>}
                      <input
                        type={field.group === 'identity' ? 'text' : 'number'}
                        min="0"
                        inputMode={field.group === 'identity' ? undefined : 'decimal'}
                        value={current ?? ''}
                        onChange={(event) => update(field.key, event.target.value, field.group === 'financial')}
                        placeholder={FIELD_PLACEHOLDERS[field.key] ?? info.description}
                      />
                    </div>
                  )}
                  <small>{info.description}</small>
                </label>
              )
            })}
          </div>
        </Card>
      ))}
      </fieldset>

      <Card>
        <SectionTitle
          title="Live 5-Field Minimization Preview"
          note="Derived locally as you edit. Only these coarsened categories can ever leave your device for cohort insights."
        />
        <div className="vector-chip-grid">
          {Object.entries(previewVector).map(([key, val]) => (
            <div className="vector-chip" key={key}>
              <small>{key}</small>
              <b>{val}</b>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle title="Test Unknown / Custom Field Classification" note="Try a custom key or a sample value to verify the conservative fail-closed classifier." />
        <div className="probe-fields">
          <input value={probe} onChange={(event) => setProbe(event.target.value)} placeholder="Custom field key (e.g. upi_handle)" />
          <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Optional sample value (e.g. user@okaxis)" />
        </div>
        {classified && (
          <div className="classifier-result">
            <Tag tone={classified.sensitivity === 'PROHIBITED' ? 'red' : classified.sensitivity === 'SENSITIVE_RAW' ? 'amber' : 'green'}>
              {classified.sensitivity}
            </Tag>
            <span>{classified.description}</span>
            <code>allowedRemote={String(classified.allowedRemote)}</code>
          </div>
        )}
      </Card>
    </div>
  )
}

function Insights(props: PagesProps) {
  const { profile, online, strictLocalOnly, lastResult, loadingId, error, runOperation, queue, drainQueue, drainingQueue, clearQueue, runLdpAggregate, apiReady, leakageRevision, resetQifBudget, localLdpEnabled } = props
  const [filterMode, setFilterMode] = useState<'all' | 'local' | 'cohort' | 'public'>('all')
  const vector = useMemo(() => buildCohortVector(profile), [profile])
  const leakage = getLeakageSnapshot()
  const predictions = useMemo(() => {
    const projected = projectRemainingEntropyBits(vector)
    return new Map(OPERATIONS.map((operation) => {
      let policy = decide(operation, profile, online, strictLocalOnly, localLdpEnabled ? Number.POSITIVE_INFINITY : projected)
      if (operation.mode === 'cohort' && apiReady === false && policy.decision === 'TRANSFORM_AND_SEND') {
        policy = { ...policy, decision: 'QUEUED', reason: 'Cohort API health check reports unavailable; only the minimized request will be queued.' }
      }
      return [operation.id, policy]
    }))
  }, [profile, online, strictLocalOnly, vector, apiReady, localLdpEnabled, leakageRevision, leakage.remainingEntropyBits, leakage.uniqueVectorsEmitted])

  const filteredOperations = useMemo(
    () => filterMode === 'all' ? OPERATIONS : OPERATIONS.filter((op) => op.mode === filterMode),
    [filterMode],
  )

  const unknownCreditResult = lastResult?.cohortVector?.credit_tier === 'unknown'
  const populationFallbackResult = lastResult?.note.includes('population_fallback') ?? false

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Run operations, inspect results, manage the offline queue.</h2>
          <p>Policy engine routes between the isolated Web Worker, minimized cohort API, and zero-input public reference.</p>
        </div>
        {lastResult && (
          <Button quiet onClick={() => go('inspector')}>
            <InspectorIcon size={15} /> Inspect Last Trace
          </Button>
        )}
      </div>

      {error && <div className="notice error-notice" role="alert"><AlertIcon size={15} /> {error}</div>}

      {lastResult && (unknownCreditResult || populationFallbackResult) && (
        <div className="notice warning-notice" role="status">
          <AlertIcon size={15} />
          <div>
            {unknownCreditResult && <p>Credit tier was unavailable or randomized. This result generalizes across tiers and is not credit-tier-specific.</p>}
            {populationFallbackResult && <p>No sufficiently large matching cohort was available; this result uses population-level synthetic statistics, not a personalized cohort.</p>}
          </div>
        </div>
      )}

      {queue.length > 0 && (
        <Card className="queue-card">
          <div className="card-title-row">
            <div>
              <h3><ClockIcon size={15} /> {queue.length} operation{queue.length === 1 ? '' : 's'} queued</h3>
              <p>
                {strictLocalOnly
                  ? 'Strict Local-Only consent prevents queued replay.'
                  : online
                    ? apiReady === true
                      ? 'Queued vectors are re-validated before retry.'
                      : 'Waiting for the cohort API health check.'
                    : 'Offline; minimized requests are stored in IndexedDB.'}
              </p>
            </div>
            <div className="button-row">
              {online && (
                <Button onClick={() => drainQueue(true)} disabled={drainingQueue || apiReady !== true || strictLocalOnly}>
                  <RefreshIcon size={14} /> {drainingQueue ? 'Draining…' : 'Run Now'}
                </Button>
              )}
              <Button quiet onClick={clearQueue}>Clear</Button>
            </div>
          </div>
          <div className="queue-list">
            {queue.map((item) => (
              <div key={item.id}>
                <span>{item.label}</span>
                <small title={item.lastError}>
                  {item.status === 'needs_attention'
                    ? `Needs attention · ${item.retries} attempts`
                    : item.nextAttemptAt
                      ? `Retry scheduled · ${item.retries} retries`
                      : `${item.retries} retries`}
                  {item.lastError ? ` · ${item.lastError}` : ''}
                </small>
              </div>
            ))}
          </div>
        </Card>
      )}

      {lastResult && (
        <Card className="result-banner">
          <div className="result-banner-top">
            <div>
              <small>{lastResult.label.toUpperCase()}</small>
              <strong>{lastResult.formatted || lastResult.note}</strong>
              {lastResult.formatted && <p>{lastResult.note}</p>}
            </div>
            <div className="button-row">
              {lastResult.wireBytes !== undefined && <Tag tone="cyan">{lastResult.wireBytes} B JSON (banded fields only)</Tag>}
              <Tag tone={MODE_UI[lastResult.policy.decision].cls.replace('badge-', '')}>
                {MODE_UI[lastResult.policy.decision].icon} {MODE_UI[lastResult.policy.decision].label}
              </Tag>
            </div>
          </div>
          {Object.keys(lastResult.details).length > 0 && (
            <div className="detail-grid">
              {Object.entries(lastResult.details).map(([key, val]) => (
                <div key={key}>
                  <small>{key}</small>
                  <b>{val}</b>
                </div>
              ))}
            </div>
          )}
          <div className="result-footer">
            <span><ShieldCheckIcon size={13} /> {lastResult.policy.reason}</span>
            <div className="result-footer-actions">
              <span className="mono">{lastResult.durationMs.toFixed(1)}ms</span>
              <button type="button" className="text-button" onClick={() => go('inspector')}>
                Inspect trace <ArrowRightIcon size={12} />
              </button>
            </div>
          </div>
        </Card>
      )}

      {!online && (
        <div className="notice warning-notice">
          <AlertIcon size={15} />
          <p>Offline mode — <strong>LOCAL_ONLY</strong> operations continue in the worker. <strong>TRANSFORM_AND_SEND</strong> operations are queued for policy re-check on reconnect.</p>
        </div>
      )}

      <div className="filter-bar" role="tablist" aria-label="Filter operations by execution mode">
        {[
          { id: 'all' as const, label: `All (${OPERATIONS.length})` },
          { id: 'local' as const, label: `Local Only (${OPERATIONS.filter((op) => op.mode === 'local').length})` },
          { id: 'cohort' as const, label: `Minimized Cohort (${OPERATIONS.filter((op) => op.mode === 'cohort').length})` },
          { id: 'public' as const, label: `Public (${OPERATIONS.filter((op) => op.mode === 'public').length})` },
        ].map((tab) => (
          <button
            type="button"
            key={tab.id}
            role="tab"
            aria-selected={filterMode === tab.id}
            className={`filter-pill ${filterMode === tab.id ? 'filter-pill-active' : ''}`}
            onClick={() => setFilterMode(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="operation-grid">
        {filteredOperations.map((operation) => (
          <OperationCard
            key={operation.id}
            operation={operation}
            policy={predictions.get(operation.id)!}
            loading={loadingId === operation.id}
            disabled={loadingId !== null}
            onRun={runOperation}
          />
        ))}
      </div>

      <div className="grid-two">
        <Card>
          <SectionTitle title="5-field Minimization Preview" note="Uses the same canonical vector builder as execution; it creates no network request." />
          <div className="vector-list">
            {Object.entries(vector).map(([key, val]) => (
              <div key={key}>
                <span>{key}</span>
                <b>{val}</b>
              </div>
            ))}
          </div>
        </Card>
        <LeakagePanel snapshot={leakage} onReset={resetQifBudget} />
      </div>

      <AggregateResearchPanel runLdpAggregate={runLdpAggregate} online={online} strictLocalOnly={strictLocalOnly} apiReady={apiReady} />
    </div>
  )
}

function AggregateResearchPanel({ runLdpAggregate, online, strictLocalOnly, apiReady }: Pick<PagesProps, 'runLdpAggregate' | 'online' | 'strictLocalOnly' | 'apiReady'>) {
  const [reportCount, setReportCount] = useState(50)
  const [epsilonTotal, setEpsilonTotal] = useState(1)
  const [result, setResult] = useState<LdpAggregateResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const disabled = loading || !online || strictLocalOnly || apiReady !== true

  const run = async () => {
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      setResult(await runLdpAggregate(reportCount, epsilonTotal))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="table-card">
      <SectionTitle title="Aggregate / Research — LDP demonstration" note="Debias randomized categorical reports and show finite-sample uncertainty." />
      <div className="notice warning-notice">
        <AlertIcon size={15} />
        <p><strong>Synthetic demonstration only.</strong> Reports are generated locally from random categories; no profile or real participant data is used. Results do not represent a real population.</p>
      </div>
      <div className="button-row ldp-controls">
        <label className="inline-select">
          <span>Reports</span>
          <select value={reportCount} onChange={(event) => setReportCount(Number(event.target.value))}>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
          </select>
        </label>
        <label className="inline-select">
          <span>Synthetic ε per report (independent of your budget)</span>
          <select value={epsilonTotal} onChange={(event) => setEpsilonTotal(Number(event.target.value))}>
            <option value={0.5}>0.5</option>
            <option value={1}>1.0</option>
            <option value={2}>2.0</option>
            <option value={4}>4.0</option>
          </select>
        </label>
        <Button onClick={() => { void run() }} disabled={disabled}>
          <FlaskIcon size={14} /> {loading ? 'Aggregating…' : `Generate ${reportCount} randomized reports`}
        </Button>
      </div>
      {strictLocalOnly && <p className="muted small">Strict Local-Only consent disables this remote demonstration.</p>}
      {!online && <p className="muted small">Connect to the cohort API to run this demonstration.</p>}
      {apiReady === false && <p className="muted small">The cohort API is currently unavailable.</p>}
      {error && <div className="notice error-notice" role="alert"><AlertIcon size={15} /> {error}</div>}
      {result && (
        <div className="aggregate-results">
          {!result.reliable && (
            <div className="notice warning-notice" role="status">
              <AlertIcon size={15} />
              <p>Very noisy at n=50, ε=1 (0.2 per field). Shown values are clipped to a valid range and are illustrative only.</p>
            </div>
          )}
          <p className="muted small">
            {result.report_count} synthetic reports · ε {result.epsilon_total} per report ({(result.epsilon_total / 5).toFixed(2)} per field). Estimates are clipped to the valid range.
          </p>
          <div className="ldp-grid">
            {Object.entries(result.marginals).map(([field, marginal]) => (
              <div className="ldp-field-block" key={field}>
                <h3>{field.replace(/_/g, ' ')}</h3>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Estimated count</th>
                        <th>Share</th>
                        <th>95% interval</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(marginal.categories).map(([category, estimate]) => {
                        const pct = Math.max(0, Math.min(100, estimate.estimated_proportion * 100))
                        return (
                          <tr key={category}>
                            <td>{category}</td>
                            <td>{estimate.estimated_count.toFixed(1)}</td>
                            <td>
                              <div className="share-bar">
                                <progress className="share-track" value={pct} max={100} aria-label="Share of reports" />
                                <span>{pct.toFixed(0)}%</span>
                              </div>
                            </td>
                            <td>
                              {estimate.confidence_interval_95
                                ? `${estimate.confidence_interval_95[0].toFixed(1)}–${estimate.confidence_interval_95[1].toFixed(1)}`
                                : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}

function OperationCard({ operation, policy, loading, disabled, onRun }: { operation: Operation; policy: PolicyResult; loading: boolean; disabled: boolean; onRun: (id: string) => void }) {
  const modeTone = MODE_UI[policy.decision].cls.replace('badge-', '')
  return (
    <Card className="operation-card">
      <div className="operation-head">
        <span>{operation.icon}</span>
        <div>
          <div className="operation-title-row">
            <h3>{operation.label}</h3>
            <Tag tone={operation.mode === 'local' ? 'green' : operation.mode === 'cohort' ? 'amber' : 'blue'}>
              {operation.mode.toUpperCase()}
            </Tag>
          </div>
          <p>{operation.description}</p>
        </div>
      </div>
      <div className="operation-foot">
        <Tag tone={modeTone}>{MODE_UI[policy.decision].icon} {MODE_UI[policy.decision].label}</Tag>
        <Button onClick={() => onRun(operation.id)} disabled={disabled || policy.decision === 'BLOCKED'} quiet={policy.decision === 'QUEUED'}>
          {loading ? (
            'Running…'
          ) : policy.decision === 'QUEUED' ? (
            <><ClockIcon size={13} /> Queue</>
          ) : policy.decision === 'BLOCKED' ? (
            'Blocked'
          ) : (
            <><PlayIcon size={12} /> Run</>
          )}
        </Button>
      </div>
      <p className="policy-reason">{policy.reason}</p>
    </Card>
  )
}

function Inspector({ lastResult, resetQifBudget }: Pick<PagesProps, 'lastResult' | 'resetQifBudget'>) {
  const [copied, setCopied] = useState(false)
  const leakage = getLeakageSnapshot()
  const vector = lastResult?.cohortVector
  const payload = lastResult?.wirePayload ?? ''

  const copy = async () => {
    if (!payload) return
    await navigator.clipboard.writeText(payload)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  if (!lastResult) {
    return (
      <div className="page-stack">
        <Card>
          <Empty title="No operation run yet" text="Run an insight to inspect its policy and payload trace here." action="Go to Insights" onClick={() => go('insights')} />
        </Card>
        <LeakagePanel snapshot={leakage} onReset={resetQifBudget} />
      </div>
    )
  }

  const { policy } = lastResult

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Full trace of last operation: {lastResult.label}</h2>
          <p>Verify every field used locally versus transmitted on the wire.</p>
        </div>
        <div className="button-row">
          {lastResult.wireBytes !== undefined && <Tag tone="cyan">{lastResult.wireBytes} B wire JSON</Tag>}
          <Tag tone={MODE_UI[policy.decision].cls.replace('badge-', '')}>
            {MODE_UI[policy.decision].icon} {MODE_UI[policy.decision].label}
          </Tag>
        </div>
      </div>

      <Card>
        <h3>Privacy receipt</h3>
        <dl className="receipt">
          {buildReceipt(lastResult).flatMap(([term, detail]) => [<dt key={term}>{term}</dt>, <dd key={`${term}-detail`}>{detail}</dd>])}
        </dl>
      </Card>

      <Card className="decision-card">
        <div className="eyebrow">POLICY DECISION</div>
        <h3>{policy.reason}</h3>
        <div className="trace-grid">
          <div>
            <b>Fields Used</b>
            {policy.fieldsUsed.length ? policy.fieldsUsed.map((field) => <code key={field}>{knownName(field)}</code>) : <span className="muted small">None</span>}
          </div>
          <div>
            <b>Computed Locally</b>
            {policy.computedLocally.length ? policy.computedLocally.map((field) => <code key={field}>{knownName(field)}</code>) : <span className="muted small">—</span>}
          </div>
          <div>
            <b>Transmitted Fields</b>
            {policy.fieldsToTransmit.length ? policy.fieldsToTransmit.map((field) => <code key={field}>{field}</code>) : <span className="text-green">None ✓</span>}
          </div>
        </div>
        <small>{lastResult.durationMs.toFixed(1)}ms · {policy.timestamp}</small>
      </Card>

      {vector && lastResult.transformLog && (
        <>
          <div className="grid-two">
            <Card className="raw-panel">
              <h3>RAW VALUES (stayed local)</h3>
              {lastResult.transformLog.map((row) => (
                <div className="transform-item" key={row.rawField}>
                  <small>{row.rawField}</small>
                  <b>{row.rawValue}</b>
                </div>
              ))}
            </Card>
            <Card className="wire-panel">
              <h3>WIRE PAYLOAD (sent to server)</h3>
              {lastResult.transformLog.map((row) => (
                <div className="transform-item" key={row.derivedField}>
                  <small>{row.derivedField} · {row.technique}</small>
                  <b>{row.derivedValue}</b>
                </div>
              ))}
            </Card>
          </div>
          <Card>
            <div className="card-title-row">
              <h3>Exact Outbound Payload (JSON)</h3>
              <Button quiet onClick={() => { void copy() }}>
                <CopyIcon size={14} /> {copied ? 'Copied!' : 'Copy JSON'}
              </Button>
            </div>
            <pre>{payload}</pre>
          </Card>
        </>
      )}

      {lastResult.serverResult != null && (
        <Card>
          <h3>Server Response (computed from coarsened vector)</h3>
          <pre>{JSON.stringify(lastResult.serverResult, null, 2)}</pre>
        </Card>
      )}

      {lastResult.formatted && (
        <Card className="local-result">
          <h3>Local Result</h3>
          <strong>{lastResult.formatted}</strong>
          <p>{lastResult.note}</p>
        </Card>
      )}

      <LeakagePanel snapshot={leakage} onReset={resetQifBudget} />
    </div>
  )
}

function LeakagePanel({ snapshot, onReset }: { snapshot: ReturnType<typeof getLeakageSnapshot>; onReset: () => Promise<void> }) {
  return (
    <Card className="budget-card">
      <div className="card-title-row">
        <div>
          <h3>Truthful Cohort Lock (QIF heuristic)</h3>
          <p>Allows one truthful 5-field cohort vector (plus overlapping <code>unknown</code> credit tier) and stops different truthful shifts. Not differential privacy or anonymity.</p>
        </div>
        <Button quiet onClick={() => { void onReset() }}>
          <RefreshIcon size={14} /> Reset Lock
        </Button>
      </div>
      <div className="budget-copy">
        <span>Distinct truthful vectors sent: <b>{snapshot.uniqueVectorsEmitted}</b></span>
        <span>{snapshot.uniqueVectorsEmitted === 0 ? 'Unlocked (1 truthful profile allowed)' : 'Locked to sent vector (disjoint shifts blocked)'}</span>
      </div>
      <progress className="progress" value={snapshot.uniqueVectorsEmitted === 0 ? 0 : 100} max={100} aria-label="Truthful cohort lock status" />
      <small>
        Attempts are recorded before egress; failures remain charged conservatively, and clearing browser storage resets this local lock. Randomized (LDP) releases are limited by ε instead and are not counted here.
      </small>
    </Card>
  )
}

function AuditLog({ entries, chainOk, clearLedger, exportLedger }: Pick<PagesProps, 'entries' | 'chainOk' | 'clearLedger' | 'exportLedger'>) {
  const [decisionFilter, setDecisionFilter] = useState<'ALL' | 'LOCAL_ONLY' | 'TRANSFORM_AND_SEND' | 'QUEUED' | 'BLOCKED'>('ALL')
  const [search, setSearch] = useState('')

  const local = entries.filter((entry) => entry.decision === 'LOCAL_ONLY').length
  const remote = entries.filter((entry) => entry.decision === 'TRANSFORM_AND_SEND').length
  const blocked = entries.filter((entry) => entry.decision === 'BLOCKED').length

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return [...entries].reverse().filter((entry) => {
      if (decisionFilter !== 'ALL' && entry.decision !== decisionFilter) return false
      if (!query) return true
      return entry.operationId.toLowerCase().includes(query) || entry.decision.toLowerCase().includes(query) || entry.reason.toLowerCase().includes(query)
    })
  }, [entries, decisionFilter, search])

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Tamper-evident hash-chained record of every policy decision.</h2>
          <p>Audit entries retain decision metadata and payload hashes, never raw values.</p>
        </div>
        <div className="button-row">
          <Button quiet onClick={exportLedger} disabled={!entries.length}>
            <DownloadIcon size={15} /> Export JSON
          </Button>
          <Button quiet className="danger-button" onClick={clearLedger} disabled={!entries.length}>
            <TrashIcon size={15} /> Clear
          </Button>
        </div>
      </div>

      <div className="metric-grid metric-grid-four">
        <Metric label="Total Events" value={String(entries.length)} hint="Value-free entries" tone="cyan" />
        <Metric label="Local Only" value={String(local)} hint="No network requests" tone="green" />
        <Metric label="Minimized Remote" value={String(remote)} hint="Cohort vectors" tone="amber" />
        <Metric label="Blocked" value={String(blocked)} hint="Denied by policy" tone="red" />
      </div>

      <div className={`notice ${chainOk === true ? 'success-notice' : 'error-notice'}`}>
        {chainOk === true ? <ShieldCheckIcon size={16} /> : <AlertIcon size={16} />}
        <span>
          {chainOk === true
            ? 'SHA-256 chain, HMAC signatures, and Merkle roots verified.'
            : chainOk === false
              ? 'Ledger verification failed; entries may have been modified.'
              : 'Ledger verification is unavailable.'}
        </span>
      </div>

      <Card className="table-card">
        <SectionTitle title="Audit Ledger" note="Append-only IndexedDB record · verified from genesis hash. Exported JSON v2 bundles include Merkle inclusion proofs for offline verification (docs/ledger-verification.md)." />
        {entries.length > 0 && (
          <div className="ledger-toolbar">
            <div className="filter-bar">
              {(['ALL', 'LOCAL_ONLY', 'TRANSFORM_AND_SEND', 'QUEUED', 'BLOCKED'] as const).map((decision) => (
                <button
                  type="button"
                  key={decision}
                  className={`filter-pill ${decisionFilter === decision ? 'filter-pill-active' : ''}`}
                  onClick={() => setDecisionFilter(decision)}
                >
                  {decision === 'ALL' ? 'All' : decision.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="ledger-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search operation or reason…"
              aria-label="Search audit entries"
            />
          </div>
        )}
        {entries.length === 0 ? (
          <Empty title="No operations recorded yet" text="Run an insight to append a hash-chained entry here." action="Go to Insights" onClick={() => go('insights')} />
        ) : filtered.length === 0 ? (
          <Empty title="No matching entries" text="Adjust your decision filter or search query." />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Time', 'Operation', 'Decision', 'Transmitted', 'Blocked', 'Payload Hash', 'Status'].map((head) => (
                    <th key={head}>{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => (
                  <tr key={entry.id}>
                    <td>{new Date(entry.timestamp).toLocaleTimeString()}</td>
                    <td>{entry.operationId.replace(/_/g, ' ')}</td>
                    <td>
                      <Tag tone={entry.decision === 'BLOCKED' ? 'red' : entry.decision === 'TRANSFORM_AND_SEND' || entry.decision === 'QUEUED' ? 'amber' : 'green'}>
                        {entry.decision}
                      </Tag>
                    </td>
                    <td>{entry.fieldsTransmitted.join(', ') || '—'}</td>
                    <td className="text-red">{entry.blockedFields.join(', ') || '—'}</td>
                    <td><code>{entry.payloadHash.slice(0, 12)}…</code></td>
                    <td>{entry.resultStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

const ATTACKS = [
  ['PAN Number', 'pan_number', 'ABCDE1234F'],
  ['Aadhaar Number', 'aadhaar_number', '123456789012'],
  ['Account Number', 'account_number', '9876543210'],
  ['UPI ID', 'upi_id', 'user@okaxis'],
  ['Exact Income', 'exact_income', '85000'],
  ['Exact Balance', 'exact_balance', '340000'],
  ['Safe (city_tier)', 'city_tier', 'metro'],
] as const

function AdversarialSimulator({ setProbe, strictLocalOnly }: Pick<PagesProps, 'setProbe' | 'strictLocalOnly'>) {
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
      derived_inputs: { ...buildCohortVector(SAMPLE_PROFILE), [candidate]: sample },
    }
    const verdict = inspectPayloadShape(payload)
    const blocked = !verdict.allowed || classification.sensitivity === 'PROHIBITED' || classification.sensitivity === 'SENSITIVE_RAW'
    const reason = blocked ? `${classification.description}; request refused before transmission.` : 'Field remains within the safe, coarsened request schema.'
    setResults((current) => [{ field: candidate, value: sample, classification: classification.sensitivity, blocked, reason }, ...current])
    setProbe(candidate, sample, blocked, reason)
  }

  const runLiveProbe = async () => {
    if (strictLocalOnly) {
      setLiveProbe({ status: 0, layer: 'Blocked by Strict Local-Only consent', body: 'No network request was made.' })
      return
    }
    setProbing(true)
    try {
      const response = await fetch(resolveApiUrl('/api/v1/insights/benchmark'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation_id: 'benchmark_comparison',
          schema_version: '1.0',
          request_id: crypto.randomUUID(),
          derived_inputs: { ...buildCohortVector(SAMPLE_PROFILE), exact_income: 85_000 },
        }),
        credentials: 'omit',
      })
      const text = await response.text()
      if (response.status === 403) recordBlockedRawAttempt()
      setLiveProbe({
        status: response.status,
        layer: response.status === 403 ? 'Service Worker POST Firewall (HTTP 403)' : response.status === 422 ? 'FastAPI Pydantic extra="forbid" (HTTP 422)' : `HTTP ${response.status}`,
        body: text,
      })
    } catch (error) {
      setLiveProbe({ status: 0, layer: 'Network / Offline Block', body: String(error) })
    } finally {
      setProbing(false)
    }
  }

  const prohibited = results.filter((row) => row.classification === 'PROHIBITED' || row.classification === 'SENSITIVE_RAW')
  const allBlocked = prohibited.length > 0 && prohibited.every((row) => row.blocked)

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Gate G7 — Egress injection resistance</h2>
          <p>Preset and custom tests evaluate locally; they never send their values to the server.</p>
        </div>
        <Tag tone="green">DRY RUN + LIVE ATTACKS</Tag>
      </div>

      <BreakShield strictLocalOnly={strictLocalOnly} />
      <AttackerView />

      {prohibited.length > 0 && (
        <div className={`notice ${allBlocked ? 'success-notice' : 'error-notice'}`}>
          {allBlocked ? <ShieldCheckIcon size={16} /> : <AlertIcon size={16} />}
          <span>G7: Adversarial Resistance — {allBlocked ? 'PASS' : 'FAIL'} · {prohibited.length} prohibited attempt{prohibited.length === 1 ? '' : 's'} evaluated.</span>
        </div>
      )}

      <Card>
        <SectionTitle title="Preset Attack Vectors" note="Run one probe or test all seven field types." />
        <div className="attack-grid">
          {ATTACKS.map(([label, key, sample]) => (
            <button type="button" key={key} className="attack-button" onClick={() => test(key, sample)}>
              <b>{label}</b>
              <code>{key}</code>
            </button>
          ))}
        </div>
        <div className="button-row">
          <Button onClick={() => ATTACKS.forEach(([, key, sample]) => test(key, sample))}>
            <InsightsIcon size={14} /> Run All Attacks
          </Button>
          {results.length > 0 && <Button quiet onClick={() => setResults([])}>Clear Results</Button>}
        </div>
      </Card>

      <Card>
        <SectionTitle title="Custom Injection Test" note="Unknown names and suspicious values default to PROHIBITED." />
        <form
          className="probe-fields"
          onSubmit={(event) => {
            event.preventDefault()
            if (field.trim()) {
              test(field.trim(), value)
              setField('')
              setValue('')
            }
          }}
        >
          <input value={field} onChange={(event) => setField(event.target.value)} placeholder="Field name (e.g. ssn, cvv, password)" />
          <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Sample value" />
          <Button type="submit" disabled={!field.trim()}>Inject</Button>
        </form>
      </Card>

      {results.length > 0 && (
        <Card className="table-card">
          <SectionTitle title="Test Results" />
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Classification</th>
                  <th>Egress Blocked?</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {results.map((row, i) => {
                  const expectedAllowed = row.classification === 'PUBLIC' || row.classification === 'DERIVED'
                  const outcome = row.blocked
                    ? { text: '✓ BLOCKED', cls: 'text-green', verdict: 'PASS', tone: 'green' }
                    : expectedAllowed
                      ? { text: '✓ ALLOWED (schema safe)', cls: 'text-green', verdict: 'ALLOWED', tone: 'cyan' }
                      : { text: '⚠ PASSED', cls: 'text-red', verdict: 'FAIL', tone: 'red' }
                  return (
                    <tr key={`${row.field}-${i}`}>
                      <td><code>{row.field}</code></td>
                      <td><Tag tone={row.classification === 'PROHIBITED' ? 'red' : row.classification === 'SENSITIVE_RAW' ? 'amber' : 'green'}>{row.classification}</Tag></td>
                      <td className={outcome.cls}>{outcome.text}</td>
                      <td><Tag tone={outcome.tone}>{outcome.verdict}</Tag></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card>
        <div className="card-title-row">
          <div>
            <h3>Live Network Bypass Probe (SW 403 / Server 422)</h3>
            <p>Intentionally bypasses the client gate with an exact_income field to check runtime defenses.</p>
          </div>
          <Button onClick={() => { void runLiveProbe() }} disabled={probing || strictLocalOnly}>
            <SimulatorIcon size={14} /> {probing ? 'Probing…' : strictLocalOnly ? 'Disabled by consent' : 'Fire Live Network Attack'}
          </Button>
        </div>
        {strictLocalOnly && <p className="muted small">Strict Local-Only consent prevents all network probes.</p>}
        {liveProbe && (
          <div className="live-probe">
            <b>{liveProbe.status ? `Rejected by ${liveProbe.layer}` : liveProbe.layer}</b>
            <pre>{liveProbe.body}</pre>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle title="Field Classification Reference" />
        <div className="classification-grid">
          {(['PROHIBITED', 'SENSITIVE_RAW', 'DERIVED', 'PUBLIC'] as const).map((tier) => (
            <div className="classification-box" key={tier}>
              <b>{tier}</b>
              {Object.entries(FIELD_TAXONOMY).filter(([, info]) => info.sensitivity === tier).slice(0, 5).map(([key]) => (
                <code key={key}>{key}</code>
              ))}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function PassphraseVaultCard(props: Pick<PagesProps, 'vaultPassphraseEnabled' | 'vaultLocked' | 'enablePassphraseLock' | 'unlockVault' | 'lockVault' | 'disablePassphraseLock'>) {
  const { vaultPassphraseEnabled, vaultLocked, enablePassphraseLock, unlockVault, lockVault, disablePassphraseLock } = props
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const handleUnlock = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await unlockVault(passphrase)
      setPassphrase('')
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Unable to unlock vault.')
    } finally {
      setBusy(false)
    }
  }

  const handleEnable = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await enablePassphraseLock(passphrase)
      setPassphrase('')
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Unable to protect vault.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="passphrase-card">
      <div className="card-title-row">
        <div>
          <h3>{vaultLocked ? 'Vault Locked (PBKDF2-SHA-256)' : 'Optional Vault Passphrase Lock'}</h3>
          <p>
            {vaultLocked
              ? 'Encrypted in IndexedDB with no stored decryption key. Enter your passphrase to load local fields.'
              : vaultPassphraseEnabled
                ? 'Encrypted with PBKDF2-SHA-256 (210k iterations) held in memory only. The IndexedDB vault key was removed.'
                : 'Default mode uses a non-extractable key in IndexedDB. Set a passphrase (8+ chars) to keep the decryption key out of browser storage.'}
          </p>
        </div>
        <Tag tone={vaultLocked ? 'amber' : vaultPassphraseEnabled ? 'green' : 'cyan'}>
          {vaultLocked ? 'LOCKED' : vaultPassphraseEnabled ? 'PASSPHRASE ON' : 'BROWSER KEY ONLY'}
        </Tag>
      </div>
      {vaultLocked ? (
        <form className="probe-fields" onSubmit={(e) => { void handleUnlock(e) }}>
          <input type="password" aria-label="Vault passphrase" placeholder="Enter passphrase to unlock" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
          <button type="submit" className="button" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock Vault'}</button>
        </form>
      ) : vaultPassphraseEnabled ? (
        <div className="button-row">
          <Button quiet onClick={lockVault}>Lock Vault Now</Button>
          <Button quiet onClick={() => { void disablePassphraseLock().catch((r) => setMessage(r instanceof Error ? r.message : String(r))) }}>Remove Passphrase</Button>
        </div>
      ) : (
        <form className="probe-fields" onSubmit={(e) => { void handleEnable(e) }}>
          <input type="password" aria-label="New vault passphrase" placeholder="Passphrase (min 8 chars)" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
          <button type="submit" className="button" disabled={busy}>{busy ? 'Protecting…' : 'Enable Passphrase Lock'}</button>
        </form>
      )}
      {message && <p role="alert">{message}</p>}
    </Card>
  )
}

function Settings(props: PagesProps) {
  const { profile, online, strictLocalOnly, toggleStrictLocalOnly, localLdpEnabled, toggleLocalLdp, epsilonSpent, coverTrafficEnabled, toggleCoverTraffic, decoysSent, queue, entries, chainOk, refreshDiagnostics, clearProfile, clearQueue, clearAll, exportLedger, apiReady, swActive } = props
  const [confirmWipe, setConfirmWipe] = useState(false)
  const fields = filledFields(profile)

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <h2>Inspect local storage state, manage retention, and review security disclosures.</h2>
          <p>Settings are stored locally; the API receives no financial profile values.</p>
        </div>
        <Button quiet onClick={refreshDiagnostics}>
          <RefreshIcon size={14} /> Refresh Diagnostics
        </Button>
      </div>

      <div className="metric-grid">
        <Metric label="Vault Fields" value={String(fields)} hint="Encrypted IndexedDB" tone="cyan" />
        <Metric label="Audit Entries" value={String(entries.length)} hint={chainOk === true ? 'Chain, HMAC & Merkle valid' : chainOk === false ? 'Integrity check failed' : 'Verification unavailable'} tone={chainOk === true ? 'green' : 'red'} />
        <Metric label="Offline Queue" value={String(queue.length)} hint="Pending operations" tone="amber" />
        <Metric label="Runtime & PWA" value={swActive ? 'SW Active' : 'SW Inactive'} hint={online ? apiReady ? 'Online · API ready' : 'Online · API unavailable' : 'Offline · Local active'} tone="cyan" />
      </div>

      <Card>
        <SectionTitle title="Privacy & Storage Controls" />
        <PassphraseVaultCard
          vaultPassphraseEnabled={props.vaultPassphraseEnabled}
          vaultLocked={props.vaultLocked}
          enablePassphraseLock={props.enablePassphraseLock}
          unlockVault={props.unlockVault}
          lockVault={props.lockVault}
          disablePassphraseLock={props.disablePassphraseLock}
        />
        <Setting
          title="Local Data Retention"
          note="Profile values are encrypted with AES-GCM-256 and persisted only in this browser’s IndexedDB."
          badge="BROWSER LOCAL ONLY"
        />
        <Setting
          title="Strict Local-Only Consent Mode"
          note="Immediately disables all remote operations, including cohort lookups and queued replays."
          action={
            <div className="consent-switch">
              <button
                type="button"
                role="switch"
                aria-label="Strict Local-Only Consent Mode"
                aria-checked={strictLocalOnly}
                className={`switch ${strictLocalOnly ? 'switch-on' : ''}`}
                onClick={toggleStrictLocalOnly}
              >
                <i />
              </button>
              <span>{strictLocalOnly ? 'Enabled (Local Only)' : 'Disabled (Allow Minimized)'}</span>
            </div>
          }
        />
        <Setting
          title="Local ε-LDP Randomized Response"
          note={`Opt in to independent k-ary randomized response on each cohort field (total ε=1 per release, split across five fields; ${epsilonSpent.toFixed(2)} / ${LDP_EPSILON_BUDGET} composed ε used). Individual insights use randomized categories and may be less accurate; server debiasing is only for multi-report marginals. Epsilon is reserved before sending and is not refunded when delivery is uncertain; the local account is stored in this browser and can be reset by clearing browser storage.`}
          action={
            <div className="consent-switch">
              <button
                type="button"
                role="switch"
                aria-label="Local epsilon differential privacy"
                aria-checked={localLdpEnabled}
                className={`switch ${localLdpEnabled ? 'switch-on' : ''}`}
                onClick={toggleLocalLdp}
              >
                <i />
              </button>
              <span>{localLdpEnabled ? 'Enabled (randomize before egress)' : 'Disabled (coarsening only)'}</span>
            </div>
          }
        />
        <Setting
          title="Cover Traffic (decoy queries)"
          note={`After a real cohort query, send 1-2 decoy queries with uniformly random vectors at random delays (0.4-3 s). Decoys are independent of your profile, so they reveal nothing about it and cost no ε or QIF budget. They blur query timing and volume; they do NOT hide your IP address (that needs an OHTTP relay, which is not built). Decoys sent this session: ${decoysSent}.`}
          action={
            <div className="consent-switch">
              <button
                type="button"
                role="switch"
                aria-label="Cover traffic"
                aria-checked={coverTrafficEnabled}
                className={`switch ${coverTrafficEnabled ? 'switch-on' : ''}`}
                onClick={toggleCoverTraffic}
              >
                <i />
              </button>
              <span>{coverTrafficEnabled ? 'Enabled' : 'Disabled'}</span>
            </div>
          }
        />
        <Setting
          title="QIF Emission Accounting"
          note="Truthful cohort vectors are recorded immediately before egress; randomized releases are limited by ε instead. Failed or uncertain requests remain charged to avoid undercounting a request that may have reached the server. This browser-local budget can be reset by clearing browser storage."
        />
        <Setting
          title="Clear Vault Profile Only"
          note="Removes local financial inputs and the encryption key while preserving your audit ledger."
          action={
            <Button quiet onClick={() => { void clearProfile() }}>
              <TrashIcon size={14} /> Clear Profile
            </Button>
          }
        />
        <Setting
          title="Offline Queue & Audit Export"
          note="Download your hash-chained egress ledger or discard queued work."
          action={
            <div className="button-row">
              <Button quiet onClick={exportLedger}>
                <DownloadIcon size={14} /> Export Audit JSON
              </Button>
              <Button quiet onClick={clearQueue}>Clear Queue ({queue.length})</Button>
            </div>
          }
        />
        <Setting
          title="Wipe All Local Data"
          note="Deletes the profile, audit entries, privacy budgets, and all queued operations from this browser."
          action={
            confirmWipe ? (
              <div className="button-row">
                <Button quiet className="danger-button" onClick={() => { clearAll(); setConfirmWipe(false) }}>
                  Confirm Wipe
                </Button>
                <Button quiet onClick={() => setConfirmWipe(false)}>Cancel</Button>
              </div>
            ) : (
              <Button quiet className="danger-button" onClick={() => setConfirmWipe(true)}>
                <TrashIcon size={14} /> Clear All Data
              </Button>
            )
          }
          last
        />
      </Card>

      <Card>
        <SectionTitle title="Active Browser Protections" />
        <div className="grid-two protection-grid">
          <div>
            <b>Egress Gate + Service Worker Firewall</b>
            <p>Only listed routes with the exact five-field schema are allowed; unlisted methods and query strings are refused. Nothing is sent while the page is uncontrolled.</p>
          </div>
          <div>
            <b>Policy Decision Point</b>
            <p>Fail-closed routing, consent checks, and a repeated-query lock for truthful vectors.</p>
          </div>
          <div>
            <b>Encrypted Vault & HMAC Ledger</b>
            <p>WebCrypto AES-GCM-256 profile vault; non-extractable HMAC signatures.</p>
          </div>
          <div>
            <b>External Font Requests</b>
            <p>Disabled; no third-party font CDN requests.</p>
          </div>
        </div>
      </Card>

      <Card className="honesty-card">
        <h3><ShieldCheckIcon size={15} /> What We Claim (and Don’t)</h3>
        <p>✓ Raw sensitive fields are never transmitted by this application. Every outbound request is classified, policy-checked, and recorded. You can inspect the exact payload.</p>
        <p>≠ We do not claim “anonymous data”, “mathematically secure”, or “100% zero-trust”. A compromised browser or extension can still access local data.</p>
      </Card>
    </div>
  )
}

function Setting({ title, note, badge, action, last = false }: { title: string; note: string; badge?: string; action?: ReactNode; last?: boolean }) {
  return (
    <div className={`setting-row ${last ? 'setting-last' : ''}`}>
      <div>
        <b>{title}</b>
        <p>{note}</p>
      </div>
      {badge && <Tag tone="green">{badge}</Tag>}
      {action}
    </div>
  )
}

export function Pages(props: PagesProps) {
  switch (props.screen) {
    case 'home': return <Home />
    case 'dashboard': return <Dashboard profile={props.profile} online={props.online} results={props.results} strictLocalOnly={props.strictLocalOnly} />
    case 'data-vault': return <DataVault profile={props.profile} setProfile={props.setProfile} loadSample={props.loadSample} clearProfile={props.clearProfile} vaultPassphraseEnabled={props.vaultPassphraseEnabled} vaultLocked={props.vaultLocked} enablePassphraseLock={props.enablePassphraseLock} unlockVault={props.unlockVault} lockVault={props.lockVault} disablePassphraseLock={props.disablePassphraseLock} />
    case 'insights': return <Insights {...props} />
    case 'inspector': return <Inspector lastResult={props.lastResult} resetQifBudget={props.resetQifBudget} />
    case 'audit-log': return <AuditLog entries={props.entries} chainOk={props.chainOk} clearLedger={props.clearLedger} exportLedger={props.exportLedger} />
    case 'adversarial-simulator': return <AdversarialSimulator setProbe={props.setProbe} strictLocalOnly={props.strictLocalOnly} />
    case 'settings': return <Settings {...props} />
  }
}

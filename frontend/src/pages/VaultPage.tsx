import { Panel, SectionHead, Button, Tag } from '../components/Primitives'
import { PROFILE_FIELDS, type FinanceProfile } from '../core/model'

export function VaultPage({
  profile,
  onChange,
  onReset,
}: {
  profile: FinanceProfile
  onChange: (profile: FinanceProfile) => void
  onReset: () => void
}) {
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <p className="subtle-copy">A temporary working set for calculations. It lives in React memory only—not in a database, cookie, or request body.</p>
        <Tag tone="mint">MEMORY ONLY</Tag>
      </div>

      <div className="vault-layout">
        <Panel className="vault-editor">
          <SectionHead title="Your working figures" note="Use the made-up profile, or change any field. Nothing is retained after a refresh." />
          <div className="field-grid">
            {PROFILE_FIELDS.map((field) => (
              <label className="finance-field" key={field.key}>
                <span>{field.label}</span>
                <span className="field-control"><i>{field.unit}</i>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    inputMode="decimal"
                    value={profile[field.key]}
                    onChange={(event) => onChange({
                      ...profile,
                      [field.key]: Math.max(0, Number(event.currentTarget.value) || 0),
                    })}
                    aria-label={field.label}
                  />
                </span>
                <small>Kept in this tab · never posted</small>
              </label>
            ))}
          </div>
          <div className="select-row">
            <label className="finance-field">
              <span>Broad area</span>
              <select value={profile.region} onChange={(event) => onChange({ ...profile, region: event.currentTarget.value as FinanceProfile['region'] })}>
                <option value="urban">Urban</option><option value="suburban">Suburban</option><option value="rural">Rural</option>
              </select>
              <small>General preference · optional</small>
            </label>
            <label className="finance-field">
              <span>Current priority</span>
              <select value={profile.goal} onChange={(event) => onChange({ ...profile, goal: event.currentTarget.value as FinanceProfile['goal'] })}>
                <option value="buffer">Build a buffer</option><option value="home">Plan for a home</option><option value="flexibility">Keep options open</option>
              </select>
              <small>Personal context · optional</small>
            </label>
          </div>
          <div className="vault-actions">
            <Button quiet onClick={onReset}>Restore sample figures</Button>
            <span>CHANGES TAKE EFFECT IMMEDIATELY</span>
          </div>
        </Panel>

        <div className="vault-aside">
          <Panel className="retention-panel">
            <div className="panel-overline">RETENTION CONTRACT</div>
            <div className="retention-number">0<span> bytes</span></div>
            <p>of your financial values are stored by this demo. Calculations use current form values in this tab.</p>
            <div className="contract-line"><span>Browser memory</span><b>ACTIVE</b></div>
            <div className="contract-line"><span>Persistent profile</span><b>OFF</b></div>
            <div className="contract-line"><span>Remote profile sync</span><b>NOT BUILT</b></div>
          </Panel>
          <Panel className="vault-caution">
            <span className="caution-mark">!</span>
            <div><strong>Useful boundary to know</strong><p>Browser extensions and a compromised device are outside this prototype’s protection. This is a local demo, not a financial service.</p></div>
          </Panel>
        </div>
      </div>
    </div>
  )
}

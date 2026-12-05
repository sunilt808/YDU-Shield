import { Button, Panel, SectionHead, Tag } from '../components/Primitives'

export function SettingsPage({
  apiReady,
  allowLoopback,
  onToggleLoopback,
  onResetProfile,
  onClearAudit,
}: {
  apiReady: boolean | null
  allowLoopback: boolean
  onToggleLoopback: () => void
  onResetProfile: () => void
  onClearAudit: () => void
}) {
  return (
    <div className="page-stack">
      <div className="page-intro-row"><p className="subtle-copy">Small, explicit controls. This demo does not connect to financial institutions or third-party services.</p><Tag tone="mint">NO EXTERNAL SERVICES</Tag></div>

      <Panel className="settings-panel">
        <SectionHead title="Connection boundary" note="The only optional network feature is a loopback GET for fabricated reference figures." />
        <div className="setting-row">
          <div className="setting-icon">↗</div><div className="setting-description"><strong>Allow local reference requests</strong>
            <p>{apiReady ? 'The development service is responding on this machine.' : 'The service is offline; local calculations remain available.'} No profile values are attached to this request.</p>
            <code>GET /api/market-summary → 127.0.0.1:8000</code></div>
          <button role="switch" aria-checked={allowLoopback} onClick={onToggleLoopback} className={`switch ${allowLoopback ? 'switch-on' : ''}`}><i /></button>
        </div>
        <div className="setting-row">
          <div className="setting-icon">▣</div><div className="setting-description"><strong>Profile retention</strong>
            <p>Form values remain in the current page’s memory. A reload clears them and restores the synthetic sample.</p></div>
          <Tag tone="mint">VOLATILE</Tag>
        </div>
        <div className="setting-row">
          <div className="setting-icon">≡</div><div className="setting-description"><strong>Audit retention</strong>
            <p>Event reasons and field names are stored in browser local storage. No financial values are written there.</p></div>
          <Tag>LOCAL ONLY</Tag>
        </div>
      </Panel>

      <Panel className="settings-actions">
        <SectionHead title="Reset local state" note="These actions affect only this browser." />
        <div className="setting-action-row">
          <div><strong>Restore illustrative figures</strong><p>Replace your current form values with the fabricated sample.</p></div>
          <Button quiet onClick={onResetProfile}>Restore sample</Button>
        </div>
        <div className="setting-action-row">
          <div><strong>Clear the audit trail</strong><p>Delete the locally saved decisions and explanations.</p></div>
          <Button quiet onClick={onClearAudit}>Clear events</Button>
        </div>
      </Panel>

      <Panel className="honesty-panel">
        <div className="honesty-symbol">i</div><div><div className="panel-overline">WHAT THIS PROTOTYPE DOES / DOES NOT PROMISE</div>
          <p><b>It does:</b> calculate sample insights in the browser, show a local policy preview, and make the optional loopback request explicit.</p>
          <p><b>It does not:</b> authenticate, encrypt data, contact a bank, offer financial advice, or claim to protect a compromised device.</p></div>
      </Panel>
    </div>
  )
}

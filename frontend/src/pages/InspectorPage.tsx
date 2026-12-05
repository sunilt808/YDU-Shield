import { Panel, SectionHead, Tag } from '../components/Primitives'
import { makeCoarsePreview } from '../core/finance'
import type { AuditEvent, FinanceProfile } from '../core/model'

export function InspectorPage({
  profile,
  preview,
  event,
}: {
  profile: FinanceProfile
  preview: Record<string, string> | null
  event: AuditEvent | null
}) {
  const projection = preview ?? makeCoarsePreview(profile)

  return (
    <div className="page-stack">
      <div className="inspector-banner"><span className="inspector-emblem">⌕</span>
        <div><strong>Nothing in the vault is attached to a request.</strong>
          <p>These panels explain the local calculation path. Coarse labels below are a visual preview only.</p></div>
        <Tag tone="mint">NO EGRESS</Tag>
      </div>

      <div className="flow-heading"><span>01</span><strong>Where an insight happens</strong><small>INPUT → TRANSFORM → OUTPUT</small></div>
      <div className="inspect-columns">
        <Panel className="inspect-stage stage-private">
          <div className="stage-head"><span className="stage-index">A</span><div><span className="panel-overline">ON THIS DEVICE</span><h3>Private working set</h3></div><Tag tone="amber">VOLATILE</Tag></div>
          <p>Values exist only while this page is open. The audit stream stores field names, never the entered amounts.</p>
          <div className="field-pills">
            {['Monthly take-home', 'Monthly spending', 'Cash savings', 'Debt payments'].map((field) => <span key={field}>{field}<i>LOCAL</i></span>)}
          </div>
        </Panel>
        <span className="connector" aria-hidden="true">→</span>
        <Panel className="inspect-stage stage-transform">
          <div className="stage-head"><span className="stage-index">B</span><div><span className="panel-overline">LOCAL TRANSFORM</span><h3>Broad categories</h3></div><Tag>PREVIEW</Tag></div>
          <p>Ranges are derived in the browser so you can understand how minimization works.</p>
          <div className="projection-list">
            {Object.entries(projection).map(([field, value]) => <div key={field}><span>{field.replace(/_/g, ' ')}</span><b>{value}</b></div>)}
          </div>
          <div className="preview-disclaimer">PREVIEW ONLY · NO REQUEST WAS CREATED</div>
        </Panel>
        <span className="connector" aria-hidden="true">→</span>
        <Panel className="inspect-stage stage-egress">
          <div className="stage-head"><span className="stage-index">C</span><div><span className="panel-overline">OUTBOUND REQUEST</span><h3>Closed by default</h3></div><Tag tone="mint">EMPTY</Tag></div>
          <p>The local reference endpoint accepts no request body and has no profile route.</p>
          <div className="egress-box"><span>PROFILE FIELDS</span><strong>0 sent</strong><small>Only a separate GET can return fabricated public context.</small></div>
        </Panel>
      </div>

      <Panel className="trace-panel">
        <SectionHead title="Latest decision trace" note="Field names and reasons only; personal values are intentionally absent." action={<a className="small-link" href="#audit">Open full trail ↗</a>} />
        {event ? (
          <div className="trace-grid">
            <div><span>OPERATION</span><b>{event.operation}</b></div>
            <div><span>DECISION</span><b><Tag tone={event.decision === 'BLOCKED' ? 'red' : 'mint'}>{event.decision}</Tag></b></div>
            <div><span>RETAINED HERE</span><b>{event.retained.join(', ') || 'None recorded'}</b></div>
            <div><span>MINIMIZED</span><b>{event.minimized.join(', ') || 'None'}</b></div>
            <div><span>REFUSED</span><b>{event.blocked.join(', ') || 'Nothing blocked'}</b></div>
            <div className="trace-rationale"><span>WHY</span><b>{event.rationale}</b></div>
          </div>
        ) : (
          <div className="trace-empty"><span>∅</span><p>No decisions yet. Run an insight or a boundary check to create a trace.</p></div>
        )}
      </Panel>
    </div>
  )
}

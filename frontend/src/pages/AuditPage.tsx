import { Button, EmptyState, Panel, SectionHead, Tag } from '../components/Primitives'
import type { AuditEvent } from '../core/model'

function exportEvents(events: AuditEvent[]) {
  const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'morrow-local-audit.json'
  link.click()
  URL.revokeObjectURL(link.href)
}

export function AuditPage({ events, onClear }: { events: AuditEvent[]; onClear: () => void }) {
  const local = events.filter((event) => event.decision === 'LOCAL').length
  const minimized = events.filter((event) => event.decision === 'MINIMIZED').length
  const blocked = events.filter((event) => event.decision === 'BLOCKED').length
  const references = events.filter((event) => event.decision === 'REFERENCE').length

  return (
    <div className="page-stack">
      <div className="page-intro-row"><p className="subtle-copy">A browser-local activity record. It contains decisions and field names, not values. This is readable history, not a cryptographic proof.</p><Tag tone="amber">NOT SIGNED</Tag></div>

      <div className="audit-stats">
        <div><span>ALL EVENTS</span><strong>{events.length}</strong></div>
        <div><span>ON DEVICE</span><strong className="text-mint">{local}</strong></div>
        <div><span>PREVIEW / MINIMIZED</span><strong>{minimized}</strong></div>
        <div><span>REFUSED</span><strong className="text-coral">{blocked}</strong></div>
        <div><span>PUBLIC CONTEXT</span><strong>{references}</strong></div>
      </div>

      <Panel className="audit-panel">
        <SectionHead
          title="Decision history"
          note={`${events.length} most recent events · stored locally in this browser`}
          action={<div className="audit-actions"><Button quiet onClick={() => exportEvents(events)} disabled={events.length === 0}>Export JSON ↗</Button><Button quiet onClick={onClear} disabled={events.length === 0}>Clear history</Button></div>}
        />
        {events.length === 0 ? <EmptyState title="The trail is empty" note="Run a local calculation, generate a minimization preview, or test a field boundary." /> : (
          <div className="audit-list">
            {events.map((event, index) => (
              <article className="audit-entry" key={event.id}>
                <div className="audit-sequence">{String(events.length - index).padStart(2, '0')}<i /></div>
                <div className="audit-main">
                  <div className="audit-entry-title"><strong>{event.operation}</strong><Tag tone={event.decision === 'BLOCKED' ? 'red' : event.decision === 'REFERENCE' ? 'blue' : event.decision === 'MINIMIZED' ? 'amber' : 'mint'}>{event.decision}</Tag></div>
                  <p>{event.rationale}</p>
                  <div className="audit-facts">
                    <span><b>KEPT</b>{event.retained.join(', ') || '—'}</span>
                    <span><b>COARSENED</b>{event.minimized.join(', ') || '—'}</span>
                    <span><b>REFUSED</b>{event.blocked.join(', ') || '—'}</span>
                  </div>
                  <code>{event.id}</code>
                </div>
                <time dateTime={event.time}>{new Date(event.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>
              </article>
            ))}
          </div>
        )}
      </Panel>
      <div className="dashboard-note"><span>i</span><p>Audit entries do not contain raw figures. Clearing browser site data or this history removes the local record; it is not tamper-proof.</p></div>
    </div>
  )
}

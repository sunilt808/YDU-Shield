import { Panel, SectionHead, Tag } from '../components/Primitives'
import { formatMoney } from '../core/finance'
import type { AuditEvent, FinanceProfile, InsightResult } from '../core/model'

type Props = {
  profile: FinanceProfile
  events: AuditEvent[]
  apiReady: boolean | null
  result: InsightResult | null
  onRun: (key: string) => void
}

export function DashboardPage({ profile, events, apiReady, result, onRun }: Props) {
  const surplus = profile.monthlyIncome - profile.monthlySpending
  const rate = profile.monthlyIncome ? (surplus / profile.monthlyIncome) * 100 : 0
  const buffer = profile.monthlySpending ? profile.liquidSavings / profile.monthlySpending : 0

  return (
    <div className="page-stack">
      <div className="dashboard-top">
        <div>
          <div className="welcome-line">Good to see you. <span>Your figures stay in this tab.</span></div>
          <p className="subtle-copy">A measured overview, based on the illustrative profile in your private vault.</p>
        </div>
        <a className="text-link" href="#vault">Review local inputs <span>↗</span></a>
      </div>

      <div className="metric-ribbon">
        <div className="metric-lead">
          <div className="panel-overline">MONTHLY ROOM TO MOVE <span className="tiny-lock">⌑ LOCAL</span></div>
          <strong>{formatMoney(surplus)}</strong>
          <p>Income less spending · calculated here</p>
          <div className="mini-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
          <span className="bars-label">12-WEEK RHYTHM <b>ILLUSTRATIVE</b></span>
        </div>
        <div className="metric-side">
          <div className="metric-cell">
            <span>AFTER-SPEND RATE</span><strong>{rate.toFixed(1)}<small>%</small></strong>
            <div className="meter"><i style={{ width: `${Math.min(100, Math.max(0, rate))}%` }} /></div>
          </div>
          <div className="metric-cell">
            <span>CASH BUFFER</span><strong>{buffer.toFixed(1)}<small>mo</small></strong>
            <div className="meter meter-teal"><i style={{ width: `${Math.min(100, buffer / 6 * 100)}%` }} /></div>
          </div>
          <div className="metric-cell metric-last">
            <span>REFERENCE SERVICE</span>
            <Tag tone={apiReady ? 'mint' : 'amber'}>{apiReady ? 'LOOPBACK READY' : 'NOT REQUIRED'}</Tag>
            <p>Only returns fixed synthetic figures.</p>
          </div>
        </div>
      </div>

      <div className="dashboard-columns">
        <Panel className="focus-panel">
          <SectionHead title="One useful next step" note="Run a calculation without creating a network request." />
          {result ? (
            <div className="result-feature">
              <span className="result-mark">↳</span>
              <div><span className="panel-overline">{result.title.toUpperCase()}</span>
                <strong>{result.value}</strong><p>{result.caption}</p></div>
              <Tag>ON DEVICE</Tag>
            </div>
          ) : (
            <div className="focus-action">
              <div><span className="focus-number">01</span><strong>Check your monthly breathing room</strong>
                <p>Subtract usual spending from take-home pay. Your exact figures never leave the page.</p>
              </div>
              <button className="round-arrow" onClick={() => onRun('surplus')} aria-label="Calculate monthly breathing room">↗</button>
            </div>
          )}
          <div className="focus-footer"><span>INPUTS USED · INCOME + SPENDING</span><a href="#insights">All calculations ↗</a></div>
        </Panel>

        <Panel className="recent-panel">
          <SectionHead title="Recent decisions" note="A local record with no values attached." action={<a className="small-link" href="#audit">View log ↗</a>} />
          {events.length ? (
            <div className="recent-list">
              {events.slice(0, 3).map((event) => (
                <div className="recent-row" key={event.id}>
                  <span className={`decision-dot decision-${event.decision.toLowerCase()}`} />
                  <div><strong>{event.operation}</strong><small>{new Date(event.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {event.decision}</small></div>
                  <span className="recent-outcome">{event.outcome}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="quiet-empty"><span>⌁</span><strong>No decisions yet</strong><p>Your first calculation will create a short, readable event here.</p></div>
          )}
        </Panel>
      </div>

      <div className="dashboard-note"><span>i</span><p><strong>A note on the sample:</strong> The starting figures are fabricated. If you enter your own numbers, they remain in page memory and are not saved after reload.</p></div>
    </div>
  )
}

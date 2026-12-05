import { Button, Panel, SectionHead, Tag } from '../components/Primitives'
import type { InsightResult } from '../core/model'

const localTools = [
  { key: 'surplus', title: 'Monthly breathing room', hint: 'Income less usual spending', sign: '−' },
  { key: 'savings', title: 'Savings pace', hint: 'Remaining share of income', sign: '%' },
  { key: 'debt', title: 'Debt share', hint: 'Payments against take-home', sign: '÷' },
  { key: 'runway', title: 'Cash runway', hint: 'Savings against monthly spend', sign: '≈' },
]

type Reference = {
  label: string
  profiles: number
  typical_savings_rate: number
  median_cash_buffer_months: number
  categories: Array<{ name: string; share: number }>
  notice: string
}

export function InsightsPage({
  result,
  reference,
  apiReady,
  onRun,
  onPreview,
  onLoadReference,
}: {
  result: InsightResult | null
  reference: Reference | null
  apiReady: boolean | null
  onRun: (key: string) => void
  onPreview: () => void
  onLoadReference: () => void
}) {
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <p className="subtle-copy">The answer is calculated here. A local reference is available as a separate, optional request with no personal inputs.</p>
        <Tag>NO PROFILE REQUESTS</Tag>
      </div>

      <div className="insight-layout">
        <Panel className="insight-menu">
          <SectionHead title="On-device calculations" note="Choose a calculation to run against the current vault." />
          <div className="tool-list">
            {localTools.map((tool, index) => (
              <div className="tool-row" key={tool.key}>
                <span className="tool-index">0{index + 1}</span>
                <div className="tool-symbol">{tool.sign}</div>
                <div className="tool-copy"><strong>{tool.title}</strong><small>{tool.hint}</small></div>
                <button className="tool-run" onClick={() => onRun(tool.key)} aria-label={`Run ${tool.title}`}>Run <span>↗</span></button>
              </div>
            ))}
          </div>
          <div className="insight-footnote"><span>⌑</span> Exact inputs stay in tab memory. Each run adds a value-free entry to the audit trail.</div>
        </Panel>

        <Panel className="result-panel">
          <div className="result-panel-head"><div className="panel-overline">LATEST LOCAL RESULT</div><Tag tone="mint">ON DEVICE</Tag></div>
          {result ? (
            <div className="result-content">
              <span className="result-arc" aria-hidden="true">⌁</span>
              <div className="panel-overline">{result.title.toUpperCase()}</div>
              <strong className="big-result">{result.value}</strong>
              <p>{result.caption}</p>
              <div className="result-fields"><span>INPUTS USED</span>{result.fields.map((field) => <b key={field}>{field}</b>)}</div>
              <div className="result-rationale">{result.rationale}</div>
            </div>
          ) : (
            <div className="quiet-empty result-empty"><span>ƒ(x)</span><strong>No calculation yet</strong><p>Choose an on-device calculation to see the result and its reasoning.</p></div>
          )}
          <a className="text-link" href="#inspector">Open data inspector <span>↗</span></a>
        </Panel>
      </div>

      <div className="insight-lower">
        <Panel className="preview-panel">
          <SectionHead title="Minimization preview" note="See broad labels generated locally. This is a preview, not a transmission." />
          <div className="preview-flow">
            <div><span className="panel-overline">PRIVATE INPUTS</span><b>Exact amounts</b><small>tab memory only</small></div>
            <span className="flow-arrow">⟶</span>
            <div><span className="panel-overline">COARSE LABELS</span><b>Ranges &amp; categories</b><small>previewed on this screen</small></div>
          </div>
          <Button quiet onClick={onPreview}>Generate local preview <span>↗</span></Button>
        </Panel>

        <Panel className="reference-panel">
          <div className="reference-head">
            <div><div className="panel-overline">OPTIONAL / LOOPBACK ONLY</div><h3>Population context</h3></div>
            <span className={`reference-status ${apiReady ? 'is-ready' : ''}`}><i />{apiReady ? 'READY' : 'OFFLINE OK'}</span>
          </div>
          {reference ? (
            <div className="reference-result">
              <div className="reference-stat"><strong>{reference.typical_savings_rate.toFixed(1)}%</strong><span>illustrative savings pace</span></div>
              <div className="reference-stat"><strong>{reference.median_cash_buffer_months.toFixed(1)} mo</strong><span>illustrative cash buffer</span></div>
              <small>{reference.notice}</small>
            </div>
          ) : (
            <p className="reference-copy">A fixed synthetic summary can be fetched from the separate service on <code>127.0.0.1</code>. No profile is attached.</p>
          )}
          <Button onClick={onLoadReference} disabled={!apiReady}>{reference ? 'Refresh synthetic summary' : 'Request synthetic summary'} <span>↗</span></Button>
          {!apiReady && <small className="offline-hint">Start the backend in its own terminal to enable this one local request.</small>}
        </Panel>
      </div>
    </div>
  )
}

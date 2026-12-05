import { Panel, Tag } from '../components/Primitives'

export function HomePage({ apiReady }: { apiReady: boolean | null }) {
  return (
    <div className="home-stack">
      <section className="welcome-band">
        <div className="welcome-copy">
          <div className="hero-kicker"><span className="pulse-dot" /> A DIFFERENT KIND OF MONEY APP</div>
          <h2>Insight should<br /><em>not cost privacy.</em></h2>
          <p>
            Morrow turns a small, temporary set of numbers into a clearer picture.
            Calculations stay in your browser. The service is optional, local, and
            only serves made-up population context.
          </p>
          <a className="button" href="#dashboard">Open your workspace <span aria-hidden="true">↗</span></a>
          <div className="hero-proof"><span>01</span> Sample data is synthetic <i /> <span>02</span> No account required</div>
        </div>
        <div className="orbit-visual" aria-label="Illustration of private calculations staying on this device">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="orbit-core"><span>LOCAL</span><strong>ƒ(x)</strong><small>YOUR DEVICE</small></div>
          <div className="orbit-node node-a"><span>01</span><b>numbers</b></div>
          <div className="orbit-node node-b"><span>02</span><b>insight</b></div>
          <div className="orbit-route"><i /><i /><i /></div>
          <span className="orbit-caption">NO RAW DATA IN TRANSIT</span>
        </div>
        <div className="welcome-index">M / 001</div>
      </section>

      <div className="home-lower">
        <Panel className="principle-panel">
          <div className="panel-overline">THE OPERATING PRINCIPLE</div>
          <blockquote>“Keep the useful answer.<br /><span>Leave the private inputs behind.</span>”</blockquote>
          <p>Every action gets an explanation: what stayed, what was simplified, and what was denied.</p>
        </Panel>
        <Panel className="service-panel">
          <div className="panel-overline">OPTIONAL LOCAL REFERENCE</div>
          <div className="service-line">
            <span className={`service-icon ${apiReady ? 'service-icon-ready' : ''}`}>↗</span>
            <div><strong>{apiReady ? 'Loopback service is ready' : apiReady === null ? 'Checking service' : 'Service not running'}</strong>
              <p>{apiReady ? 'Only fixed, synthetic context is available.' : 'The local-only insights still work without it.'}</p>
            </div>
          </div>
          <Tag tone={apiReady ? 'mint' : 'amber'}>{apiReady ? '127.0.0.1 · READY' : 'OPTIONAL · OFFLINE OK'}</Tag>
        </Panel>
      </div>
    </div>
  )
}

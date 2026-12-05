import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Screen } from '../core/model'

const navigation: Array<{ id: Screen; label: string; mark: string }> = [
  { id: 'home', label: 'Start here', mark: '↗' },
  { id: 'dashboard', label: 'Overview', mark: '◫' },
  { id: 'vault', label: 'Private vault', mark: '▣' },
  { id: 'insights', label: 'Insights', mark: '⌁' },
  { id: 'inspector', label: 'Data inspector', mark: '⊙' },
  { id: 'audit', label: 'Audit trail', mark: '≡' },
  { id: 'simulator', label: 'Boundary lab', mark: '⌖' },
  { id: 'settings', label: 'Controls', mark: '⚙' },
]

type FrameProps = {
  screen: Screen
  title: string
  eyebrow: string
  apiReady: boolean | null
  children: ReactNode
}

export function Frame({ screen, title, eyebrow, apiReady, children }: FrameProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="app-shell">
      {menuOpen && <button className="mobile-scrim" onClick={() => setMenuOpen(false)} aria-label="Close menu" />}
      <aside className={`side-rail ${menuOpen ? 'side-rail-open' : ''}`}>
        <a className="brand-lockup" href="#home" onClick={() => setMenuOpen(false)}>
          <span className="brand-glyph" aria-hidden="true"><i /><i /><i /></span>
          <span>
            <strong>morrow</strong>
            <small>PRIVATE FINANCE</small>
          </span>
        </a>

        <div className="rail-caption">YOUR WORKSPACE</div>
        <nav className="rail-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={() => setMenuOpen(false)}
              className={`rail-link ${screen === item.id ? 'rail-link-active' : ''}`}
              aria-current={screen === item.id ? 'page' : undefined}
            >
              <span className="rail-mark" aria-hidden="true">{item.mark}</span>
              <span>{item.label}</span>
              {screen === item.id && <span className="rail-current" aria-hidden="true" />}
            </a>
          ))}
        </nav>

        <div className="rail-bottom">
          <div className="rail-safety">
            <span className="safety-orbit"><span /></span>
            <div>
              <strong>Local by default</strong>
              <small>Nothing leaves this device</small>
            </div>
          </div>
          <div className="rail-footnote">MORROW / DEMO BUILD 01</div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Open menu">☰</button>
          <div className="crumb"><span>WORKSPACE</span><b>/</b><strong>{title}</strong></div>
          <div className="topbar-right">
            <span className={`service-state ${apiReady === false ? 'service-muted' : ''}`}>
              <i />{apiReady === null ? 'CHECKING LOCAL SERVICE' : apiReady ? 'LOOPBACK SERVICE READY' : 'LOCAL SERVICE OFFLINE'}
            </span>
            <span className="session-tag">SESSION ONLY</span>
          </div>
        </header>

        <main className="page-canvas">
          <div className="page-heading">
            <div className="eyebrow">{eyebrow}</div>
            <h1>{title}</h1>
          </div>
          {children}
          <footer className="page-foot">
            <span>MORROW · PRIVATE FINANCE CONSOLE</span>
            <span>LOCAL SAMPLE DATA · NO THIRD-PARTY CONNECTIONS</span>
          </footer>
        </main>
      </div>
    </div>
  )
}

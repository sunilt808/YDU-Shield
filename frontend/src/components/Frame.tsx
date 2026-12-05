import { useEffect, useState, type ReactNode } from 'react'
import type { FinanceProfile, Screen } from '../core/model'
import { PROFILE_FIELDS, SCREEN_META } from '../core/model'

const navigation: Array<{ id: Screen; mark: string; group: 'workspace' | 'security' }> = [
  { id: 'home', mark: '⌂', group: 'workspace' },
  { id: 'dashboard', mark: '⬡', group: 'workspace' },
  { id: 'data-vault', mark: '▤', group: 'workspace' },
  { id: 'insights', mark: 'ϟ', group: 'workspace' },
  { id: 'inspector', mark: '⌕', group: 'security' },
  { id: 'audit-log', mark: '≡', group: 'security' },
  { id: 'adversarial-simulator', mark: '⚔', group: 'security' },
  { id: 'settings', mark: '⚙', group: 'security' },
]

type Props = {
  screen: Screen
  profile: FinanceProfile
  online: boolean
  eventCount: number
  children: ReactNode
}

export function Frame({ screen, profile, online, eventCount, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const title = SCREEN_META[screen].title
  const fields = PROFILE_FIELDS.filter(({ key }) => {
    const value = profile[key]
    return value !== undefined && value !== ''
  }).length

  useEffect(() => setMenuOpen(false), [screen])

  return (
    <div className="app-shell">
      {menuOpen && <button className="mobile-scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}
      <aside className={`side-rail ${menuOpen ? 'side-rail-open' : ''}`}>
        <div className="brand-header">
          <a className="brand-lockup" href="#home" aria-label="YDU-Shield Home">
            <span className="brand-emblem"><img src="/shield-logo.svg" alt="" /></span>
            <span><strong>YDU-<em>Shield</em></strong><small>Your Data yours — with our Shield</small></span>
          </a>
          {menuOpen && <button className="mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close navigation">×</button>}
        </div>
        <nav className="rail-nav" aria-label="Primary Navigation">
          {(['workspace', 'security'] as const).map((group) => (
            <div className="nav-group" key={group}>
              <div className="rail-caption">{group === 'workspace' ? 'Workspace' : 'Trust & Verification'}</div>
              {navigation.filter((item) => item.group === group).map(({ id, mark }) => (
                <a key={id} href={`#${id}`} className={`rail-link ${screen === id ? 'rail-link-active' : ''}`} aria-current={screen === id ? 'page' : undefined}>
                  <span className="rail-mark" aria-hidden="true">{mark}</span>
                  <span>{SCREEN_META[id].title}</span>
                  {id === 'data-vault' && <small className="nav-count">{fields}</small>}
                  {id === 'audit-log' && eventCount > 0 && <small className="nav-count">{eventCount}</small>}
                  {screen === id && <span className="rail-current" />}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="rail-bottom">
          <a className="gate-link" href="#adversarial-simulator"><span>◈ &nbsp; Egress Gate</span><b>ARMED</b></a>
          <div className={`network-link ${online ? 'is-online' : 'is-offline'}`}>
            <i />{online ? 'Online — Cohort API active' : 'Offline — Local & Queue'}
          </div>
          <div className="rail-footnote">YDU-SHIELD · RELEASE 1.0.0</div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Open navigation">☰</button>
          <div className="crumb">
            <strong>{title}</strong>
            <span className="crumb-separator" aria-hidden="true">·</span>
            <small>{SCREEN_META[screen].subtitle}</small>
          </div>
          <div className="topbar-right">
            <a className="field-count" href="#data-vault">▣ &nbsp;{fields} local fields</a>
            <span className={`service-state ${online ? '' : 'service-muted'}`}><i />{online ? 'Protected' : 'Offline'}</span>
          </div>
        </header>
        <main className="main-scroll">
          <div className={`page-canvas page-canvas-${screen}`}>{children}</div>
        </main>
      </div>
    </div>
  )
}

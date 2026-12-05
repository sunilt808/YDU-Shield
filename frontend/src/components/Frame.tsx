import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { FinanceProfile, Screen } from '../core/model'
import { PROFILE_FIELDS, SCREEN_META } from '../core/model'
import {
  DashboardIcon,
  HomeIcon,
  InsightsIcon,
  InspectorIcon,
  LedgerIcon,
  LockIcon,
  MenuIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SimulatorIcon,
  VaultIcon,
} from './Icons'

type NavItem = {
  id: Screen
  Icon: ComponentType<{ size?: number }>
  group: 'workspace' | 'security'
}

const navigation: NavItem[] = [
  { id: 'home', Icon: HomeIcon, group: 'workspace' },
  { id: 'dashboard', Icon: DashboardIcon, group: 'workspace' },
  { id: 'data-vault', Icon: VaultIcon, group: 'workspace' },
  { id: 'insights', Icon: InsightsIcon, group: 'workspace' },
  { id: 'inspector', Icon: InspectorIcon, group: 'security' },
  { id: 'audit-log', Icon: LedgerIcon, group: 'security' },
  { id: 'adversarial-simulator', Icon: SimulatorIcon, group: 'security' },
  { id: 'settings', Icon: SettingsIcon, group: 'security' },
]

type Props = {
  screen: Screen
  profile: FinanceProfile
  online: boolean
  eventCount: number
  queueCount?: number
  strictLocalOnly?: boolean
  apiReady?: boolean | null
  children: ReactNode
}

export function Frame({
  screen,
  profile,
  online,
  eventCount,
  queueCount = 0,
  strictLocalOnly = false,
  apiReady = null,
  children,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const title = SCREEN_META[screen].title
  const fields = PROFILE_FIELDS.filter(({ key }) => {
    const value = profile[key]
    return value !== undefined && value !== ''
  }).length

  useEffect(() => setMenuOpen(false), [screen])

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  const networkText = !online
    ? 'Offline — Local & Queue'
    : apiReady === false
      ? 'Online — API Offline'
      : 'Online — Cohort API active'

  const postureLabel = strictLocalOnly
    ? 'Local-Only'
    : online
      ? 'Protected'
      : 'Offline'

  return (
    <div className="app-shell">
      {menuOpen && <button type="button" className="mobile-scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}
      <aside className={`side-rail ${menuOpen ? 'side-rail-open' : ''}`} aria-label="Sidebar">
        <div className="brand-header">
          <a className="brand-lockup" href="#home" aria-label="YDU-Shield Home">
            <span className="brand-emblem"><img src="/shield-logo.svg" alt="" /></span>
            <span><strong>YDU-<em>Shield</em></strong><small>Your Data yours — with our Shield</small></span>
          </a>
          {menuOpen && <button type="button" className="mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close navigation">×</button>}
        </div>
        <nav className="rail-nav" aria-label="Primary Navigation">
          {(['workspace', 'security'] as const).map((group) => (
            <div className="nav-group" key={group}>
              <div className="rail-caption">{group === 'workspace' ? 'Workspace' : 'Trust & Verification'}</div>
              {navigation.filter((item) => item.group === group).map(({ id, Icon }) => (
                <a key={id} href={`#${id}`} className={`rail-link ${screen === id ? 'rail-link-active' : ''}`} aria-current={screen === id ? 'page' : undefined}>
                  <span className="rail-mark" aria-hidden="true"><Icon size={16} /></span>
                  <span>{SCREEN_META[id].title}</span>
                  {id === 'data-vault' && <small className="nav-count">{fields}/{PROFILE_FIELDS.length}</small>}
                  {id === 'audit-log' && eventCount > 0 && <small className="nav-count">{eventCount}</small>}
                  {screen === id && <span className="rail-current" />}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="rail-bottom">
          <a className="gate-link" href="#adversarial-simulator">
            <span className="gate-label"><ShieldCheckIcon size={14} /> Egress Gate</span>
            <b>ARMED</b>
          </a>
          <div className={`network-link ${online ? 'is-online' : 'is-offline'}`}>
            <i /><span>{networkText}</span>
          </div>
          {queueCount > 0 && (
            <a className="queue-pill" href="#insights">
              <span>Pending Queue</span>
              <b>{queueCount}</b>
            </a>
          )}
          <div className="rail-footnote">YDU-SHIELD · RELEASE 2.0.0</div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="menu-toggle"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
            aria-expanded={menuOpen}
          >
            <MenuIcon size={18} />
          </button>
          <div className="crumb">
            <strong>{title}</strong>
            <span className="crumb-separator" aria-hidden="true">/</span>
            <small>{SCREEN_META[screen].subtitle}</small>
          </div>
          <div className="topbar-right">
            <a className="field-count" href="#data-vault">
              <LockIcon size={12} /> {fields}/{PROFILE_FIELDS.length} vault fields
            </a>
            <span className={`service-state ${strictLocalOnly ? 'service-strict' : online ? '' : 'service-muted'}`}>
              <i />{postureLabel}
            </span>
          </div>
        </header>
        <main className="main-scroll">
          <div className={`page-canvas page-canvas-${screen}`}>{children}</div>
        </main>
      </div>
    </div>
  )
}

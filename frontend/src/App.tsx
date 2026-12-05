import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Frame } from './components/Frame'
import { AuditPage } from './pages/AuditPage'
import { DashboardPage } from './pages/DashboardPage'
import { HomePage } from './pages/HomePage'
import { InsightsPage } from './pages/InsightsPage'
import { InspectorPage } from './pages/InspectorPage'
import { SettingsPage } from './pages/SettingsPage'
import { SimulatorPage } from './pages/SimulatorPage'
import { VaultPage } from './pages/VaultPage'
import { calculateInsight, makeCoarsePreview } from './core/finance'
import { loadAudit, newAuditEvent, saveAudit } from './core/ledger'
import type { AuditEvent, FinanceProfile, InsightResult, Screen } from './core/model'
import { SAMPLE_PROFILE, SCREEN_META } from './core/model'

function readScreen(): Screen {
  const value = window.location.hash.replace(/^#\/?/, '')
  return (['home', 'dashboard', 'vault', 'insights', 'inspector', 'audit', 'simulator', 'settings'] as string[]).includes(value)
    ? (value as Screen)
    : 'dashboard'
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(readScreen)
  const [profile, setProfile] = useState<FinanceProfile>(SAMPLE_PROFILE)
  const [events, setEvents] = useState<AuditEvent[]>(loadAudit)
  const [result, setResult] = useState<InsightResult | null>(null)
  const [preview, setPreview] = useState<Record<string, string> | null>(null)
  const [reference, setReference] = useState<{
    label: string
    profiles: number
    typical_savings_rate: number
    median_cash_buffer_months: number
    categories: Array<{ name: string; share: number }>
    notice: string
  } | null>(null)
  const [apiReady, setApiReady] = useState<boolean | null>(null)
  const [allowLoopback, setAllowLoopback] = useState(true)

  useEffect(() => {
    const update = () => setScreen(readScreen())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  useEffect(() => {
    saveAudit(events)
  }, [events])

  useEffect(() => {
    let active = true
    fetch('/api/health')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Local service unavailable')))
      .then((payload: { scope?: string }) => {
        if (active) setApiReady(payload.scope === 'loopback')
      })
      .catch(() => {
        if (active) setApiReady(false)
      })
    return () => { active = false }
  }, [])

  const record = useCallback((event: Omit<AuditEvent, 'id' | 'time'>) => {
    setEvents((current) => [newAuditEvent(event), ...current].slice(0, 100))
  }, [])

  const runLocalInsight = useCallback((key: string) => {
    const next = calculateInsight(key, profile)
    setResult(next)
    record({
      operation: next.title,
      decision: 'LOCAL',
      retained: next.fields,
      minimized: [],
      blocked: [],
      rationale: next.rationale,
      outcome: next.value,
    })
  }, [profile, record])

  const createPreview = useCallback(() => {
    const next = makeCoarsePreview(profile)
    setPreview(next)
    record({
      operation: 'Coarse-field preview',
      decision: 'MINIMIZED',
      retained: ['Exact values remain in volatile page memory'],
      minimized: Object.keys(next),
      blocked: [],
      rationale: 'Coarsened categories were calculated locally for inspection only; no request was created.',
      outcome: 'Preview only · zero outbound fields',
    })
  }, [profile, record])

  const loadReference = useCallback(async () => {
    if (!allowLoopback) {
      record({
        operation: 'Public reference request',
        decision: 'BLOCKED',
        retained: [],
        minimized: [],
        blocked: ['Loopback request disabled in Controls'],
        rationale: 'Your setting prevented the request before any network call.',
        outcome: 'Not requested',
      })
      return
    }

    try {
      const response = await fetch('/api/market-summary')
      if (!response.ok) throw new Error(`Local service replied ${response.status}`)
      const data = await response.json() as {
        label: string
        profiles: number
        typical_savings_rate: number
        median_cash_buffer_months: number
        categories: Array<{ name: string; share: number }>
        notice: string
      }
      setReference(data)
      record({
        operation: 'Synthetic market reference',
        decision: 'REFERENCE',
        retained: [],
        minimized: [],
        blocked: [],
        rationale: 'A loopback GET requested a fixed synthetic aggregate. No profile, identifiers, or request body were included.',
        outcome: `Aggregate only · ${data.profiles.toLocaleString()} fabricated records`,
      })
    } catch {
      record({
        operation: 'Synthetic market reference',
        decision: 'BLOCKED',
        retained: [],
        minimized: [],
        blocked: ['Local reference service unavailable'],
        rationale: 'The request failed closed. No financial inputs were attached to the request.',
        outcome: 'No reference loaded',
      })
    }
  }, [allowLoopback, record])

  const addProbe = useCallback((field: string, allowed: boolean, reason: string) => {
    record({
      operation: `Boundary check · ${field || 'unnamed field'}`,
      decision: allowed ? 'MINIMIZED' : 'BLOCKED',
      retained: [],
      minimized: allowed ? [field] : [],
      blocked: allowed ? [] : [field || 'unnamed field'],
      rationale: `${reason} This was a dry run; no payload was sent.`,
      outcome: allowed ? 'Would remain a broad category' : 'Refused before any request',
    })
  }, [record])

  const clearAudit = useCallback(() => setEvents([]), [])

  const recentEvents = useMemo(() => events.slice(0, 4), [events])
  const meta = SCREEN_META[screen]

  let page: ReactNode
  switch (screen) {
    case 'home':
      page = <HomePage apiReady={apiReady} />
      break
    case 'vault':
      page = <VaultPage profile={profile} onChange={setProfile} onReset={() => setProfile(SAMPLE_PROFILE)} />
      break
    case 'insights':
      page = <InsightsPage
        result={result}
        reference={reference}
        apiReady={apiReady}
        onRun={runLocalInsight}
        onPreview={createPreview}
        onLoadReference={loadReference}
      />
      break
    case 'inspector':
      page = <InspectorPage profile={profile} preview={preview} event={events[0] ?? null} />
      break
    case 'audit':
      page = <AuditPage events={events} onClear={clearAudit} />
      break
    case 'simulator':
      page = <SimulatorPage onProbe={addProbe} />
      break
    case 'settings':
      page = <SettingsPage
        apiReady={apiReady}
        allowLoopback={allowLoopback}
        onToggleLoopback={() => setAllowLoopback((value) => !value)}
        onResetProfile={() => setProfile(SAMPLE_PROFILE)}
        onClearAudit={clearAudit}
      />
      break
    default:
      page = <DashboardPage
        profile={profile}
        events={recentEvents}
        apiReady={apiReady}
        result={result}
        onRun={runLocalInsight}
      />
  }

  return (
    <Frame screen={screen} title={meta.title} eyebrow={meta.eyebrow} apiReady={apiReady}>
      {page}
    </Frame>
  )
}

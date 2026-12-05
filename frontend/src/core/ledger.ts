import type { AuditEvent } from './model'

const STORAGE_KEY = 'morrow.audit.v1'

export function loadAudit(): AuditEvent[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as AuditEvent[]) : []
  } catch {
    return []
  }
}

export function saveAudit(events: AuditEvent[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, 100)))
  } catch {
    // The app remains usable when browser storage is unavailable.
  }
}

export function newAuditEvent(
  event: Omit<AuditEvent, 'id' | 'time'>,
): AuditEvent {
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase()
  return {
    ...event,
    id: `MRW-${Date.now().toString(36).toUpperCase()}-${randomPart}`,
    time: new Date().toISOString(),
  }
}

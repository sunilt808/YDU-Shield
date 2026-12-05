import type { ReactNode } from 'react'

export function SectionHead({
  title,
  note,
  action,
}: {
  title: string
  note?: string
  action?: ReactNode
}) {
  return (
    <div className="section-head">
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {action}
    </div>
  )
}

export function Panel({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`panel ${className}`}>{children}</section>
}

export function Button({
  children,
  onClick,
  quiet = false,
  disabled = false,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  quiet?: boolean
  disabled?: boolean
  type?: 'button' | 'submit'
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`button ${quiet ? 'button-quiet' : ''}`}
    >
      {children}
    </button>
  )
}

export function Tag({ children, tone = 'mint' }: { children: ReactNode; tone?: 'mint' | 'amber' | 'red' | 'blue' }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}

export function EmptyState({ title, note }: { title: string; note: string }) {
  return (
    <div className="empty-state">
      <span className="empty-mark">∅</span>
      <strong>{title}</strong>
      <p>{note}</p>
    </div>
  )
}

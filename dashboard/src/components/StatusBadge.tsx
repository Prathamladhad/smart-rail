// Status is ALWAYS shown as icon + text label + colour (never colour alone).
import { STATUS } from '../config'
import type { Status } from '../types'
import { Icon, type IconName } from './icons'

export const STATUS_ICON: Record<Status, IconName> = { normal: 'ok', suspicious: 'warn', threat: 'crit', sensor_error: 'plug' }

export function StatusBadge({ status, size = 'md', extra }: { status: Status | null | undefined; size?: 'sm' | 'md' | 'lg'; extra?: string }) {
  const s = status ?? 'normal'
  const m = STATUS[s]
  const cls = size === 'sm' ? 'text-[11px] px-1.5 py-0.5 gap-1' : size === 'lg' ? 'text-sm px-3 py-1 gap-2' : 'text-xs px-2 py-0.5 gap-1.5'
  // coloured icon + neutral label on a faint tint: readable, calm, never colour alone
  return (
    <span className={`inline-flex items-center rounded font-medium text-slate-100 ${cls}`}
      style={{ background: `${m.color}1f`, boxShadow: `inset 0 0 0 1px ${m.color}59` }}
      role="status" aria-label={`Status: ${m.label}${extra ? ' ' + extra : ''}`}>
      <Icon name={STATUS_ICON[s]} size={size === 'lg' ? 15 : 12} style={{ color: m.color }} />
      {m.label}{extra ? <span className="font-normal text-slate-300">· {extra}</span> : null}
    </span>
  )
}

export function WatchBadge({ confirmed, status }: { confirmed: boolean; status: Status | null | undefined }) {
  if (status !== 'suspicious' && status !== 'threat') return null
  return confirmed ? (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-slate-800 text-slate-200 ring-1 ring-slate-600">
      <Icon name="check" size={11} /> confirmed
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 border border-dashed border-slate-600">
      <Icon name="eye" size={11} /> watch
    </span>
  )
}

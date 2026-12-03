import { STATUS } from '../config'
import type { Status } from '../types'
import { STATUS_ICON } from './StatusBadge'
import { Icon } from './icons'

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  const [x0, y0] = p(a0), [x1, y1] = p(a1)
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`
}

/** Radial health gauge 0..100. */
export function HealthGauge({ value, status, size = 84 }: { value: number | null; status: Status; size?: number }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value))
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25
  const c = size / 2, r = size / 2 - 7
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Health ${value ?? 'unknown'} of 100`}>
      <path d={arc(c, c, r, a0, a1)} stroke="#e2e8f0" strokeWidth={6} fill="none" strokeLinecap="round" />
      {v > 0 && <path d={arc(c, c, r, a0, a0 + ((a1 - a0) * v) / 100)} stroke={STATUS[status].color} strokeWidth={6} fill="none" strokeLinecap="round" />}
      <text x={c} y={c + 2} textAnchor="middle" className="fill-slate-100" fontSize={size * 0.26} fontWeight={600}>{value ?? '–'}</text>
      {size >= 64 && <text x={c} y={c + size * 0.2} textAnchor="middle" className="fill-slate-400" fontSize={size * 0.11}>health</text>}
    </svg>
  )
}

/** Small half-ring gauge with its own status chip (icon + label). */
export function MiniGauge({ label, value, unit, max, status, digits = 1 }:
  { label: string; value: number | null | undefined; unit: string; max: number; status: Status; digits?: number }) {
  const v = value ?? 0
  const f = Math.max(0, Math.min(1, v / max))
  const w = 64, c = w / 2, r = 26
  const m = STATUS[status]
  return (
    <div className="flex flex-col items-center min-w-0">
      <svg width={w} height={38} viewBox={`0 0 ${w} 38`} role="img" aria-label={`${label} ${value ?? '-'} ${unit}, ${m.label}`}>
        <path d={arc(c, 34, r, Math.PI, Math.PI * 2)} stroke="#e2e8f0" strokeWidth={6} fill="none" strokeLinecap="round" />
        {f > 0 && <path d={arc(c, 34, r, Math.PI, Math.PI + Math.PI * Math.max(f, 0.01))} stroke={m.color} strokeWidth={6} fill="none" strokeLinecap="round" />}
        <text x={c} y={33} textAnchor="middle" className="fill-slate-100" fontSize={11} fontWeight={600}>
          {value == null ? '–' : v.toFixed(digits)}
        </text>
      </svg>
      <div className="text-[10px] text-slate-400 leading-none mt-0.5">{label} <span className="text-slate-500">{unit}</span></div>
      <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-400">
        <Icon name={STATUS_ICON[status]} size={10} style={{ color: m.color }} />{m.label}
      </span>
    </div>
  )
}

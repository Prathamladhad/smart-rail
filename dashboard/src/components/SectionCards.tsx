import { motion, useReducedMotion } from 'framer-motion'
import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts'
import { STATUS } from '../config'
import type { Status } from '../types'
import { byRisk, sectionRows, type SectionRow } from '../data/selectors'
import { setState, useStore } from '../data/store'
import { HealthGauge } from './Gauges'
import { STATUS_ICON, StatusBadge, WatchBadge } from './StatusBadge'
import { Icon } from './icons'

export function SectionCards() {
  const rows = byRisk(useStore(sectionRows))
  return (
    <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4" role="list" aria-label="Sections sorted by risk">
      {rows.map((r) => <SectionCard key={r.id} row={r} />)}
    </div>
  )
}

function SectionCard({ row }: { row: SectionRow }) {
  const reduce = useReducedMotion()
  const p = row.rec?.parameters
  const status = row.status ?? 'normal'
  const critical = status === 'threat'
  return (
    <motion.button layout={!reduce} role="listitem" onClick={() => setState({ selected: row.id })}
      aria-label={`${row.id} ${row.landmark}: ${STATUS[status].label}, health ${row.health ?? 'unknown'}`}
      className={`relative overflow-hidden text-left rounded-lg border bg-slate-900 p-3 pl-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-slate-600 ${critical ? 'border-red-500/50' : status === 'suspicious' ? 'border-amber-500/50' : 'border-slate-700'}`}
      transition={{ layout: { duration: 0.35 } }}>
      {/* status accent bar instead of a glow */}
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: row.status ? STATUS[status].color : 'transparent' }} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-slate-100">{row.id}</span>
            <StatusBadge status={row.rec || row.status ? status : null} size="sm" />
            <WatchBadge confirmed={row.confirmed} status={status} />
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-400">{row.landmark}</div>
        </div>
        <HealthGauge value={row.health} status={status} size={56} />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-800 pt-2 text-xs">
        <Metric label="Temp" value={p ? `${p.temperature.value_c.toFixed(1)} °C` : '–'} status={p?.temperature.status} />
        <Metric label="Vibration z" value={p ? p.vibration.z_score.toFixed(2) : '–'} status={p?.vibration.status} />
        <Metric label="Stress" value={p ? `${p.stress.total_mpa.toFixed(1)} MPa` : '–'} status={p?.stress.status} />
      </dl>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
        <span className="inline-flex shrink-0 items-center gap-1"><Icon name="clock" size={11} /><span className="sr-only">Time to Critical:</span>
          <span className={row.etaS ? 'font-semibold text-amber-300' : ''}>{row.etaText}</span></span>
        <div className="h-5 min-w-0 flex-1" aria-hidden="true">
          {row.spark.length > 1 && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={row.spark}>
                <YAxis domain={[0, 100]} hide />
                <Line type="monotone" dataKey="h" stroke="#94a3b8" strokeWidth={1.25} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </motion.button>
  )
}

/** One reading: label, value, and a small status icon (icon + label text in the aria-label, never colour alone). */
function Metric({ label, value, status }: { label: string; value: string; status: Status | undefined }) {
  const st = status ?? 'normal'
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="flex items-center gap-1 font-medium text-slate-200" aria-label={`${label} ${value}, ${STATUS[st].label}`}>
        <Icon name={STATUS_ICON[st]} size={11} style={{ color: STATUS[st].color }} />{value}
      </dd>
    </div>
  )
}

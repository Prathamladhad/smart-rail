import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ExportButtons } from '../components/ExportButtons'
import { STATUS_ICON } from '../components/StatusBadge'
import { Icon } from '../components/icons'
import { SECTION_IDS, STATUS } from '../config'
import { getJSON } from '../data/api'
import { noveltyFromHistory } from '../data/selectors'
import { allRecords, useStore } from '../data/store'
import { CFG, stressStatus, tempStatus, vibStatus } from '../rules'
import type { Status, StatusRecord } from '../types'

const METRICS = {
  temperature: { label: 'Temperature °C', get: (r: StatusRecord) => r.parameters?.temperature.value_c, status: tempStatus, t: CFG.TEMP_THREAT_C, digits: 1 },
  z: { label: 'Vibration z-score', get: (r: StatusRecord) => r.parameters?.vibration.z_score, status: vibStatus, t: CFG.Z_THREAT, digits: 2 },
  stress: { label: 'Total stress MPa', get: (r: StatusRecord) => r.parameters?.stress.total_mpa, status: stressStatus, t: CFG.STRESS_THREAT_MPA, digits: 1 },
} as const
type Metric = keyof typeof METRICS
const BUCKETS = 40
const TT = { contentStyle: { background: '#ffffff', border: '1px solid #cbd5e1', fontSize: 12 } }

interface SimNovelty {
  fa_no_rule: number; fa_rule: number; fa_rule_threat?: number; plain_fa: number; speed_fa: number; n_healthy?: number
  predicted: { made_at_pass: number; pass: number; text: string } | null; actual_threat_pass: number | null; seed?: number
}

export default function Analytics() {
  const version = useStore((s) => s.version)
  const alerts = useStore((s) => s.alerts)
  const mode = useStore((s) => s.mode)
  const [metric, setMetric] = useState<Metric>('temperature')
  const recs = useMemo(() => allRecords(), [version])  // eslint-disable-line react-hooks/exhaustive-deps
  const [sim, setSim] = useState<SimNovelty | null>(null)
  useEffect(() => {
    if (mode !== 'live') { setSim(null); return }
    getJSON<SimNovelty>('/novelty').then(setSim).catch(() => setSim(null))
  }, [mode])

  const heat = useMemo(() => {
    const good = recs.filter((r) => r.parameters)
    if (!good.length) return null
    const t0 = good[0].timestamp, t1 = good[good.length - 1].timestamp
    const w = Math.max(1, (t1 - t0) / BUCKETS)
    const m = METRICS[metric]
    const grid: Record<string, (number | null)[]> = {}
    for (const id of SECTION_IDS) {
      const sums = Array(BUCKETS).fill(0), ns = Array(BUCKETS).fill(0)
      for (const r of good) {
        if (r.location.track_section !== id) continue
        const v = m.get(r)
        if (v == null) continue
        const b = Math.min(BUCKETS - 1, Math.floor((r.timestamp - t0) / w))
        // keep the worst value in the bucket so short spikes stay visible
        sums[b] = ns[b] ? Math.max(sums[b], v) : v
        ns[b] = 1
      }
      grid[id] = sums.map((s, i) => (ns[i] ? s : null))
    }
    return { grid, t0, w }
  }, [recs, metric])

  const dist = useMemo(() => {
    const c: Record<Status, number> = { normal: 0, suspicious: 0, threat: 0, sensor_error: 0 }
    recs.forEach((r) => { c[r.status] += 1 })
    return (Object.keys(c) as Status[]).map((k) => ({ name: STATUS[k].label, key: k, value: c[k] }))
  }, [recs])

  const perHour = useMemo(() => {
    if (!alerts.length) return { rows: [], unit: 'hour' }
    const ts = alerts.map((a) => a.ts)
    const span = Math.max(...ts) - Math.min(...ts)
    const size = span > 3 * 3600 ? 3600 : 300
    const m = new Map<number, { t: number; critical: number; suspicious: number }>()
    for (const a of alerts) {
      const k = Math.floor(a.ts / size) * size
      const row = m.get(k) ?? { t: k, critical: 0, suspicious: 0 }
      if (a.status === 'threat') row.critical += 1
      else row.suspicious += 1
      m.set(k, row)
    }
    return { rows: [...m.values()].sort((a, b) => a.t - b.t), unit: size === 3600 ? 'hour' : '5 min' }
  }, [alerts])

  const nov = useMemo(() => noveltyFromHistory(recs), [recs])

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Analytics</h1>
        <ExportButtons name="analytics-records" rows={() => allRecords()} />
      </div>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-3" aria-label="Heatmap">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-slate-300 mr-2">Section × time heatmap (worst value per cell)</h2>
          {(Object.keys(METRICS) as Metric[]).map((k) => (
            <button key={k} onClick={() => setMetric(k)} aria-pressed={metric === k}
              className={`rounded-md px-2 py-1 text-xs font-semibold ring-1 ${metric === k ? 'bg-sky-500/30 text-sky-100 ring-sky-400/60' : 'text-slate-400 ring-slate-700'}`}>
              {METRICS[k].label}
            </button>
          ))}
        </div>
        {!heat ? <p className="text-sm text-slate-500">No data yet.</p> : (
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-[2px] text-[10px]">
              <tbody>
                {SECTION_IDS.map((id) => (
                  <tr key={id}>
                    <th className="pr-2 text-right font-semibold text-slate-400">{id}</th>
                    {heat.grid[id].map((v, i) => {
                      const m = METRICS[metric]
                      const st: Status = v == null ? 'sensor_error' : m.status(v)
                      const label = v == null ? 'no data' : `${v.toFixed(m.digits)} (${STATUS[st].label})`
                      return (
                        <td key={i} title={`${id} @ ${new Date((heat.t0 + i * heat.w) * 1000).toLocaleTimeString()}: ${label}`}
                          aria-label={`${id} ${label}`} className="h-5 w-4 rounded-sm"
                          style={{ background: v == null ? '#e2e8f0' : STATUS[st].color, opacity: v == null ? 1 : 0.35 + 0.65 * Math.min(1, Math.abs(v) / (m.t * 1.2)) }} />
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-1 flex gap-3 text-[11px] text-slate-400">
              {(['normal', 'suspicious', 'threat'] as Status[]).map((s) => (
                <span key={s} className="inline-flex items-center gap-1 text-slate-300"><Icon name={STATUS_ICON[s]} size={11} style={{ color: STATUS[s].color }} />{STATUS[s].label}</span>
              ))}
              <span>· older → newer · brighter = higher value</span>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-3 lg:grid-cols-3">
        <section className="rounded-lg border border-slate-800 bg-slate-900 p-3">
          <h2 className="text-sm font-bold text-slate-300">Status distribution (readings in memory)</h2>
          <div className="h-56">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={dist} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" isAnimationActive={false}
                  labelLine={false}
                  label={({ name, value, x, y, textAnchor }) => (value ? <text x={x} y={y} textAnchor={textAnchor} fill="#475569" fontSize={11}>{`${name} ${value}`}</text> : null)}>
                  {dist.map((d) => <Cell key={d.key} fill={STATUS[d.key].color} />)}
                </Pie>
                <Tooltip {...TT} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="rounded-lg border border-slate-800 bg-slate-900 p-3">
          <h2 className="text-sm font-bold text-slate-300">Alerts per {perHour.unit}</h2>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={perHour.rows}>
                <CartesianGrid stroke="#e2e8f0" />
                <XAxis dataKey="t" tickFormatter={(t) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} stroke="#64748b" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} />
                <Tooltip {...TT} labelFormatter={(t) => new Date(Number(t) * 1000).toLocaleString()} />
                <Bar dataKey="critical" name="Critical" stackId="a" fill={STATUS.threat.color} isAnimationActive={false} />
                <Bar dataKey="suspicious" name="Suspicious" stackId="a" fill={STATUS.suspicious.color} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="rounded-lg border border-sky-700/50 bg-sky-950/30 p-3" aria-label="Novelty">
          <h2 className="text-sm font-bold text-sky-200">What makes this different</h2>
          {sim ? (
            <dl className="mt-2 space-y-2 text-sm">
              <Stat k="False alarms: no repeated-pass rule → with it" v={`${sim.fa_no_rule} → ${sim.fa_rule}`}
                note={sim.fa_rule_threat != null ? `${sim.fa_rule_threat} of the ${sim.fa_rule} are single threat readings (alert at once, by design)` : undefined} />
              <Stat k="Healthy readings flagged: plain mean/std vs speed-adjusted" v={`${sim.plain_fa} vs ${sim.speed_fa}`}
                note={sim.n_healthy ? `of ${sim.n_healthy} healthy readings` : undefined} />
              <Stat k="Predicted vs actual threat pass (S05)" v={sim.predicted ? `${sim.predicted.pass} vs ${sim.actual_threat_pass ?? '–'}` : `no prediction before threat (actual ${sim.actual_threat_pass ?? '–'})`} />
              <p className="text-[11px] text-slate-500">From simulate_passes.py --export{sim.seed != null ? ` (seed ${sim.seed})` : ''}. Simulated data.</p>
            </dl>
          ) : (
            <dl className="mt-2 space-y-2 text-sm">
              <Stat k="Flags raised → alerts sent (repeated-pass rule)" v={`${nov.abnormal} → ${nov.alerted}`}
                note={`${Math.max(0, nov.abnormal - nov.alerted)} one-pass suspicious flags stayed on "watch" instead of alerting`} />
              <Stat k="Readings with z ≥ 2: plain mean/std vs speed-adjusted" v={`${nov.plainFa} vs ${nov.speedFa}`} note={`of ${nov.n} readings (excluding crack-flagged ones)`} />
              <Stat k="Predicted vs actual threat pass" v={nov.preds.length ? nov.preds.map((p) => `${p.section}: ${p.predicted} vs ${p.actual ?? '–'}`).join(' · ') : 'no prediction made before a threat yet'} />
              <p className="text-[11px] text-slate-500">Computed from the readings in memory ({mode === 'live' ? 'no simulation export found' : 'demo data'}).</p>
            </dl>
          )}
        </section>
      </div>
    </div>
  )
}

function Stat({ k, v, note }: { k: string; v: string; note?: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-slate-400">{k}</dt>
      <dd className="text-lg font-bold text-slate-100">{v}</dd>
      {note && <dd className="text-[11px] text-slate-500">{note}</dd>}
    </div>
  )
}

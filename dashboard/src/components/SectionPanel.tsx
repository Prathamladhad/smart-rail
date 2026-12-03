import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts'
import { SECTIONS, STATUS, faultLabel } from '../config'
import { postJSON } from '../data/api'
import { sectionExplanation, sectionRows } from '../data/selectors'
import { getState, setState, toast, useStore } from '../data/store'
import { CFG } from '../rules'
import type { StatusRecord } from '../types'
import { CauseRepair } from './CauseRepair'
import { ExportButtons } from './ExportButtons'
import { HealthGauge } from './Gauges'
import { StatusBadge, WatchBadge } from './StatusBadge'
import { Icon } from './icons'

const TABS = ['Temperature', 'Vibration', 'Stress', 'Health & Prediction', 'Location', 'Cause / Repair'] as const
type Tab = (typeof TABS)[number]
const AX = { stroke: '#64748b', fontSize: 11 }
const TT = { contentStyle: { background: '#ffffff', border: '1px solid #cbd5e1', fontSize: 12 }, labelStyle: { color: '#475569' } }
const hhmmss = (t: number) => new Date(t * 1000).toLocaleTimeString()

export function SectionPanel() {
  const id = useStore((s) => s.selected)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!id) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setState({ selected: null }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [id])
  return (
    <AnimatePresence>
      {id && (
        <motion.aside key="panel" role="dialog" aria-modal="false" aria-label={`Section ${id} details`}
          initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'tween', duration: 0.25 }}
          className="fixed right-0 top-0 z-[1000] flex h-full w-full max-w-[760px] flex-col border-l border-slate-700 bg-slate-950/95 shadow-2xl backdrop-blur print:hidden">
          <PanelBody id={id} closeRef={closeRef} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

function PanelBody({ id, closeRef }: { id: string; closeRef: RefObject<HTMLButtonElement | null> }) {
  const [tab, setTab] = useState<Tab>('Cause / Repair')
  const row = useStore((s) => sectionRows(s).find((r) => r.id === id)!)
  const series = useStore((s) => s.series[id] ?? [])
  // pinned to the section's held status + fault (not the newest alert), so Cause / Repair does not jump around
  const alert = useStore((s) => s.alerts.find((a) => a.section === id && a.status === row.status && a.primary_fault === row.fault)
    ?? s.alerts.find((a) => a.section === id && a.status === row.status))
  const pinned = useStore((s) => sectionExplanation(s, id, row.status, row.fault))
  const lang = useStore((s) => s.lang)
  const mode = useStore((s) => s.mode)
  const good = useMemo(() => series.filter((r) => r.parameters), [series])
  const status = row.status ?? 'normal'
  const explanation = pinned ?? row.rec?.explanation ?? null

  async function feedback(verdict: 'real' | 'false_alarm') {
    const bin = alert?.bin ?? row.defects[0]?.defect_bin ?? row.rec?.location.defect_bin ?? 0
    const key = `${id}|${bin}`
    setState({ feedback: { ...getState().feedback, [key]: verdict } })
    if (mode === 'live') {
      try {
        await postJSON('/feedback', { track_section: id, defect_bin: bin, verdict })
        toast(`Feedback saved: ${id} bin ${bin} = ${verdict === 'real' ? 'real' : 'false alarm'}`)
      } catch (e) {
        toast(`Could not send feedback: ${(e as Error).message}`)
      }
    } else toast(`Demo mode: feedback recorded locally (${verdict === 'real' ? 'real' : 'false alarm'})`)
  }

  function workOrder() {
    const w = getState().workOrders
    if (!w.includes(id)) setState({ workOrders: [...w, id] })
    toast(`Work order created for ${id} – see the Maintenance planner`)
  }

  return (
    <>
      <div className="flex items-start gap-3 border-b border-slate-800 p-4">
        <HealthGauge value={row.health} status={status} size={76} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-100">{id}</h2>
            <StatusBadge status={status} size="lg" />
            <WatchBadge confirmed={row.confirmed} status={status} />
          </div>
          <div className="text-sm text-slate-400">{SECTIONS[id]?.landmark} · km {row.rec?.location.chainage_km ?? '-'}</div>
          <div className="text-xs text-slate-400 mt-0.5">Fault: <b className="text-slate-200">{faultLabel(row.fault)}</b> · ETA to Critical: <b className="text-amber-300">{row.etaText}</b></div>
        </div>
        <button ref={closeRef} onClick={() => setState({ selected: null })} className="btn" aria-label="Close section panel">
          <Icon name="close" />
        </button>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-slate-800 px-2" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`whitespace-nowrap px-3 py-2 text-xs font-semibold border-b-2 ${tab === t ? 'border-sky-400 text-sky-200' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4" role="tabpanel" aria-label={tab}>
        {good.length === 0 && tab !== 'Location' && tab !== 'Cause / Repair' && <p className="text-sm text-slate-500">No readings for this section yet.</p>}
        {tab === 'Temperature' && good.length > 0 && <TempTab data={good} />}
        {tab === 'Vibration' && good.length > 0 && <VibTab data={good} />}
        {tab === 'Stress' && good.length > 0 && <StressTab data={good} />}
        {tab === 'Health & Prediction' && good.length > 0 && <HealthTab data={good} />}
        {tab === 'Location' && <LocationTab id={id} />}
        {tab === 'Cause / Repair' && <CauseRepair status={status} explanation={explanation} lang={lang} />}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 p-3">
        <button className="btn" onClick={() => feedback('real')}><Icon name="check" size={13} /> Mark real</button>
        <button className="btn" onClick={() => feedback('false_alarm')}><Icon name="x" size={13} /> False alarm</button>
        <button className="btn btn-primary" onClick={workOrder}><Icon name="doc" size={13} /> Create work order</button>
        <span className="ml-auto"><ExportButtons name={`section-${id}`} rows={() => getState().series[id] ?? []} /></span>
      </div>
    </>
  )
}

function Card({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">{title}</h3>
      {children}
      {note && <div className="mt-1 text-[11px] text-slate-500">{note}</div>}
    </div>
  )
}

function TempTab({ data }: { data: StatusRecord[] }) {
  const d = data.map((r) => ({ t: r.timestamp, temp: r.parameters!.temperature.value_c, dT: r.parameters!.temperature.delta_c }))
  const last = data[data.length - 1].parameters!.temperature
  return (
    <>
      <div className="flex flex-wrap gap-2 text-sm">
        <StatusBadge status={last.status} extra={`${last.value_c.toFixed(1)} °C`} />
        <span className="rounded bg-slate-800 px-2 py-0.5">ΔT vs neutral {CFG.T_NEUTRAL_C} °C: <b>{last.delta_c > 0 ? '+' : ''}{last.delta_c} °C</b></span>
        <span className="rounded bg-slate-800 px-2 py-0.5">{last.effect === 'thermal_expansion' ? 'Thermal expansion' : last.effect === 'thermal_contraction' ? 'Thermal contraction' : 'Neutral'}</span>
        <span className="rounded bg-slate-800 px-2 py-0.5">Thermal strain <b>{last.thermal_strain_ue} µε</b></span>
      </div>
      <Card title="Temperature with threshold bands" note="Bands: < 35 °C healthy, 35–65 suspicious, 65–85 critical, > 85 critical + sensor check. Dashed: ΔT vs neutral (right axis).">
        <div className="h-60">
          <ResponsiveContainer>
            <ComposedChart data={d}>
              <CartesianGrid stroke="#e2e8f0" />
              <ReferenceArea yAxisId="l" y1={-20} y2={35} fill={STATUS.normal.color} fillOpacity={0.06} />
              <ReferenceArea yAxisId="l" y1={35} y2={65} fill={STATUS.suspicious.color} fillOpacity={0.1} label={{ value: 'suspicious', fill: '#d97706', fontSize: 10, position: 'insideTopRight' }} />
              <ReferenceArea yAxisId="l" y1={65} y2={85} fill={STATUS.threat.color} fillOpacity={0.12} label={{ value: 'critical', fill: '#dc2626', fontSize: 10, position: 'insideTopRight' }} />
              <ReferenceArea yAxisId="l" y1={85} y2={100} fill={STATUS.sensor_error.color} fillOpacity={0.15} label={{ value: 'sensor check', fill: '#94a3b8', fontSize: 10, position: 'insideTopRight' }} />
              <XAxis dataKey="t" tickFormatter={hhmmss} {...AX} minTickGap={40} />
              <YAxis yAxisId="l" domain={[10, 100]} {...AX} unit="°" />
              <YAxis yAxisId="r" orientation="right" {...AX} unit="Δ" />
              <Tooltip {...TT} labelFormatter={(v) => hhmmss(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line yAxisId="l" dataKey="temp" name="Temperature °C" stroke="#ea580c" dot={false} isAnimationActive={false} />
              <Line yAxisId="r" dataKey="dT" name="ΔT vs neutral °C" stroke="#2563eb" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </>
  )
}

function VibTab({ data }: { data: StatusRecord[] }) {
  const d = data.map((r) => {
    const v = r.parameters!.vibration
    return { t: r.timestamp, z: v.z_score, rms: v.rms_g, exp: v.baseline_mean, speed: v.speed_cms, kurt: v.kurtosis,
      crest: v.crest ?? (v.rms_g ? v.peak_g / v.rms_g : 0), st: v.status }
  })
  const line = [...d].sort((a, b) => a.speed - b.speed)
  const maxZ = Math.max(4, ...d.map((x) => x.z))
  const byStatus = (s: string) => d.filter((x) => x.st === s)
  return (
    <>
      <Card title="Vibration z-score (speed-adjusted)" note="z = (RMS − expected for this speed) / healthy std. Bands: 2–3 suspicious, > 3 critical.">
        <div className="h-48">
          <ResponsiveContainer>
            <LineChart data={d}>
              <CartesianGrid stroke="#e2e8f0" />
              <ReferenceArea y1={2} y2={3} fill={STATUS.suspicious.color} fillOpacity={0.12} />
              <ReferenceArea y1={3} y2={maxZ + 0.5} fill={STATUS.threat.color} fillOpacity={0.12} />
              <ReferenceLine y={2} stroke="#d97706" strokeDasharray="4 3" />
              <ReferenceLine y={3} stroke="#dc2626" strokeDasharray="4 3" />
              <XAxis dataKey="t" tickFormatter={hhmmss} {...AX} minTickGap={40} />
              <YAxis {...AX} domain={[-3, Math.ceil(maxZ + 0.5)]} />
              <Tooltip {...TT} labelFormatter={(v) => hhmmss(Number(v))} />
              <Line dataKey="z" name="z-score" stroke="#7c3aed" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card title="RMS vs speed-adjusted expected baseline">
        <div className="h-44">
          <ResponsiveContainer>
            <LineChart data={d}>
              <CartesianGrid stroke="#e2e8f0" />
              <XAxis dataKey="t" tickFormatter={hhmmss} {...AX} minTickGap={40} />
              <YAxis {...AX} unit=" g" />
              <Tooltip {...TT} labelFormatter={(v) => hhmmss(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line dataKey="rms" name="RMS (g)" stroke="#0f172a" dot={false} isAnimationActive={false} />
              <Line dataKey="exp" name="Expected healthy (g)" stroke="#16a34a" strokeDasharray="5 3" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Speed vs RMS (speed adjustment)" note="Green line: healthy regression (expected RMS rises with speed), so a fast cart is not a false alarm.">
          <div className="h-52">
            <ResponsiveContainer>
              <ScatterChart>
                <CartesianGrid stroke="#e2e8f0" />
                <XAxis type="number" dataKey="speed" name="speed" unit=" cm/s" {...AX} domain={['auto', 'auto']} />
                <YAxis type="number" dataKey="rms" name="RMS" unit=" g" {...AX} domain={['auto', 'auto']} />
                <ZAxis range={[14, 14]} />
                <Tooltip {...TT} />
                <Scatter name="healthy" data={byStatus('normal')} fill="#16a34a" fillOpacity={0.5} isAnimationActive={false} />
                <Scatter name="suspicious" data={byStatus('suspicious')} fill="#d97706" isAnimationActive={false} />
                <Scatter name="critical" data={byStatus('threat')} fill="#dc2626" isAnimationActive={false} />
                <Scatter name="healthy fit" data={line.map((x) => ({ speed: x.speed, rms: x.exp }))} line={{ stroke: '#16a34a', strokeWidth: 2 }} shape={() => <g />} legendType="line" isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Kurtosis vs crest factor" note="Crack-like: kurtosis > 4 or crest > 6 (impulsive). Wear-like: neither.">
          <div className="h-52">
            <ResponsiveContainer>
              <ScatterChart>
                <CartesianGrid stroke="#e2e8f0" />
                <ReferenceArea x1={CFG.KURTOSIS_CRACK} x2={12} y1={0} y2={20} fill="#dc2626" fillOpacity={0.07} label={{ value: 'crack-like', fill: '#dc2626', fontSize: 11, position: 'insideTopRight' }} />
                <ReferenceArea x1={0} x2={CFG.KURTOSIS_CRACK} y1={0} y2={CFG.CREST_CRACK} fill="#16a34a" fillOpacity={0.05} label={{ value: 'wear-like', fill: '#16a34a', fontSize: 11, position: 'insideBottomLeft' }} />
                <ReferenceLine x={CFG.KURTOSIS_CRACK} stroke="#dc2626" strokeDasharray="4 3" />
                <ReferenceLine y={CFG.CREST_CRACK} stroke="#dc2626" strokeDasharray="4 3" />
                <XAxis type="number" dataKey="kurt" name="kurtosis" {...AX} domain={[0, 8]} allowDataOverflow />
                <YAxis type="number" dataKey="crest" name="crest" {...AX} domain={[0, 12]} allowDataOverflow />
                <ZAxis range={[14, 14]} />
                <Tooltip {...TT} />
                <Scatter data={byStatus('normal')} fill="#16a34a" fillOpacity={0.5} isAnimationActive={false} />
                <Scatter data={byStatus('suspicious')} fill="#d97706" isAnimationActive={false} />
                <Scatter data={byStatus('threat')} fill="#dc2626" isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </>
  )
}

function StressTab({ data }: { data: StatusRecord[] }) {
  const d = data.slice(-80).map((r) => ({ t: r.timestamp, load: r.parameters!.stress.load_mpa, thermal: Math.abs(r.parameters!.stress.thermal_mpa) }))
  const s = data[data.length - 1].parameters!.stress
  const pct = Math.round(s.buckling_risk * 100)
  const bstat = s.buckling_risk > CFG.BUCKLING_FAULT_RISK ? 'threat' : s.buckling_risk > 0.4 ? 'suspicious' : 'normal'
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_180px]">
      <Card title="Total stress = load + |thermal| (MPa)" note={`Lines at ${CFG.STRESS_SUSPICIOUS_MPA} (suspicious) and ${CFG.STRESS_THREAT_MPA} MPa (critical). Now: ${s.total_mpa} MPa, ${s.effect}.`}>
        <div className="h-60">
          <ResponsiveContainer>
            <BarChart data={d}>
              <CartesianGrid stroke="#e2e8f0" />
              <XAxis dataKey="t" tickFormatter={hhmmss} {...AX} minTickGap={40} />
              <YAxis {...AX} unit=" MPa" />
              <Tooltip {...TT} labelFormatter={(v) => hhmmss(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="load" name="Load MPa" stackId="s" fill="#2563eb" isAnimationActive={false} />
              <Bar dataKey="thermal" name="|Thermal| MPa" stackId="s" fill="#ea580c" isAnimationActive={false} />
              <ReferenceLine y={CFG.STRESS_SUSPICIOUS_MPA} stroke="#d97706" strokeDasharray="4 3" label={{ value: '40', fill: '#d97706', fontSize: 10, position: 'right' }} />
              <ReferenceLine y={CFG.STRESS_THREAT_MPA} stroke="#dc2626" strokeDasharray="4 3" label={{ value: '60', fill: '#dc2626', fontSize: 10, position: 'right' }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card title="Buckling risk">
        <div className="flex flex-col items-center gap-2">
          <HealthGauge value={pct} status={bstat} size={120} />
          <StatusBadge status={bstat} extra={`${pct}%`} />
          <p className="text-[11px] text-slate-500 text-center">thermal compression / {CFG.BUCKLE_LIMIT_MPA} MPa; fault above {CFG.BUCKLING_FAULT_RISK * 100}%</p>
        </div>
      </Card>
    </div>
  )
}

function HealthTab({ data }: { data: StatusRecord[] }) {
  const last = data[data.length - 1]
  const p = last.prediction
  const d: { t: number; health?: number | null; forecast?: number }[] = data.map((r) => ({ t: r.timestamp, health: r.health_score }))
  if (p?.eta_threat_s && last.health_score != null) {
    d[d.length - 1] = { ...d[d.length - 1], forecast: last.health_score }
    d.push({ t: last.timestamp + p.eta_threat_s, forecast: CFG.HEALTH_CAP_THREAT })
  }
  return (
    <>
      <div className={`rounded-lg border p-3 ${p?.eta_threat_s ? 'border-amber-500/50 bg-amber-500/10' : 'border-slate-700 bg-slate-800/40'}`}>
        <div className="text-xs uppercase tracking-wide text-slate-400">ETA to Critical</div>
        <div className="text-2xl font-bold text-slate-100">{p?.eta_threat_text ?? 'not enough data'}</div>
        <div className="text-xs text-slate-400">trend {p?.trend_per_hour ?? '–'} health/h · r² {p?.r2 ?? '–'} · passes to threat {p?.passes_to_threat ?? '–'}</div>
      </div>
      <Card title="Health history and forecast" note="Dashed: straight-line forecast down to 40 (the Critical cap), shown only when health is falling with r² ≥ 0.5.">
        <div className="h-60">
          <ResponsiveContainer>
            <ComposedChart data={d}>
              <CartesianGrid stroke="#e2e8f0" />
              <ReferenceArea y1={0} y2={40} fill="#dc2626" fillOpacity={0.08} />
              <ReferenceArea y1={40} y2={70} fill="#d97706" fillOpacity={0.06} />
              <ReferenceLine y={40} stroke="#dc2626" strokeDasharray="4 3" />
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={hhmmss} {...AX} minTickGap={40} />
              <YAxis domain={[0, 100]} {...AX} />
              <Tooltip {...TT} labelFormatter={(v) => hhmmss(Number(v))} />
              <Line dataKey="health" name="Health" stroke="#16a34a" dot={false} isAnimationActive={false} connectNulls />
              <Line dataKey="forecast" name="Forecast" stroke="#d97706" strokeDasharray="6 4" dot isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </>
  )
}

function LocationTab({ id }: { id: string }) {
  const rec = useStore((s) => s.latest[id])
  const defects = useStore((s) => s.defects.filter((d) => d.track_section === id))
  const loc = rec?.location
  return (
    <>
      <div className="grid grid-cols-2 gap-2 text-sm">
        {[['Section', id], ['Landmark', SECTIONS[id]?.landmark], ['Chainage', loc?.chainage_km != null ? `km ${loc.chainage_km}` : '-'],
          ['Position on model track', loc?.pos_m != null ? `${loc.pos_m} m` : '-'], ['Latitude', loc?.lat ?? '-'], ['Longitude', loc?.lon ?? '-']].map(([k, v]) => (
          <div key={String(k)} className="rounded-lg bg-slate-800/60 p-2"><div className="text-[11px] text-slate-400">{k}</div><div className="font-semibold">{String(v)}</div></div>
        ))}
      </div>
      <Card title={`Defect bins (2 cm) in ${id}`}>
        {defects.length === 0 ? <p className="text-sm text-slate-500">No defects flagged.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] text-slate-400"><tr><th>Bin</th><th>km</th><th>Fault</th><th>Worst</th><th>Passes</th><th>State</th></tr></thead>
            <tbody>
              {defects.map((d) => (
                <tr key={d.defect_bin} className="border-t border-slate-800">
                  <td>{d.defect_bin}</td><td>{d.location.chainage_km}</td><td>{faultLabel(d.primary_fault)}</td>
                  <td><StatusBadge status={d.worst_status} size="sm" /></td><td>{d.flagged_passes.join(', ') || '–'}</td>
                  <td>{d.active ? (d.confirmed ? 'confirmed' : 'watch') : 'inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}

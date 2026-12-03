import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { HealthGauge } from '../components/Gauges'
import { StatusBadge } from '../components/StatusBadge'
import { Icon } from '../components/icons'
import { SECTIONS, SECTION_IDS, faultLabel } from '../config'
import { postJSON } from '../data/api'
import { demoBaseline } from '../data/mock'
import { useStore } from '../data/store'
import { CFG, evaluate } from '../rules'
import type { Parameters, Status } from '../types'

const MiniRail = lazy(() => import('../twin/MiniRail'))

interface Result { status: Status; health_score: number; faults: string[]; primary_fault: string; parameters: Parameters; source: string }

/** Same thresholds as the backend, computed in the browser (demo mode / backend offline). */
export function whatIfLocal(section: string, temp_c: number, load_t: number, speed_cms: number): Result {
  const { mean } = demoBaseline(section, speed_cms)
  const ev = evaluate({ temp_c, load_t, speed_cms, vib_rms_g: mean, vib_peak_g: mean * 3, kurtosis: 3, lateral_x: 0 }, section, demoBaseline)
  return { status: ev.status, health_score: ev.health_score, faults: ev.faults, primary_fault: ev.primary_fault, parameters: ev.parameters, source: 'browser (rules.ts)' }
}

export default function WhatIf() {
  const mode = useStore((s) => s.mode)
  const [section, setSection] = useState('S03')
  const [temp, setTemp] = useState(30)
  const [load, setLoad] = useState(0.006)
  const [speed, setSpeed] = useState(40)
  const local = useMemo(() => whatIfLocal(section, temp, load, speed), [section, temp, load, speed])
  const [remote, setRemote] = useState<Result | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'live') { setRemote(null); return }
    const id = setTimeout(() => {
      postJSON<Result>('/whatif', { track_section: section, temp_c: temp, load_t: load, speed_cms: speed })
        .then((r) => { setRemote({ ...r, source: 'backend POST /whatif' }); setErr(null) })
        .catch((e) => { setRemote(null); setErr((e as Error).message) })
    }, 150)
    return () => clearTimeout(id)
  }, [mode, section, temp, load, speed])

  const res = remote ?? local
  const p = res.parameters
  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[360px_minmax(0,1fr)]">
      <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900 p-4" aria-label="What-if inputs">
        <h1 className="text-lg font-bold">What-if simulator</h1>
        <label className="block text-sm">Section
          <select value={section} onChange={(e) => setSection(e.target.value)} className="mt-1 w-full rounded-md bg-slate-800 p-2 ring-1 ring-slate-700">
            {SECTION_IDS.map((id) => <option key={id} value={id}>{id} · {SECTIONS[id].landmark}</option>)}
          </select>
        </label>
        <Slider label="Rail temperature" unit="°C" min={-10} max={95} step={0.5} value={temp} set={setTemp} marks={[CFG.TEMP_SUSPICIOUS_C, CFG.TEMP_THREAT_C]} />
        <Slider label="Load" unit="t" min={0} max={0.02} step={0.0005} value={load} set={setLoad} digits={4} />
        <Slider label="Speed" unit="cm/s" min={5} max={90} step={1} value={speed} set={setSpeed} />
        <p className="text-[11px] text-slate-500">Vibration is set to what a healthy track gives at this speed (z = 0). Nothing is saved.</p>
        <p className="text-[11px] text-slate-400">Computed by: <b>{res.source}</b>{err ? ` (backend error: ${err}; showing browser result)` : ''}</p>
      </section>
      <section className="space-y-3" aria-live="polite">
        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
          <HealthGauge value={res.health_score} status={res.status} size={110} />
          <div className="space-y-1">
            <StatusBadge status={res.status} size="lg" />
            <div className="text-sm text-slate-300">Primary fault: <b>{faultLabel(res.primary_fault)}</b></div>
            <div className="text-xs text-slate-400">All faults: {res.faults.length ? res.faults.map(faultLabel).join(', ') : 'none'}</div>
          </div>
          <div className="grid flex-1 grid-cols-3 gap-2 text-sm min-w-[280px]">
            <Box k="Temperature" st={p.temperature.status} v={`${p.temperature.value_c} °C (ΔT ${p.temperature.delta_c})`} />
            <Box k="Total stress" st={p.stress.status} v={`${p.stress.total_mpa} MPa`} />
            <Box k="Buckling risk" st={p.stress.buckling_risk > CFG.BUCKLING_FAULT_RISK ? 'threat' : 'normal'} v={`${Math.round(p.stress.buckling_risk * 100)}%`} />
          </div>
        </div>
        <div className="h-[300px] overflow-hidden rounded-lg border border-slate-800">
          <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-slate-500">Loading preview…</div>}>
            <MiniRail status={res.status} temp={temp} />
          </Suspense>
        </div>
        <p className="text-[11px] text-slate-500 flex items-center gap-1"><Icon name="layers" size={12} />
          Stress = load {p.stress.load_mpa} MPa + |thermal| {Math.abs(p.stress.thermal_mpa)} MPa ({p.stress.effect}).</p>
      </section>
    </div>
  )
}

function Slider({ label, unit, min, max, step, value, set, digits = 1, marks = [] }:
  { label: string; unit: string; min: number; max: number; step: number; value: number; set: (v: number) => void; digits?: number; marks?: number[] }) {
  const id = `sl-${label.replace(/\s/g, '')}`
  return (
    <div>
      <label htmlFor={id} className="flex justify-between text-sm"><span>{label}</span><b className="tabular-nums">{value.toFixed(digits)} {unit}</b></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} className="w-full accent-sky-400" />
      {marks.length > 0 && <div className="text-[10px] text-slate-500">limits: {marks.join(' / ')} {unit}</div>}
    </div>
  )
}

function Box({ k, v, st }: { k: string; v: string; st: Status }) {
  return (
    <div className="rounded-lg bg-slate-800/60 p-2">
      <div className="text-[11px] text-slate-400">{k}</div>
      <div className="font-semibold">{v}</div>
      <StatusBadge status={st} size="sm" />
    </div>
  )
}

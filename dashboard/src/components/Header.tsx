import type { ReactNode } from 'react'
import { STATUS } from '../config'
import { cart, setState, useStore } from '../data/store'
import { kpis } from '../data/selectors'
import { useConnection } from '../data/useLive'
import { getReplay, stopReplay } from '../data/replay'
import { AnimatedNumber } from './AnimatedNumber'
import { STATUS_ICON } from './StatusBadge'
import { Icon } from './icons'

export function Header() {
  const { mode, want, setWant, offlineReason } = useConnection()
  const k = useStore(kpis)
  const lastUpdate = useStore((s) => s.lastUpdate)
  const muted = useStore((s) => s.muted)
  useStore((s) => s.version)                 // re-render at the 4 Hz flush rate for the cart speed
  const badge = mode === 'live' ? { text: 'LIVE', cls: 'bg-green-500/10 text-slate-100 ring-green-500/40', dot: '#16a34a', icon: 'globe' as const }
    : mode === 'replay' ? { text: 'REPLAY', cls: 'bg-sky-500/10 text-slate-100 ring-sky-500/40', dot: '#2563eb', icon: 'play' as const }
    : { text: 'DEMO', cls: 'bg-amber-500/10 text-slate-100 ring-amber-500/40', dot: '#d97706', icon: 'eye' as const }
  return (
    <header className="topbar flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-800 bg-slate-900 px-5 py-2.5 print:hidden">
      <div className="mr-3 flex items-center gap-2.5 border-r border-slate-800 pr-5">
        <img src="/favicon.svg" alt="" className="h-7 w-7" />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold text-slate-100">SmartRail Twin</div>
          <div className="text-[11px] text-slate-500">Track health monitoring</div>
        </div>
      </div>

      <Kpi label="Network health" icon="heart"><AnimatedNumber value={k.networkHealth} digits={0} suffix="%" /></Kpi>
      <StatusCount status="normal" n={k.healthy} />
      <StatusCount status="suspicious" n={k.suspicious} />
      <StatusCount status="threat" n={k.critical} />
      <Kpi label="Active alerts" icon="bell"><AnimatedNumber value={k.activeAlerts} /></Kpi>
      <Kpi label="Cart speed" icon="speed"><AnimatedNumber value={cart.seen ? cart.speed : null} digits={0} suffix=" cm/s" /></Kpi>

      <div className="ml-auto flex items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold tracking-wide ring-1 ${badge.cls}`}
          title={offlineReason ?? undefined} aria-label={`Data source: ${badge.text}${offlineReason ? ' – ' + offlineReason : ''}`}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: badge.dot }} /><Icon name={badge.icon} size={12} className="text-slate-400" /> {badge.text}
        </span>
        <div className="inline-flex rounded-md ring-1 ring-slate-700 overflow-hidden text-xs" role="group" aria-label="Data source">
          {(['live', 'demo'] as const).map((w) => (
            <button key={w} onClick={() => { if (getReplay().active) stopReplay(); setWant(w) }} aria-pressed={want === w}
              className={`px-2.5 py-1 font-medium ${want === w ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:bg-slate-800'}`}>
              {w === 'live' ? 'Live' : 'Demo'}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-400 tabular-nums" aria-live="off">
          {lastUpdate ? `Updated ${new Date(lastUpdate).toLocaleTimeString()}` : 'No data yet'}
        </span>
        <button onClick={() => setState({ muted: !muted })} aria-pressed={muted}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ring-1 ${muted ? 'ring-slate-700 text-slate-400' : 'ring-slate-700 text-slate-200'}`}
          title={muted ? 'Threat alarm muted' : 'Threat alarm on'}>
          <Icon name={muted ? 'belloff' : 'bell'} size={13} /> {muted ? 'Alarm muted' : 'Alarm on'}
        </button>
      </div>
    </header>
  )
}

function Kpi({ label, icon, children }: { label: string; icon: 'heart' | 'bell' | 'speed'; children: ReactNode }) {
  return (
    <div className="flex min-w-[92px] flex-col leading-tight">
      <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400"><Icon name={icon} size={12} className="text-slate-500" />{label}</span>
      <span className="mt-0.5 text-xl font-semibold text-slate-100">{children}</span>
    </div>
  )
}

function StatusCount({ status, n }: { status: 'normal' | 'suspicious' | 'threat'; n: number }) {
  const m = STATUS[status]
  return (
    <div className="flex min-w-[80px] flex-col leading-tight" aria-label={`${m.label} sections: ${n}`}>
      <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
        <Icon name={STATUS_ICON[status]} size={12} style={{ color: m.color }} />{m.label}
      </span>
      <span className="mt-0.5 text-xl font-semibold text-slate-100"><AnimatedNumber value={n} /></span>
    </div>
  )
}

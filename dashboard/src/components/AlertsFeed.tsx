import { AnimatePresence, motion } from 'framer-motion'
import { useState } from 'react'
import { faultLabel } from '../config'
import { setState, useStore, type AlertItem } from '../data/store'
import { CauseRepair } from './CauseRepair'
import { StatusBadge, WatchBadge } from './StatusBadge'
import { Icon } from './icons'

type Filter = 'suspicious' | 'threat' | 'confirmed'

export function filterAlerts(alerts: AlertItem[], f: Record<Filter, boolean>) {
  return alerts.filter((a) =>
    (a.status === 'suspicious' ? f.suspicious : f.threat) && (!f.confirmed || a.confirmed || a.status === 'threat'))
}

export function AlertsFeed({ max = 60 }: { max?: number }) {
  const alerts = useStore((s) => s.alerts)
  const lang = useStore((s) => s.lang)
  const [f, setF] = useState<Record<Filter, boolean>>({ suspicious: true, threat: true, confirmed: false })
  const [open, setOpen] = useState<string | null>(null)
  const shown = filterAlerts(alerts, f).slice(0, max)

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Alerts feed">
      <div className="flex flex-wrap items-center gap-1.5 pb-2">
        <h2 className="mr-auto text-sm font-bold text-slate-200 flex items-center gap-1.5"><Icon name="bell" /> Alerts</h2>
        {(['suspicious', 'threat', 'confirmed'] as Filter[]).map((k) => (
          <button key={k} onClick={() => setF({ ...f, [k]: !f[k] })} aria-pressed={f[k]}
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${f[k] ? 'bg-slate-700 text-slate-100 ring-slate-200' : 'text-slate-400 ring-slate-700'}`}>
            {k === 'threat' ? 'Critical' : k === 'suspicious' ? 'Suspicious' : 'Confirmed only'}
          </button>
        ))}
        <div className="inline-flex rounded-md ring-1 ring-slate-700 overflow-hidden text-[11px]" role="group" aria-label="Alert language">
          {(['en', 'hi'] as const).map((l) => (
            <button key={l} onClick={() => setState({ lang: l })} aria-pressed={lang === l}
              className={`px-2 py-0.5 font-semibold ${lang === l ? 'bg-slate-700 text-slate-100' : 'text-slate-300'}`}>
              {l === 'en' ? 'EN' : 'हिंदी'}
            </button>
          ))}
        </div>
      </div>
      <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {shown.length === 0 && <li className="text-sm text-slate-500 py-6 text-center">No alerts.</li>}
        <AnimatePresence initial={false}>
          {shown.map((a) => {
            const loc = a.record.location
            const isOpen = open === a.id
            return (
              <motion.li key={a.id} layout initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                className={`rounded-lg border p-2 ${a.status === 'threat' ? 'border-red-500/50 bg-red-500/10' : 'border-amber-500/30 bg-amber-500/5'}`}>
                <button className="w-full text-left" onClick={() => setOpen(isOpen ? null : a.id)} aria-expanded={isOpen}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={a.status} size="sm" />
                    <WatchBadge confirmed={a.confirmed} status={a.status} />
                    <span className="text-xs font-semibold text-slate-100">{faultLabel(a.primary_fault)}</span>
                    <span className="ml-auto text-[10px] text-slate-500 tabular-nums">{new Date(a.ts * 1000).toLocaleTimeString()}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {a.section} · km {loc.chainage_km ?? '-'} · {loc.landmark} {a.pass_no != null ? `· pass ${a.pass_no}` : ''}
                  </div>
                </button>
                {isOpen && (
                  <div className="mt-2 space-y-2">
                    <CauseRepair status={a.status} explanation={a.explanation} lang={lang} compact />
                    <button className="btn" onClick={() => setState({ selected: a.section })}><Icon name="eye" size={13} /> Open section</button>
                  </div>
                )}
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ol>
    </section>
  )
}

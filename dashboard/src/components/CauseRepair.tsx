// Cause / Repair card, following the DISPLAY RULE (enforced again here, after the backend):
//   Healthy     -> "No action needed"
//   Suspicious  -> ONLY the cause card (amber) + a monitoring note
//   Critical    -> cause, solution, alert banner, tools, techniques, steps, crew, time, cost (estimate), speed
//                  restriction, safety checklist, sources
import type { ReactNode } from 'react'
import { STATUS } from '../config'
import { inrRange } from '../data/catalog'
import { displayExplanation } from '../data/display'
import type { Explanation, Status } from '../types'
import { Icon } from './icons'

export function CauseRepair({ status, explanation, lang = 'en', compact = false }:
  { status: Status | null | undefined; explanation: Explanation | null | undefined; lang?: 'en' | 'hi'; compact?: boolean }) {
  const e = displayExplanation(status, explanation)

  if (status === 'sensor_error') {
    return <Note icon="plug" color={STATUS.sensor_error.color} title="Sensor fault"
      text="This reading came from a faulty sensor. The track status stays at the last good value. Check the sensor, not the track." />
  }
  if (status !== 'suspicious' && status !== 'threat') {
    return <Note icon="ok" color={STATUS.normal.color} title="No action needed" text="All parameters are within the normal limits." />
  }

  if (status === 'suspicious') {
    return (
      <div className="space-y-2" data-testid="cause-repair-suspicious">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3" data-testid="cause">
          <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm"><Icon name="warn" /> Likely cause</div>
          <p className="mt-1 text-sm text-slate-200">
            {e?.cause ?? 'The cause is shown once this spot is confirmed on 2 of the last 3 passes (it is on "watch" now).'}
          </p>
          {!compact && <Sources sources={e?.sources} />}
        </div>
        <p className="text-xs text-slate-400 flex items-center gap-1.5"><Icon name="eye" size={13} />
          Monitoring: no repair is planned while the section is Suspicious. It is re-checked on every pass.</p>
      </div>
    )
  }

  // threat
  const alertText = lang === 'hi' && e?.alert_hi ? e.alert_hi : e?.alert
  return (
    <div className="space-y-3" data-testid="cause-repair-threat">
      {alertText && (
        <div className="rounded-lg border border-red-500/60 bg-red-500/15 p-3 text-red-100 text-sm font-semibold flex gap-2" role="alert" data-testid="alert">
          <Icon name="crit" size={18} className="shrink-0 text-red-400" /> <span lang={lang === 'hi' ? 'hi' : 'en'}>{alertText}</span>
        </div>
      )}
      {!e && <p className="text-sm text-slate-400">Explanation is being generated…</p>}
      {e && (
        <>
          <Block title="Cause" icon="warn" testid="cause">{e.cause ?? '-'}</Block>
          <Block title="Solution" icon="wrench" testid="solution">{e.solution ?? '-'}</Block>
          {!compact && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <Fact icon="users" label="Crew" value={e.crew_size != null ? `${e.crew_size} people` : '-'} />
                <Fact icon="clock" label="Repair time" value={e.time_hours ? `${e.time_hours.min}–${e.time_hours.max} h` : '-'} />
                <Fact icon="rupee" label="Cost (estimate)" value={inrRange(e.cost_inr)} testid="cost" />
                <Fact icon="speed" label="Speed restriction" value={e.speed_restriction_kmph != null ? `${e.speed_restriction_kmph} km/h` : '-'} />
              </div>
              {e.cost_inr && <p className="text-[11px] text-slate-500 -mt-1">Cost is an estimate ({e.cost_inr.basis ?? 'range'}). {e.cost_note ?? ''}</p>}
              <List title="Tools" icon="tool" items={e.tools} testid="tools" />
              <List title="Techniques" icon="layers" items={e.techniques} />
              {e.steps?.length ? (
                <div>
                  <h4 className="text-xs uppercase tracking-wide text-slate-400 mb-1">Repair steps</h4>
                  <ol className="list-decimal list-inside space-y-0.5 text-sm text-slate-200">{e.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                </div>
              ) : null}
              {e.safety?.length ? (
                <div>
                  <h4 className="text-xs uppercase tracking-wide text-slate-400 mb-1">Safety checklist</h4>
                  <ul className="space-y-0.5 text-sm">
                    {e.safety.map((s) => (
                      <li key={s} className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-green-500" aria-label={s} /> {s}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <Sources sources={e.sources} />
            </>
          )}
        </>
      )}
    </div>
  )
}

function Note({ icon, color, title, text }: { icon: 'ok' | 'plug'; color: string; title: string; text: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
      <div className="flex items-center gap-2 font-semibold text-sm" style={{ color }}><Icon name={icon} /> {title}</div>
      <p className="mt-1 text-sm text-slate-300">{text}</p>
    </div>
  )
}

function Block({ title, icon, children, testid }: { title: string; icon: 'warn' | 'wrench'; children: ReactNode; testid?: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3" data-testid={testid}>
      <div className="flex items-center gap-2 text-slate-200 font-semibold text-sm"><Icon name={icon} /> {title}</div>
      <p className="mt-1 text-sm text-slate-300">{children}</p>
    </div>
  )
}

function Fact({ icon, label, value, testid }: { icon: 'users' | 'clock' | 'rupee' | 'speed'; label: string; value: string; testid?: string }) {
  return (
    <div className="rounded-lg bg-slate-800/60 p-2" data-testid={testid}>
      <div className="flex items-center gap-1 text-[11px] text-slate-400"><Icon name={icon} size={12} />{label}</div>
      <div className="font-semibold text-slate-100">{value}</div>
    </div>
  )
}

function List({ title, icon, items, testid }: { title: string; icon: 'tool' | 'layers'; items?: string[]; testid?: string }) {
  if (!items?.length) return null
  return (
    <div data-testid={testid}>
      <h4 className="text-xs uppercase tracking-wide text-slate-400 mb-1">{title}</h4>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <li key={t} className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200 ring-1 ring-slate-700">
            <Icon name={icon} size={12} className="text-sky-300" />{t}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Sources({ sources }: { sources?: { source: string; section?: string | null }[] }) {
  if (!sources?.length) return null
  return (
    <p className="mt-2 text-[11px] text-slate-500 flex flex-wrap gap-1 items-center">
      <Icon name="doc" size={11} /> Sources:
      {sources.map((s, i) => <code key={i} className="text-slate-400">{s.source}{s.section ? `#${s.section}` : ''}</code>)}
    </p>
  )
}

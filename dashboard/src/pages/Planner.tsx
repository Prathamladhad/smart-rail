import { ExportButtons } from '../components/ExportButtons'
import { StatusBadge, WatchBadge } from '../components/StatusBadge'
import { Icon } from '../components/icons'
import { faultLabel } from '../config'
import { CATALOG_NOTE, inrRange } from '../data/catalog'
import { predictiveVsReactive, totals, workOrders, type WorkOrder } from '../data/selectors'
import { getState, setState, useStore } from '../data/store'

export default function Planner() {
  const catalog = useStore((s) => s.catalog)
  const { queue, orders } = useStore((s) => workOrders(s, catalog))
  const tot = totals(orders)
  const faults = [...new Set(queue.map((q) => q.fault).filter((f): f is string => !!f && f !== 'none'))]
  const pvr = predictiveVsReactive(catalog, faults)

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <h1 className="mr-auto text-lg font-bold">Maintenance planner</h1>
        <ExportButtons name="work-orders" rows={() => workOrders(getState(), getState().catalog).orders} />
        <button className="btn btn-primary" onClick={() => window.print()}><Icon name="print" size={13} /> Print / Save as PDF</button>
      </div>
      <p className="text-[11px] text-amber-300/80 flex items-center gap-1"><Icon name="warn" size={12} /> All costs, crew sizes and times are {CATALOG_NOTE.toLowerCase()} (repair_catalog.json).</p>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-lg border border-slate-800 bg-slate-900 p-3 print:hidden" aria-label="Priority queue">
          <h2 className="mb-2 text-sm font-bold text-slate-300">Priority queue (status, ETA to Critical, health, confirmed defects)</h2>
          {queue.length === 0 ? <p className="text-sm text-slate-500">Nothing needs attention: all sections are Healthy.</p> : (
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] text-slate-400"><tr><th>#</th><th>Section</th><th>Status</th><th>Fault</th><th>Health</th><th>ETA to Critical</th><th>Defects</th><th></th></tr></thead>
              <tbody>
                {queue.map((q, i) => (
                  <tr key={q.id} className="border-t border-slate-800">
                    <td className="py-1">{i + 1}</td>
                    <td><b>{q.id}</b> <span className="text-[11px] text-slate-400">{q.landmark}</span></td>
                    <td><span className="inline-flex gap-1"><StatusBadge status={q.status} size="sm" /><WatchBadge confirmed={q.confirmed} status={q.status} /></span></td>
                    <td>{faultLabel(q.fault)}</td>
                    <td>{q.health ?? '–'}</td>
                    <td className="text-[12px]">{q.etaText}</td>
                    <td>{q.defects.length} ({q.defects.filter((d) => d.confirmed).length} confirmed)</td>
                    <td>
                      {q.status === 'suspicious' && !getState().workOrders.includes(q.id) && (
                        <button className="btn" onClick={() => setState({ workOrders: [...getState().workOrders, q.id] })}>Create order</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <div className="space-y-3">
          <section className="rounded-lg border border-slate-800 bg-slate-900 p-3" aria-label="Totals">
            <h2 className="text-sm font-bold text-slate-300">Totals for {orders.length} work order{orders.length === 1 ? '' : 's'}</h2>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-slate-800/60 p-2"><div className="text-[11px] text-slate-400">Repair cost (estimate)</div><b>{orders.length ? inrRange(tot.cost) : '–'}</b></div>
              <div className="rounded-lg bg-slate-800/60 p-2"><div className="text-[11px] text-slate-400">Crew-hours</div><b>{orders.length ? `${tot.crewHours.min}–${tot.crewHours.max} h` : '–'}</b></div>
            </div>
          </section>
          <section className="rounded-lg border border-sky-700/50 bg-sky-950/30 p-3 print:hidden" aria-label="Predictive vs reactive">
            <h2 className="text-sm font-bold text-sky-200">Predictive vs reactive (estimate)</h2>
            <p className="text-[11px] text-slate-400">Faults: {pvr.faults.map(faultLabel).join(', ')}{faults.length ? '' : ' (example)'}</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-green-500/10 p-2 ring-1 ring-green-500/30"><div className="text-[11px] text-green-300">Fix early (while Suspicious)</div><b>{inrRange(pvr.early)}</b></div>
              <div className="rounded-lg bg-red-500/10 p-2 ring-1 ring-red-500/30"><div className="text-[11px] text-red-300">Fix after failure (Critical)</div><b>{inrRange(pvr.late)}</b></div>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Early = lower half of each catalog cost range, after failure = upper half. Does not include delay, damage or safety costs. Estimate only.</p>
          </section>
        </div>
      </div>

      <section aria-label="Work orders" className="space-y-3">
        <h2 className="text-sm font-bold text-slate-300">Work orders</h2>
        {orders.length === 0 && <p className="text-sm text-slate-500">No work orders. Critical sections get one automatically; for a Suspicious section use "Create order".</p>}
        <div className="grid gap-3 xl:grid-cols-2 print:block">
          {orders.map((o) => <OrderCard key={o.section} o={o} />)}
        </div>
      </section>
    </div>
  )
}

function OrderCard({ o }: { o: WorkOrder }) {
  return (
    <article className="work-order rounded-lg border border-slate-700 bg-slate-900 p-3 print:mb-4 print:break-inside-avoid">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-2">
        <h3 className="text-base font-bold">Work order · {o.section}</h3>
        <StatusBadge status={o.status} size="sm" />
        {o.manual && <span className="text-[11px] text-slate-400">(created by crew)</span>}
        <span className="ml-auto text-[11px] text-slate-400">{new Date().toLocaleDateString()}</span>
      </header>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm md:grid-cols-4">
        <Field k="Location" v={`${o.landmark}, km ${o.chainage_km ?? '–'}`} />
        <Field k="Fault" v={faultLabel(o.fault)} />
        <Field k="Crew" v={`${o.crew} people`} />
        <Field k="Time" v={`${o.hours.min}–${o.hours.max} h`} />
        <Field k="Cost (estimate)" v={inrRange(o.cost)} />
        <Field k="Speed restriction" v={`${o.speed} km/h`} />
        <Field k="Health" v={String(o.health ?? '–')} />
        <Field k="ETA to Critical" v={o.etaText} />
      </dl>
      <div className="mt-2 text-sm"><b className="text-[11px] uppercase text-slate-400">Technique</b><p>{o.technique.join('; ')}</p></div>
      <div className="mt-2 text-sm"><b className="text-[11px] uppercase text-slate-400">Tools</b><p>{o.tools.join(', ')}</p></div>
      <div className="mt-2 text-sm"><b className="text-[11px] uppercase text-slate-400">Steps</b><ol className="list-decimal list-inside">{o.steps.map((s) => <li key={s}>{s}</li>)}</ol></div>
      <div className="mt-2 text-sm"><b className="text-[11px] uppercase text-slate-400">Safety</b><ul>{o.safety.map((s) => <li key={s}>☐ {s}</li>)}</ul></div>
      <p className="mt-2 text-[10px] text-slate-500">{CATALOG_NOTE}. Signed: ____________ Date: ________</p>
    </article>
  )
}

function Field({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-[11px] text-slate-400">{k}</dt><dd className="font-semibold">{v}</dd></div>
}

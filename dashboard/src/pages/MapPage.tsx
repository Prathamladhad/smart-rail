import 'leaflet/dist/leaflet.css'
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, Tooltip } from 'react-leaflet'
import { ExportButtons } from '../components/ExportButtons'
import { StatusBadge } from '../components/StatusBadge'
import { Icon } from '../components/icons'
import { SECTIONS, SECTION_IDS, STATUS, faultLabel, routeLatLon } from '../config'
import { sectionRows } from '../data/selectors'
import { getState, setState, useStore } from '../data/store'
import type { ForecastRisk } from '../types'

const ROUTE: [number, number][] = Array.from({ length: 49 }, (_, i) => routeLatLon((i / 48) * 1.2))
const ICON_CHAR = { normal: '✓', suspicious: '!', threat: '✕', sensor_error: '?' } as const

export default function MapPage() {
  const rows = useStore(sectionRows)
  const defects = useStore((s) => s.defects)
  const sections = useStore((s) => s.sections)
  const center = routeLatLon(0.6)
  return (
    <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="h-[calc(100vh-130px)] min-h-[420px] overflow-hidden rounded-lg border border-slate-800">
        <MapContainer center={center} zoom={15} className="h-full w-full" scrollWheelZoom>
          <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <Polyline positions={ROUTE} pathOptions={{ color: '#64748b', weight: 4, opacity: 0.8 }} />
          {rows.map((r) => {
            const s = SECTIONS[r.id]
            const pos = r.rec?.location.lat != null ? [r.rec.location.lat, r.rec.location.lon!] as [number, number] : routeLatLon((s.start_m + s.end_m) / 2)
            const st = r.status ?? 'normal'
            const fr = sections[r.id]?.forecast_risk
            return (
              <CircleMarker key={r.id} center={pos} radius={13} pathOptions={{ color: '#ffffff', weight: 2, fillColor: r.status ? STATUS[st].color : '#94a3b8', fillOpacity: 0.95 }}
                eventHandlers={{ click: () => setState({ selected: r.id }) }}>
                <Tooltip permanent direction="top" offset={[0, -12]} className="!bg-slate-950 !text-slate-100 !border-slate-600">
                  <b>{r.id}</b> {ICON_CHAR[st]} {r.status ? STATUS[st].label : 'no data'}
                </Tooltip>
                <Popup>
                  <div className="space-y-1 text-[12px]">
                    <div className="font-bold">{r.id} · {s.landmark}</div>
                    <div>Status: {r.status ? STATUS[st].label : 'no data'} · health {r.health ?? '–'}</div>
                    <div>Chainage: km {r.rec?.location.chainage_km ?? '–'}</div>
                    <div>Fault: {faultLabel(r.fault)}</div>
                    <div>ETA to Critical: {r.etaText}</div>
                    <ForecastLine fr={fr} />
                  </div>
                </Popup>
              </CircleMarker>
            )
          })}
          {defects.filter((d) => d.active && d.location.lat != null).map((d) => (
            <CircleMarker key={`${d.track_section}|${d.defect_bin}`} center={[d.location.lat!, d.location.lon!]} radius={6}
              pathOptions={{ color: STATUS[d.worst_status].color, weight: 3, fillColor: d.confirmed ? STATUS[d.worst_status].color : '#ffffff', fillOpacity: 1 }}>
              <Popup>
                <div className="space-y-1 text-[12px]">
                  <div className="font-bold">Defect {d.track_section} bin {d.defect_bin} ({d.confirmed ? 'confirmed' : 'watch'})</div>
                  <div>{STATUS[d.worst_status].label}: {faultLabel(d.primary_fault)}</div>
                  <div>km {d.location.chainage_km} · {d.location.landmark}</div>
                  <div>Flagged on passes {d.flagged_passes.join(', ') || '–'}</div>
                </div>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>
      <aside className="space-y-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-3 lg:max-h-[calc(100vh-130px)]">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-300 flex items-center gap-1"><Icon name="sun" /> Sections & tomorrow's forecast</h2>
          <ExportButtons name="map-sections" rows={() => SECTION_IDS.map((id) => ({ ...getState().sections[id], landmark: SECTIONS[id].landmark }))} />
        </div>
        {rows.map((r) => (
          <button key={r.id} onClick={() => setState({ selected: r.id })} className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2 text-left hover:bg-slate-800/70">
            <div className="flex items-center gap-2"><b>{r.id}</b><StatusBadge status={r.status} size="sm" /><span className="ml-auto text-[11px] text-slate-400">km {r.rec?.location.chainage_km ?? '–'}</span></div>
            <div className="text-[11px] text-slate-400">{SECTIONS[r.id].landmark}</div>
            <ForecastBadge fr={sections[r.id]?.forecast_risk} />
          </button>
        ))}
        <p className="text-[11px] text-slate-500">Forecast risk comes from GET /sections (Open-Meteo, backend). Not available in demo mode or offline. Map tiles need internet.</p>
      </aside>
    </div>
  )
}

function ForecastLine({ fr }: { fr: ForecastRisk | null | undefined }) {
  if (!fr) return <div className="text-slate-500">Forecast: not available</div>
  return <div>Tomorrow ({fr.date}): max {fr.max_temp_c} °C → {STATUS[fr.predicted_status].label}, buckling risk {Math.round(fr.buckling_risk * 100)}%</div>
}

function ForecastBadge({ fr }: { fr: ForecastRisk | null | undefined }) {
  if (!fr) return <div className="mt-1 text-[11px] text-slate-500">Forecast: –</div>
  return (
    <div className="mt-1 flex items-center gap-1.5 text-[11px]">
      <Icon name="sun" size={12} className="text-amber-300" /> Tomorrow {fr.max_temp_c} °C
      <StatusBadge status={fr.predicted_status} size="sm" extra={`buckling ${Math.round(fr.buckling_risk * 100)}%`} />
    </div>
  )
}

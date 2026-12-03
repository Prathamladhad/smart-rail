// Derived data shared by several views.
import { SECTIONS, SECTION_IDS } from '../config'
import { CFG, RANK } from '../rules'
import type { Defect, Explanation, Range, StatusRecord, TrackStatus } from '../types'
import { catalogEntry, costRange, type Catalog } from './catalog'
import type { State } from './store'

export interface SectionRow {
  id: string
  landmark: string
  rec: StatusRecord | null             // the HELD reading: worst good reading of the last 2 passes (see heldRecord)
  status: TrackStatus | null
  health: number | null
  fault: string                        // primary fault behind `status` (the defect's, if an open defect sets it)
  confirmed: boolean
  etaText: string
  etaS: number | null
  risk: number
  defects: Defect[]
  spark: { t: number; h: number | null }[]
}

/** How many recent passes a section's displayed status is held over. */
export const HOLD_PASSES = 3
const HOLD_SECONDS = 30   // used if readings carry no pass number

/**
 * The reading a section DISPLAYS: the worst good reading of its last HOLD_PASSES passes (worst status, then lowest
 * health). The cart sends many readings per section per pass, most of them away from any defect, so showing the
 * latest reading made the status flip Healthy -> Critical -> Healthy within one pass. Holding the worst reading of
 * the recent passes keeps the status, values and Cause / Repair steady; it only changes when a pass ends or a worse
 * reading arrives.
 */
export function heldRecord(list: StatusRecord[] | undefined): StatusRecord | null {
  if (!list?.length) return null
  let lastPass: number | null = null, lastTs = 0
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]
    if (r.status === 'sensor_error' || !r.parameters) continue
    if (lastPass == null && r.pass_no != null) lastPass = r.pass_no
    lastTs = Math.max(lastTs, r.timestamp)
    if (lastPass != null) break
  }
  let best: StatusRecord | null = null
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]
    if (r.status === 'sensor_error' || !r.parameters) continue
    const inWindow = lastPass != null && r.pass_no != null ? r.pass_no > lastPass - HOLD_PASSES : r.timestamp >= lastTs - HOLD_SECONDS
    if (!inWindow) { if (lastPass != null && r.pass_no != null) break; continue }
    if (!best || RANK[r.status] > RANK[best.status] || (RANK[r.status] === RANK[best.status] && (r.health_score ?? 100) < (best.health_score ?? 100))) best = r
  }
  return best
}

/**
 * Cause / Repair text for a section: from the alerts of that section with the SAME status and fault (any of them:
 * the text for one fault is the same), so it does not jump between readings. Newest first, so cost follows health.
 */
export function sectionExplanation(s: State, id: string, status: TrackStatus | null, fault: string): Explanation | null {
  if (status !== 'suspicious' && status !== 'threat') return null
  const same = s.alerts.filter((a) => a.section === id && a.status === status && a.explanation)
  return (same.find((a) => a.primary_fault === fault) ?? same[0])?.explanation ?? null
}

export function sectionRows(s: State): SectionRow[] {
  const now = Math.max(0, ...Object.values(s.latest).map((r) => r.timestamp))
  return SECTION_IDS.map((id) => {
    const rec = heldRecord(s.series[id]) ?? s.latest[id] ?? null
    const newest = s.latest[id] ?? rec
    const defects = s.defects.filter((d) => d.track_section === id && d.active)
    const worstDefect = defects.reduce<TrackStatus | null>((w, d) => (!w || RANK[d.worst_status] > RANK[w] ? d.worst_status : w), null)
    // the section shows the worse of its last reading and its open defects
    const byDefect = !!worstDefect && (!rec || RANK[worstDefect] > RANK[rec.status])
    const status: TrackStatus | null = byDefect ? worstDefect : ((rec?.status as TrackStatus | undefined) ?? null)
    // when an open defect sets the status, show that defect's fault and cap health like the backend does
    const top = byDefect ? (defects.filter((d) => d.worst_status === worstDefect).sort((a, b) => Number(b.confirmed) - Number(a.confirmed))[0]) : null
    const fault = top?.primary_fault ?? rec?.primary_fault ?? 'none'
    const cap = status === 'threat' ? CFG.HEALTH_CAP_THREAT : status === 'suspicious' ? CFG.HEALTH_CAP_SUSPICIOUS : 100
    const health = rec?.health_score != null ? (byDefect ? Math.min(rec.health_score, cap) : rec.health_score) : null
    const etaS = newest?.prediction?.eta_threat_s ?? null
    // status first, then confirmed defects; ties keep section order (the sort is stable), so cards only move
    // when a status or a confirmation changes, not on every small health change
    const risk = (status ? RANK[status] : -1) * 1000 + Math.min(9, defects.filter((d) => d.confirmed).length) * 50
    const spark = (s.series[id] ?? []).filter((r) => r.timestamp >= now - 60 && r.status !== 'sensor_error')
      .map((r) => ({ t: r.timestamp, h: r.health_score }))
    return {
      id, landmark: SECTIONS[id].landmark, rec, status, health, fault,
      confirmed: (rec?.confirmed ?? false) || defects.some((d) => d.confirmed),
      etaText: newest?.prediction?.eta_threat_text ?? 'not enough data', etaS, risk, defects, spark,
    }
  })
}

export const byRisk = (rows: SectionRow[]) => [...rows].sort((a, b) => b.risk - a.risk)

export function kpis(s: State) {
  const rows = sectionRows(s)
  const hs = rows.map((r) => r.health).filter((h): h is number => h != null)
  const cutoff = Math.max(0, ...s.alerts.map((a) => a.ts)) - 120
  return {
    networkHealth: hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null,
    healthy: rows.filter((r) => r.status === 'normal').length,
    suspicious: rows.filter((r) => r.status === 'suspicious').length,
    critical: rows.filter((r) => r.status === 'threat').length,
    activeAlerts: s.alerts.filter((a) => a.ts >= cutoff && (a.status === 'threat' || a.confirmed)).length,
  }
}

// ------------------------------------------------------------------ maintenance planner
export interface WorkOrder {
  section: string
  landmark: string
  chainage_km: number | null
  status: TrackStatus
  fault: string
  health: number | null
  etaText: string
  confirmed: boolean
  manual: boolean
  technique: string[]
  tools: string[]
  steps: string[]
  crew: number
  hours: Range
  cost: Range
  speed: number
  safety: string[]
}

export function workOrders(s: State, cat: Catalog): { queue: SectionRow[]; orders: WorkOrder[] } {
  const queue = byRisk(sectionRows(s)).filter((r) => r.status === 'threat' || r.status === 'suspicious')
  const orders: WorkOrder[] = []
  for (const r of queue) {
    const manual = s.workOrders.includes(r.id)
    // display rule: repair details only for Critical sections, or when the crew created an order by hand
    if (r.status !== 'threat' && !manual) continue
    const fault = (r.fault !== 'none' ? r.fault : r.defects[0]?.primary_fault) ?? 'track_distortion'
    const e = catalogEntry(cat, fault)
    orders.push({
      section: r.id, landmark: r.landmark, chainage_km: r.rec?.location.chainage_km ?? null, status: r.status!, fault,
      health: r.health, etaText: r.etaText, confirmed: r.confirmed, manual,
      technique: e.techniques, tools: e.tools, steps: e.steps, crew: e.crew_size, hours: e.time_hours,
      cost: costRange(e.cost_inr, r.health), speed: e.speed_restriction_kmph, safety: e.safety,
    })
  }
  return { queue, orders }
}

export function totals(orders: WorkOrder[]) {
  return {
    cost: { min: orders.reduce((a, o) => a + o.cost.min, 0), max: orders.reduce((a, o) => a + o.cost.max, 0) },
    crewHours: { min: orders.reduce((a, o) => a + o.crew * o.hours.min, 0), max: orders.reduce((a, o) => a + o.crew * o.hours.max, 0) },
  }
}

/** Predictive vs reactive: lower half of the catalog range (fixed early) vs upper half (fixed after failure). */
export function predictiveVsReactive(cat: Catalog, faults: string[]) {
  const list = faults.length ? faults : ['rail_crack']
  let early = { min: 0, max: 0 }, late = { min: 0, max: 0 }
  for (const f of list) {
    const c = catalogEntry(cat, f).cost_inr
    const e = costRange(c, 35), l = costRange(c, 10)
    early = { min: early.min + e.min, max: early.max + e.max }
    late = { min: late.min + l.min, max: late.max + l.max }
  }
  return { faults: list, early, late }
}

// ------------------------------------------------------------------ novelty (computed from history)
export function noveltyFromHistory(recs: StatusRecord[]) {
  const abnormal = new Set<string>(), alerted = new Set<string>()
  for (const r of recs) {
    if (r.status !== 'suspicious' && r.status !== 'threat') continue
    const k = `${r.location.track_section}|${r.location.defect_bin}|${r.pass_no}`
    abnormal.add(k)
    if (r.alert || r.status === 'threat' || r.confirmed) alerted.add(k)
  }
  // plain mean/std z per section vs the speed-adjusted z already in each record
  let plainFa = 0, speedFa = 0, n = 0
  const bySec: Record<string, number[]> = {}
  for (const r of recs) if (r.parameters && r.status === 'normal') (bySec[r.location.track_section] ??= []).push(r.parameters.vibration.rms_g)
  const stats: Record<string, { m: number; sd: number }> = {}
  for (const [k, v] of Object.entries(bySec)) {
    const m = v.reduce((a, b) => a + b, 0) / v.length
    stats[k] = { m, sd: Math.max(1e-3, Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length)) }
  }
  for (const r of recs) {
    if (!r.parameters || r.primary_fault === 'rail_crack') continue
    const st = stats[r.location.track_section]
    if (!st) continue
    n += 1
    if ((r.parameters.vibration.rms_g - st.m) / st.sd >= 2) plainFa += 1
    if (r.parameters.vibration.z_score >= 2) speedFa += 1
  }
  // predicted vs actual threat pass, per section, first prediction made before the first threat
  const preds: { section: string; madeAt: number; predicted: number; actual: number | null }[] = []
  for (const id of SECTION_IDS) {
    const rs = recs.filter((r) => r.location.track_section === id && r.parameters)
    const firstThreat = rs.find((r) => r.status === 'threat')?.pass_no ?? null
    const p = rs.find((r) => r.prediction?.passes_to_threat && r.pass_no != null && (firstThreat == null || r.pass_no < firstThreat))
    if (p) preds.push({ section: id, madeAt: p.pass_no!, predicted: p.pass_no! + p.prediction!.passes_to_threat!, actual: firstThreat })
  }
  return { abnormal: abnormal.size, alerted: alerted.size, plainFa, speedFa, n, preds }
}

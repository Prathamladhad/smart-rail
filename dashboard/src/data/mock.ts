// DEMO MODE: a built-in generator that emits the backend's JSON schema, so the dashboard always works
// in a presentation even with no backend. Same scenario as track-health/simulate_passes.py:
//   a crack at a fixed spot in S05 that grows every lap, S03 slowly heating up, random one-off bumps,
//   and the odd sensor glitch. Rules, pass confirmation and prediction are ports of the Python code.
import { SECTIONS, SECTION_IDS, TRACK_LENGTH_M, routeLatLon, sectionAt, STATUS } from '../config'
import { CFG, RANK, chainageKm, defectBin, evaluate, type Baseline } from '../rules'
import type { Defect, Explanation, ExplanationMessage, Prediction, SensorRow, StatusRecord, TrackStatus } from '../types'
import { BUNDLED_CATALOG, catalogEntry, costRange } from './catalog'
import { DEMO_KB, FAULT_HI, FIX_HI } from './demoKb'

const BASE_G: Record<string, number> = { S01: 0.05, S02: 0.065, S03: 0.055, S04: 0.07, S05: 0.08, S06: 0.06, S07: 0.05, S08: 0.058 }
const VIB_PER_CMS = 0.0035
const NOISE_G = 0.012
const CRACK_POS = 0.66
const LAPS_PER_CYCLE = 12            // after this many laps the demo "repairs" the track and starts again
const LAP_SPEEDS = [30, 42, 55, 35, 60, 45, 38, 58, 50, 40, 52, 36]

export const demoBaseline: Baseline = (sec, speed) => ({ mean: (BASE_G[sec] ?? 0.06) + VIB_PER_CMS * speed, std: NOISE_G })

/** Deterministic random numbers (mulberry32), so tests and demos are repeatable. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function fmtEta(s: number) {
  if (Math.round(s / 60) < 1) return `about ${Math.round(s)} s`
  if (Math.round(s / 60) < 60) return `about ${Math.round(s / 60)} min`
  const h = s / 3600
  return h < 10 ? `about ${h.toFixed(1)} h` : `about ${Math.round(h)} h`
}

function linfit(x: number[], y: number[]) {
  const n = x.length
  const mx = x.reduce((a, b) => a + b, 0) / n
  const my = y.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2 }
  const slope = sxx ? sxy / sxx : 0
  return { slope, icpt: my - slope * mx }
}

/** Port of predict_failure.predict(): points = [t, pass_no, health], one per pass (worst health). */
export function predict(points: [number, number, number][], threat = CFG.HEALTH_CAP_THREAT): Prediction {
  const empty: Prediction = { trend_per_hour: null, eta_threat_s: null, eta_threat_text: 'not enough data', passes_to_threat: null, r2: null }
  if (points.length < 5) return empty
  const t0 = points[0][0]
  const t = points.map((p) => p[0] - t0), n = points.map((p) => p[1]), h = points.map((p) => p[2])
  const { slope, icpt } = linfit(t, h)
  const mean = h.reduce((a, b) => a + b, 0) / h.length
  const ssTot = h.reduce((a, b) => a + (b - mean) ** 2, 0)
  const ssRes = h.reduce((a, b, i) => a + (b - (icpt + slope * t[i])) ** 2, 0)
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0
  const out: Prediction = { trend_per_hour: Math.round(slope * 3600 * 100) / 100, eta_threat_s: null,
    eta_threat_text: 'stable', passes_to_threat: null, r2: Math.round(r2 * 1000) / 1000 }
  if (slope >= 0 || ssTot === 0) return out
  if (r2 < 0.5) return { ...out, eta_threat_text: 'not enough data (no clear trend)' }
  const now = h[h.length - 1]
  if (now <= threat) return { ...out, eta_threat_s: 0, eta_threat_text: 'already at threat level', passes_to_threat: 0 }
  const eta = (now - threat) / -slope
  let text = fmtEta(eta)
  let passes: number | null = null
  if (new Set(n).size >= 2) {
    const sp = linfit(n, h).slope
    if (sp < 0) { passes = Math.ceil((now - threat) / -sp - 1e-6); text += ` / about ${passes} passes` }
  }
  return { ...out, eta_threat_s: Math.round(eta), eta_threat_text: text, passes_to_threat: passes }
}

export function demoExplanation(r: StatusRecord): Explanation | null {
  const kb = DEMO_KB[r.primary_fault] ?? DEMO_KB.track_distortion
  const sources = [{ source: `${r.primary_fault}.md`, section: 'Cause', score: null }]
  if (r.status === 'suspicious') return { cause: kb.cause, sources }
  if (r.status !== 'threat') return null
  const e = catalogEntry(BUNDLED_CATALOG, r.primary_fault)
  const loc = r.location
  const eta = r.prediction?.eta_threat_s ? ` Threat expected ${r.prediction.eta_threat_text}.` : ''
  return {
    cause: kb.cause, solution: kb.solution,
    alert: `CRITICAL: ${r.primary_fault.replace(/_/g, ' ')} at section ${loc.track_section}, km ${loc.chainage_km}, ${loc.landmark}. ${kb.solution.split('. ')[0].replace(/\.$/, '')}.${eta}`,
    alert_hi: `गंभीर खतरा: ${FAULT_HI[r.primary_fault] ?? r.primary_fault} | स्थान: ${loc.landmark}, सेक्शन ${loc.track_section}, किमी ${loc.chainage_km} | उपाय: ${FIX_HI[r.primary_fault] ?? 'स्थान की जाँच करें'}।`,
    tools: e.tools, techniques: e.techniques, steps: e.steps, crew_size: e.crew_size, time_hours: e.time_hours,
    cost_inr: costRange(e.cost_inr, r.health_score), cost_note: BUNDLED_CATALOG._note,
    speed_restriction_kmph: e.speed_restriction_kmph, safety: e.safety,
    sources: [...sources, { source: 'repair_catalog.json', section: r.primary_fault, score: null }],
    reference: e.reference, generator: 'demo',
  }
}

interface DefectState { track_section: string; defect_bin: number; flagged: number[]; worst: TrackStatus; fault: string; first: number; last: number }

export class DemoFeed {
  private rand: () => number
  private timer: ReturnType<typeof setInterval> | null = null
  private pos = 0
  private lap = 0
  private pauseUntil = 0
  private t = 0
  private prevSection: string | null = null
  private passNo: Record<string, number> = {}
  private lastTs: Record<string, number> = {}
  private defects = new Map<string, DefectState>()
  private points: Record<string, [number, number, number][]> = {}
  private explained = new Set<string>()
  private sensor: SensorRow = { sensor_id: 'N01', last_seen: null, packets_per_min: 0, packets_total: 0, errors_total: 0, status: 'ok', reason: null }
  private recent: number[] = []

  constructor(seed = 7, private hz = 10) {
    this.rand = rng(seed)
  }

  start(emit: (m: StatusRecord | ExplanationMessage) => void, onSide?: (d: Defect[], s: SensorRow[]) => void) {
    this.stop()
    this.t = Date.now() / 1000
    this.timer = setInterval(() => {
      for (const m of this.tick(1 / this.hz)) emit(m)
      onSide?.(this.defectList(), [this.sensorRow()])
    }, 1000 / this.hz)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private gauss() {
    let u = 0, v = 0
    while (u === 0) u = this.rand()
    while (v === 0) v = this.rand()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  /** Advance the demo by dt seconds; returns the messages produced (exported for tests). */
  tick(dt: number): (StatusRecord | ExplanationMessage)[] {
    this.t += dt
    if (this.t < this.pauseUntil) return []
    const cyc = this.lap % LAPS_PER_CYCLE
    const speed = LAP_SPEEDS[cyc] + this.gauss() * 2
    this.pos += (speed / 100) * dt
    if (this.pos >= TRACK_LENGTH_M) {              // end of lap: short pause, next lap
      this.pos = 0
      this.lap += 1
      this.pauseUntil = this.t + 1.5
      this.prevSection = null
      if (this.lap % LAPS_PER_CYCLE === 0) { this.defects.clear(); this.points = {}; this.explained.clear() }
      return []
    }
    const sec = sectionAt(this.pos)
    let rms = (BASE_G[sec] ?? 0.06) + VIB_PER_CMS * speed + this.gauss() * NOISE_G
    let kurt = 3 + this.gauss() * 0.25
    let peak = rms * (2.8 + this.rand() * 0.8)
    const d = Math.abs(this.pos - CRACK_POS)
    if (d <= 0.04) {                                     // the growing crack in S05
      const sev = (0.4 + 0.35 * cyc) * (d <= 0.02 ? 1 : Math.exp(-(((d - 0.02) / 0.01) ** 2)))
      rms += sev * NOISE_G
      kurt = 3 + 0.8 * sev + this.gauss() * 0.2
      peak = rms * (3.2 + 0.6 * sev)
    } else if (sec !== 'S05' && this.rand() < 0.006) {  // random one-off bump elsewhere
      rms += (2.2 + this.rand() * 1.4) * NOISE_G
      kurt = 3 + this.rand() * 3
    }
    const temp = sec === 'S03' ? 28 + 2.2 * cyc + this.gauss() * 0.2 : 27.5 + this.gauss() * 0.2
    const glitch = this.rand() < 0.002
    rms = Math.max(rms, 0.005)
    const ts = Math.round(this.t * 1000) / 1000
    this.sensor.packets_total = (this.sensor.packets_total ?? 0) + 1
    this.sensor.last_seen = ts
    this.recent.push(ts)
    while (this.recent.length && this.recent[0] < ts - 60) this.recent.shift()

    const [lat, lon] = routeLatLon(this.pos)
    const location = { track_section: sec, pos_m: Math.round(this.pos * 10000) / 10000, chainage_km: chainageKm(this.pos),
      lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, landmark: SECTIONS[sec].landmark, defect_bin: defectBin(this.pos) }

    if (glitch) {                                        // a broken reading: sensor_error, track status unchanged
      this.sensor.errors_total = (this.sensor.errors_total ?? 0) + 1
      Object.assign(this.sensor, { status: 'sensor_error', reason: 'temp_c is NaN or not a number (nan)' })
      const last = this.points[sec]?.at(-1)
      return [{ type: 'status', sensor_id: 'N01', timestamp: ts, simulated: true, status: 'sensor_error',
        display_status: STATUS.sensor_error.label, track_status: 'normal', confirmed: false, alert: false,
        pass_no: this.passNo[sec] ?? null, health_score: last ? last[2] : null, location, parameters: null, faults: [],
        primary_fault: 'none', prediction: null, sensor_check: { ok: false, issues: ['temp_c is NaN or not a number (nan)'] },
        explanation: null }]
    }
    Object.assign(this.sensor, { status: 'ok', reason: null })

    const ev = evaluate({ temp_c: Math.round(temp * 100) / 100, load_t: 0.006 + this.gauss() * 0.0002, speed_cms: Math.round(speed * 100) / 100,
      vib_rms_g: Math.round(rms * 10000) / 10000, vib_peak_g: Math.round(peak * 10000) / 10000, kurtosis: Math.round(kurt * 1000) / 1000,
      lateral_x: this.gauss() * 0.015 }, sec, demoBaseline)

    // passes + defect map (port of passes.py)
    if (this.prevSection !== sec || ts - (this.lastTs[sec] ?? -1e9) > 5) this.passNo[sec] = (this.passNo[sec] ?? 0) + 1
    this.prevSection = sec
    this.lastTs[sec] = ts
    const pass = this.passNo[sec]
    let confirmed = false, alert = false
    if (ev.status !== 'normal') {
      let def = [...this.defects.values()].find((x) => x.track_section === sec && Math.abs(x.defect_bin - location.defect_bin) <= 1)
      if (!def) {
        def = { track_section: sec, defect_bin: location.defect_bin, flagged: [], worst: ev.status, fault: ev.primary_fault, first: ts, last: ts }
        this.defects.set(`${sec}|${location.defect_bin}`, def)
      }
      if (!def.flagged.includes(pass)) def.flagged.push(pass)
      def.flagged = def.flagged.filter((n) => n > pass - 3)
      if (RANK[ev.status] >= RANK[def.worst]) { def.worst = ev.status; def.fault = ev.primary_fault }
      def.last = ts
      location.defect_bin = def.defect_bin
      confirmed = def.flagged.length >= 2
      alert = ev.status === 'threat' || confirmed
    }

    // prediction: worst health per pass
    const pts = (this.points[sec] ??= [])
    const lastPt = pts.at(-1)
    if (lastPt && lastPt[1] === pass) { if (ev.health_score < lastPt[2]) pts[pts.length - 1] = [ts, pass, ev.health_score] }
    else { pts.push([ts, pass, ev.health_score]); if (pts.length > 20) pts.shift() }

    const rec: StatusRecord = {
      type: 'status', sensor_id: 'N01', timestamp: ts, simulated: true, status: ev.status,
      display_status: STATUS[ev.status].label, track_status: ev.status, confirmed, alert, pass_no: pass,
      health_score: ev.health_score, location, parameters: ev.parameters, faults: ev.faults, primary_fault: ev.primary_fault,
      prediction: predict(pts), sensor_check: { ok: true, issues: [], flags: ev.flags }, explanation: null,
    }
    const out: (StatusRecord | ExplanationMessage)[] = [rec]
    const key = `${sec}|${location.defect_bin}|${rec.primary_fault}|${rec.status}`
    if (alert && !this.explained.has(key)) {               // second message, like the backend's background explain()
      this.explained.add(key)
      const msg: ExplanationMessage = { type: 'explanation', sensor_id: 'N01', timestamp: ts, track_section: sec,
        defect_bin: location.defect_bin, status: rec.status, primary_fault: rec.primary_fault, explanation: demoExplanation(rec) }
      out.push(msg)
    }
    return out
  }

  defectList(): Defect[] {
    return [...this.defects.values()].map((d) => {
      const cur = this.passNo[d.track_section] ?? 0
      const recent = d.flagged.filter((n) => n > cur - 3)
      const pos = d.defect_bin * CFG.POS_BIN_M
      const [lat, lon] = routeLatLon(pos)
      return { track_section: d.track_section, defect_bin: d.defect_bin, flagged_passes: recent, worst_status: d.worst,
        primary_fault: d.fault, confirmed: recent.length >= 2, active: recent.length > 0, current_pass: cur,
        first_seen: d.first, last_seen: d.last,
        location: { track_section: d.track_section, pos_m: pos, chainage_km: chainageKm(pos), lat, lon,
          landmark: SECTIONS[d.track_section]?.landmark ?? null, defect_bin: d.defect_bin } }
    }).sort((a, b) => RANK[b.worst_status] - RANK[a.worst_status])
  }

  sensorRow(): SensorRow {
    return { ...this.sensor, packets_per_min: this.recent.length }
  }

  get sections() {
    return SECTION_IDS
  }
}

// App state: a tiny external store (useSyncExternalStore), no extra library.
// Incoming packets are buffered and flushed at most 4x per second, so charts re-render <= 4 Hz.
// The cart position lives in a plain mutable object (`cart`) that the 3D scene reads every frame.
import { useRef, useSyncExternalStore } from 'react'
import type { Defect, Explanation, ExplanationMessage, SectionInfo, Status, StatusRecord } from '../types'
import { SECTION_IDS } from '../config'
import { BUNDLED_CATALOG, type Catalog } from './catalog'

export const MAX_POINTS = 600
export const FLUSH_MS = 250

export type Mode = 'live' | 'demo' | 'replay'
export type Want = 'live' | 'demo'
export type Layer = 'temperature' | 'vibration' | 'stress' | 'defects'

export interface AlertItem {
  id: string
  ts: number
  section: string
  bin: number | null
  pass_no: number | null
  status: Status
  confirmed: boolean
  primary_fault: string
  record: StatusRecord
  explanation: Explanation | null
}

export interface State {
  mode: Mode
  want: Want
  connected: boolean
  offlineReason: string | null
  lastUpdate: number | null
  series: Record<string, StatusRecord[]>
  latest: Record<string, StatusRecord>          // last good (non sensor-error) record per section
  lastAny: Record<string, StatusRecord>         // last record of any kind per section
  alerts: AlertItem[]
  defects: Defect[]
  sections: Record<string, SectionInfo>
  catalog: Catalog
  muted: boolean
  lang: 'en' | 'hi'
  layers: Record<Layer, boolean>
  selected: string | null
  flash: { section: string; until: number } | null
  workOrders: string[]
  toast: { text: string; at: number } | null
  feedback: Record<string, 'real' | 'false_alarm'>
  version: number
}

const emptySeries = () => Object.fromEntries(SECTION_IDS.map((s) => [s, [] as StatusRecord[]]))

let state: State = {
  mode: 'demo', want: 'live', connected: false, offlineReason: null, lastUpdate: null,
  series: emptySeries(), latest: {}, lastAny: {}, alerts: [], defects: [], sections: {},
  catalog: BUNDLED_CATALOG, muted: false, lang: 'en',
  layers: { temperature: false, vibration: true, stress: false, defects: true },
  selected: null, flash: null, workOrders: [], toast: null, feedback: {}, version: 0,
}

const listeners = new Set<() => void>()
const criticalListeners = new Set<(a: AlertItem) => void>()

export const getState = () => state
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p, version: state.version + 1 }
  listeners.forEach((l) => l())
}
export const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/** Subscribe to a slice of the state. Selectors may build new objects/arrays: the result is cached per state
 *  snapshot (React needs a stable snapshot) and kept if it is shallow-equal to the last one (fewer re-renders). */
export function useStore<T>(sel: (s: State) => T): T {
  const cache = useRef<{ s: State; sel: (s: State) => T; v: T } | null>(null)
  const get = () => {
    const c = cache.current
    if (c && c.s === state && c.sel === sel) return c.v
    const v = sel(state)
    const keep = c && shallowEqual(c.v, v) ? c.v : v
    cache.current = { s: state, sel, v: keep }
    return keep
  }
  return useSyncExternalStore(subscribe, get, get)
}
/** Called once per NEW critical alert (alarm, notification, 3D flash). */
export const onCritical = (cb: (a: AlertItem) => void) => {
  criticalListeners.add(cb)
  return () => criticalListeners.delete(cb)
}

// ------------------------------------------------------------------ cart (read by the 3D scene per frame)
export const cart = { pos: 0, speed: 0, section: 'S01', t: 0, seen: false }

// ------------------------------------------------------------------ ingest + throttled flush
let pending: (StatusRecord | ExplanationMessage)[] = []
let timer: ReturnType<typeof setInterval> | null = null

export function ingest(msg: StatusRecord | ExplanationMessage) {
  if (msg.type !== 'explanation') {
    const r = msg as StatusRecord
    if (r.location?.pos_m != null) {
      cart.pos = r.location.pos_m
      cart.speed = r.parameters?.vibration.speed_cms ?? cart.speed
      cart.section = r.location.track_section
      cart.t = r.timestamp
      cart.seen = true
    }
  }
  pending.push(msg)
  if (!timer) timer = setInterval(flush, FLUSH_MS)
}

const alertKey = (r: StatusRecord) =>
  `${r.location.track_section}|${r.location.defect_bin}|${r.pass_no ?? ''}|${r.status}`

export function flush() {
  if (!pending.length) return
  const batch = pending
  pending = []
  const series = { ...state.series }
  const latest = { ...state.latest }
  const lastAny = { ...state.lastAny }
  let alerts = state.alerts
  const fresh: AlertItem[] = []
  const touched = new Set<string>()

  for (const m of batch) {
    if (m.type === 'explanation') {
      const e = m as ExplanationMessage
      mergeExplanation(series, e)
      alerts = alerts.map((a) =>
        a.section === e.track_section && a.bin === e.defect_bin && a.ts === e.timestamp
          ? { ...a, explanation: e.explanation, record: { ...a.record, explanation: e.explanation } } : a)
      continue
    }
    const r = m as StatusRecord
    const sec = r.location?.track_section
    if (!sec) continue
    if (!touched.has(sec)) {
      series[sec] = [...(series[sec] ?? [])]
      touched.add(sec)
    }
    series[sec].push(r)
    if (series[sec].length > MAX_POINTS) series[sec].splice(0, series[sec].length - MAX_POINTS)
    lastAny[sec] = r
    if (r.status !== 'sensor_error' && r.parameters) latest[sec] = r
    if (r.status === 'suspicious' || r.status === 'threat') {
      const id = alertKey(r)
      const idx = alerts.findIndex((a) => a.id === id)
      const item: AlertItem = {
        id, ts: r.timestamp, section: sec, bin: r.location.defect_bin, pass_no: r.pass_no ?? null, status: r.status,
        confirmed: r.confirmed, primary_fault: r.primary_fault, record: r,
        explanation: r.explanation ?? (idx >= 0 ? alerts[idx].explanation : null),
      }
      if (idx >= 0) {
        alerts = alerts.slice()
        alerts[idx] = { ...item, ts: alerts[idx].ts }
      } else {
        alerts = [item, ...alerts].slice(0, 200)
        if (r.status === 'threat') fresh.push(item)
      }
    }
  }
  setState({ series, latest, lastAny, alerts, lastUpdate: Date.now() })
  fresh.forEach((a) => criticalListeners.forEach((cb) => cb(a)))
}

function mergeExplanation(series: Record<string, StatusRecord[]>, e: ExplanationMessage) {
  const list = series[e.track_section]
  if (!list) return
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]
    if (r.timestamp === e.timestamp && r.location.defect_bin === e.defect_bin) {
      series[e.track_section] = list.slice()
      series[e.track_section][i] = { ...r, explanation: e.explanation }
      return
    }
  }
}

/** Drop all data (used when switching live <-> demo <-> replay so sources never mix). */
export function resetData() {
  pending = []
  Object.assign(cart, { pos: 0, speed: 0, section: 'S01', t: 0, seen: false })
  setState({ series: emptySeries(), latest: {}, lastAny: {}, alerts: [], defects: [], sections: {},
    lastUpdate: null })
}

export function toast(text: string) {
  setState({ toast: { text, at: Date.now() } })
}

/** All buffered records, oldest first (for export, analytics and demo replay). */
export function allRecords(s: State = state): StatusRecord[] {
  return Object.values(s.series).flat().sort((a, b) => a.timestamp - b.timestamp)
}

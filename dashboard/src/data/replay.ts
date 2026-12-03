// Replay: a time scrubber over recorded readings (GET /history, or the demo buffer).
// While replaying, the live/demo feed is paused and the records are fed through the normal ingest path,
// so the 3D cart, charts and alerts all replay together.
import { useSyncExternalStore } from 'react'
import type { StatusRecord } from '../types'
import { flush, ingest, resetData, setState } from './store'
import { live } from './useLive'

export interface ReplayState { active: boolean; playing: boolean; speed: 1 | 5 | 20; t0: number; t1: number; vt: number; count: number }

let records: StatusRecord[] = []
let idx = 0
let timer: ReturnType<typeof setInterval> | null = null
let rs: ReplayState = { active: false, playing: false, speed: 1, t0: 0, t1: 0, vt: 0, count: 0 }
const listeners = new Set<() => void>()
const emit = (p: Partial<ReplayState>) => { rs = { ...rs, ...p }; listeners.forEach((l) => l()) }
export const getReplay = () => rs
export const useReplay = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => rs, () => rs)

const TICK_MS = 100

function pushUntil(t: number) {
  while (idx < records.length && records[idx].timestamp <= t) ingest(records[idx++])
}

export function startReplay(recs: StatusRecord[]) {
  const sorted = recs.filter((r) => typeof r.timestamp === 'number').sort((a, b) => a.timestamp - b.timestamp)
  if (!sorted.length) return false
  live.pauseFeeds()
  records = sorted
  setState({ mode: 'replay' })
  emit({ active: true, t0: sorted[0].timestamp, t1: sorted[sorted.length - 1].timestamp, count: sorted.length })
  seek(sorted[0].timestamp)
  play()
  if (!timer) timer = setInterval(tick, TICK_MS)
  return true
}

function tick() {
  if (!rs.active || !rs.playing) return
  const vt = Math.min(rs.t1, rs.vt + (TICK_MS / 1000) * rs.speed)
  pushUntil(vt)
  emit({ vt, playing: vt < rs.t1 })
}

export function seek(t: number) {
  resetData()
  idx = 0
  // only the last part matters for the charts (600 points/section); skip quickly to the window before t
  pushUntil(t)
  flush()
  emit({ vt: t })
}

export const play = () => emit({ playing: true })
export const pause = () => emit({ playing: false })
export const setSpeed = (speed: 1 | 5 | 20) => emit({ speed })

export function stopReplay() {
  if (timer) clearInterval(timer)
  timer = null
  records = []
  idx = 0
  emit({ active: false, playing: false })
  live.resume()
}

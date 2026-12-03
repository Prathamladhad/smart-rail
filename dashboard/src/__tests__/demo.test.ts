// The dashboard must work in a presentation with NO backend: the WebSocket fails -> demo mode -> data flows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECTION_IDS } from '../config'
import { displayExplanation } from '../data/display'
import { DemoFeed } from '../data/mock'
import { allRecords, getState, setState } from '../data/store'
import { live } from '../data/useLive'
import type { ExplanationMessage, StatusRecord } from '../types'

class DeadSocket {
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  constructor(public url: string) { setTimeout(() => { this.onerror?.(); this.onclose?.() }, 10) }
  send() {}
  close() { this.onclose?.() }
}

describe('demo mode with no backend', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', DeadSocket)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('connection refused'))))
    setState({ want: 'live', mode: 'live' })
  })
  afterEach(() => {
    live.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('falls back to demo and records flow', () => {
    live.start()
    vi.advanceTimersByTime(1500)
    const s = getState()
    expect(s.mode).toBe('demo')
    expect(s.connected).toBe(false)
    expect(s.offlineReason).toMatch(/offline/i)
    expect(allRecords().length).toBeGreaterThan(5)
    expect(s.lastUpdate).not.toBeNull()
  })
})

describe('DemoFeed output', () => {
  it('produces well-formed records and follows the display rule', () => {
    const feed = new DemoFeed(3)
    const out: (StatusRecord | ExplanationMessage)[] = []
    for (let i = 0; i < 6000; i++) out.push(...feed.tick(0.1))
    const recs = out.filter((m): m is StatusRecord => m.type !== 'explanation')
    const expl = out.filter((m): m is ExplanationMessage => m.type === 'explanation')
    expect(recs.length).toBeGreaterThan(1000)
    for (const r of recs) {
      expect(['normal', 'suspicious', 'threat', 'sensor_error']).toContain(r.status)
      expect(SECTION_IDS).toContain(r.location.track_section)
      if (r.status !== 'sensor_error') expect(r.parameters).toBeTruthy()
    }
    const statuses = new Set(recs.map((r) => r.status))
    expect(statuses.has('suspicious')).toBe(true)
    expect(statuses.has('threat')).toBe(true)
    for (const m of expl) {
      if (m.status === 'suspicious') expect(Object.keys(m.explanation ?? {}).sort()).toEqual(['cause', 'sources'])
      if (m.status === 'threat') expect(displayExplanation('threat', m.explanation)?.tools?.length).toBeGreaterThan(0)
    }
  })
})

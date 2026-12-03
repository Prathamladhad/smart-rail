// A section's displayed status must not flicker as the cart moves through it, and Cause / Repair must stay put.
import { describe, expect, it } from 'vitest'
import { heldRecord, sectionExplanation, sectionRows } from '../data/selectors'
import { DemoFeed } from '../data/mock'
import { getState, type AlertItem, type State } from '../data/store'
import type { Explanation, Status, StatusRecord, TrackStatus } from '../types'

const rec = (pass: number, ts: number, status: Status, health: number, fault = status === 'normal' ? 'none' : 'rail_crack'): StatusRecord => ({
  type: 'status', sensor_id: 'N01', timestamp: ts, status, display_status: status, track_status: status, confirmed: false, alert: false,
  pass_no: pass, health_score: health, primary_fault: fault, faults: fault === 'none' ? [] : [fault], flags: [], explanation: null,
  location: { track_section: 'S05', pos_m: 0.6, defect_bin: 30, chainage_km: 12.6, landmark: 'x', lat: null, lon: null },
  parameters: { temperature: { value_c: 27, status: 'normal', delta_c: 0, effect: 'neutral', thermal_strain_ue: 0 },
    vibration: { rms_g: 0.2, peak_g: 0.6, kurtosis: 3, crest: 3, speed_cms: 38, z_score: 0, baseline_mean: 0.2, baseline_std: 0.02, status: 'normal' },
    stress: { load_mpa: 0, thermal_mpa: 0, total_mpa: 0, buckling_risk: 0, status: 'normal', effect: 'load only' } },
} as unknown as StatusRecord)

describe('heldRecord', () => {
  it('keeps the worst reading of the recent passes, not the latest one', () => {
    const list = [rec(1, 1, 'normal', 90), rec(1, 2, 'threat', 35), rec(1, 3, 'normal', 88), rec(2, 10, 'normal', 89)]
    const h = heldRecord(list)!
    expect(h.status).toBe('threat')
    expect(h.health_score).toBe(35)
  })
  it('lets go once the bad pass is older than the hold window', () => {
    const list = [rec(1, 2, 'threat', 35), rec(2, 10, 'normal', 89), rec(3, 20, 'normal', 87)]
    expect(heldRecord(list)!.status).toBe('threat')                        // still inside the 3-pass hold
    expect(heldRecord([...list, rec(4, 30, 'normal', 88)])!.status).toBe('normal')   // 3 clean passes -> back to normal
  })
  it('ignores sensor errors', () => {
    const bad = { ...rec(2, 11, 'sensor_error', 0), parameters: null } as unknown as StatusRecord
    expect(heldRecord([rec(2, 10, 'normal', 89), bad])!.status).toBe('normal')
  })
})

describe('sectionExplanation', () => {
  it('uses an explanation for the same status and fault, whichever reading raised it', () => {
    const e1: Explanation = { cause: 'crack', solution: 'fix' }
    const e2: Explanation = { cause: 'wear' }
    const alert = (id: string, status: TrackStatus, fault: string, explanation: Explanation | null) =>
      ({ id, ts: 1, section: 'S05', bin: 30, pass_no: 1, status, confirmed: true, primary_fault: fault, record: rec(1, 1, status, 40), explanation }) as AlertItem
    const s = { ...getState(), alerts: [alert('a', 'threat', 'rail_crack', null), alert('b', 'suspicious', 'rail_wear', e2), alert('c', 'threat', 'rail_crack', e1)] } as State
    expect(sectionExplanation(s, 'S05', 'threat', 'rail_crack')).toBe(e1)
    expect(sectionExplanation(s, 'S05', 'suspicious', 'rail_wear')).toBe(e2)
    expect(sectionExplanation(s, 'S05', 'normal', 'none')).toBeNull()
  })
})

describe('demo feed: displayed status is stable', () => {
  it('never drops within a pass, and only drops after 3 clean passes', () => {
    const feed = new DemoFeed(5)
    const series: Record<string, StatusRecord[]> = {}
    const R: Record<string, number> = { normal: 0, suspicious: 1, threat: 2 }
    let rawDropsInPass = 0, heldDropsInPass = 0, earlyDrops = 0
    const lastRaw: Record<string, StatusRecord> = {}, last: Record<string, { st: string; pass: number }> = {}
    const worstPass: Record<string, Record<number, number>> = {}
    for (let i = 0; i < 4000; i++) {
      for (const m of feed.tick(0.1)) {
        if (m.type === 'explanation') continue
        const r = m as StatusRecord
        const id = r.location.track_section
        ;(series[id] ??= []).push(r)
        if (r.status === 'sensor_error' || r.pass_no == null) continue
        const pass = r.pass_no
        const wp = (worstPass[id] ??= {})
        wp[pass] = Math.max(wp[pass] ?? 0, R[r.status])
        const pr = lastRaw[id]
        if (pr && pr.pass_no === pass && R[r.status] < R[pr.status]) rawDropsInPass++
        lastRaw[id] = r
        const st = sectionRows({ ...getState(), series, latest: {}, defects: feed.defectList() } as State).find((x) => x.id === id)!.status!
        const p = last[id]
        if (p && R[st] < R[p.st]) {
          if (p.pass === pass) heldDropsInPass++
          // a drop is only allowed once the last 3 passes (this one included) were all below the old level
          const recent = [pass, pass - 1, pass - 2].map((k) => wp[k] ?? 0)
          if (recent.some((v) => v >= R[p.st])) earlyDrops++
        }
        last[id] = { st, pass }
      }
    }
    expect(rawDropsInPass).toBeGreaterThan(20)   // the raw readings do flicker inside a pass (the original problem)
    expect(heldDropsInPass).toBe(0)
    expect(earlyDrops).toBe(0)
  })
})

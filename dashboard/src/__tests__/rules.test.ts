// rules.ts must use the SAME thresholds as track-health/config.py (parsed here) and give the same
// answers on the boundary cases from track-health/tests/test_thresholds.py.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CFG, FAULT_PRIORITY, evaluate, stress, stressStatus, tempStatus, thermal, vibStatus, type Baseline, type Reading } from '../rules'

// vitest runs from the dashboard folder; track-health sits next to it
const TH = (p: string) => resolve(process.cwd(), '../track-health', p)
const py = readFileSync(TH('config.py'), 'utf-8')

function pyConstants(src: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const line of src.split(/\r?\n/)) {
    // tuple form: W_VIB, W_STRESS, W_TEMP = 0.45, 0.30, 0.25
    const t = /^([A-Z][A-Z0-9_]*(?:\s*,\s*[A-Z][A-Z0-9_]*)+)\s*=\s*([-0-9.e,\s]+?)\s*(#.*)?$/i.exec(line)
    if (t) {
      const names = t[1].split(',').map((x) => x.trim())
      const vals = t[2].split(',').map((x) => Number(x.trim()))
      names.forEach((n, i) => { out[n] = vals[i] })
      continue
    }
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*([^#]+?)\s*(#.*)?$/.exec(line)
    if (!m) continue
    const v = m[2].trim()
    if (/^[-+]?[0-9.]+(e[-+]?\d+)?$/i.test(v)) out[m[1]] = Number(v)
    else if (v in out) out[m[1]] = out[v]
  }
  return out
}

describe('CFG mirrors config.py', () => {
  const PY = pyConstants(py)
  it.each(Object.keys(CFG))('%s', (k) => {
    expect(PY[k], `${k} missing in config.py`).toBeDefined()
    expect(CFG[k as keyof typeof CFG]).toBeCloseTo(PY[k], 12)
  })
  it('FAULT_PRIORITY', () => {
    const m = /FAULT_PRIORITY\s*=\s*\[([^\]]*)\]/.exec(py)!
    expect(FAULT_PRIORITY).toEqual([...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]))
  })
})

describe('boundaries (same cases as tests/test_thresholds.py)', () => {
  it.each([[34.9, 'normal'], [35, 'suspicious'], [64.9, 'suspicious'], [65, 'threat'], [86, 'threat']] as const)(
    'temperature %s -> %s', (t, want) => expect(tempStatus(t)).toBe(want))
  it.each([[1.99, 'normal'], [2, 'suspicious'], [3, 'suspicious'], [3.01, 'threat']] as const)(
    'vibration z %s -> %s', (z, want) => expect(vibStatus(z)).toBe(want))
  it.each([[39.9, 'normal'], [40, 'suspicious'], [60, 'suspicious'], [60.1, 'threat']] as const)(
    'stress %s MPa -> %s', (s, want) => expect(stressStatus(s)).toBe(want))
})

// Same baseline the Python tests use for S05: mean 0.20 g, std 0.02 g.
const BASE: Baseline = () => ({ mean: 0.2, std: 0.02 })
const packet = (o: Partial<Reading> = {}): Reading => ({
  vib_rms_g: 0.2, vib_peak_g: 0.6, kurtosis: 3, lateral_x: 0, temp_c: 27, load_t: 0, speed_cms: 38, ...o,
})

describe('evaluate (same as rules.evaluate)', () => {
  it('sample packet: load stress ~46.1 MPa -> suspicious, vibration normal', () => {
    const p = JSON.parse(readFileSync(TH('sample_packet.json'), 'utf-8'))
    const ev = evaluate(p, p.track_section, BASE)
    expect(ev.parameters.stress.load_mpa).toBeCloseTo(46.1, 1)
    expect(ev.parameters.stress.status).toBe('suspicious')
    expect(ev.parameters.vibration.status).toBe('normal')
    expect(ev.status).toBe('suspicious')
  })
  it('sensor_check flag above 85 °C only', () => {
    expect(evaluate(packet({ temp_c: 86 }), 'S05', BASE).flags).toEqual(['sensor_check'])
    expect(evaluate(packet({ temp_c: 85 }), 'S05', BASE).flags).toEqual([])
  })
  it('thermal physics', () => {
    const t = thermal(37)
    expect(t.dT).toBe(10)
    expect(t.effect).toBe('thermal_expansion')
    expect(t.strainUe).toBeCloseTo(115)
    expect(t.stressMpa).toBeCloseTo(23)
    expect(thermal(17).effect).toBe('thermal_contraction')
    expect(stress(0, 87).buckling).toBe(1)
  })
  it('health score and caps', () => {
    expect(evaluate(packet(), 'S05', BASE).health_score).toBe(99)
    const sus = evaluate(packet({ vib_rms_g: 0.2 + 2.5 * 0.02 }), 'S05', BASE)
    expect(sus.status).toBe('suspicious')
    expect(sus.health_score).toBeLessThanOrEqual(70)
    const thr = evaluate(packet({ vib_rms_g: 0.2 + 3.5 * 0.02 }), 'S05', BASE)
    expect(thr.status).toBe('threat')
    expect(thr.health_score).toBeLessThanOrEqual(40)
  })
  it('crack vs wear', () => {
    const v = 0.2 + 2.5 * 0.02
    expect(evaluate(packet({ vib_rms_g: v, kurtosis: 5, vib_peak_g: v * 3 }), 'S05', BASE).primary_fault).toBe('rail_crack')
    expect(evaluate(packet({ vib_rms_g: v, kurtosis: 3, vib_peak_g: v * 7 }), 'S05', BASE).primary_fault).toBe('rail_crack')
    expect(evaluate(packet({ vib_rms_g: v, kurtosis: 3, vib_peak_g: v * 3 }), 'S05', BASE).primary_fault).toBe('rail_wear')
  })
  it('primary fault is the most severe', () => {
    const ev = evaluate(packet({ vib_rms_g: 0.25, load_t: 0.0135 }), 'S05', BASE)
    expect(ev.faults[0]).toBe('track_distortion')
    expect(ev.faults).toContain('rail_wear')
  })
})

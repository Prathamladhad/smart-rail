// TypeScript mirror of track-health/config.py + rules.py.
// Used by demo mode and the what-if page when the backend is offline.
// src/__tests__/rules.test.ts checks these numbers against config.py itself.
import type { Parameters, TrackStatus } from './types'

export const CFG = {
  TEMP_SUSPICIOUS_C: 35.0,
  TEMP_THREAT_C: 65.0,
  TEMP_SENSOR_CHECK_C: 85.0,
  T_NEUTRAL_C: 27.0,
  STEEL_ALPHA_PER_C: 11.5e-6,
  STEEL_E_MPA: 200000.0,
  Z_SUSPICIOUS: 2.0,
  Z_THREAT: 3.0,
  G_MS2: 9.81,
  RAIL_AREA_MM2: 2.0,
  STRESS_SUSPICIOUS_MPA: 40.0,
  STRESS_THREAT_MPA: 60.0,
  BUCKLE_LIMIT_MPA: 60.0,
  KURTOSIS_CRACK: 4.0,
  CREST_CRACK: 6.0,
  LATERAL_LIMIT_G: 0.1,
  BUCKLING_FAULT_RISK: 0.7,
  W_VIB: 0.45,
  W_STRESS: 0.3,
  W_TEMP: 0.25,
  VIB_SEV_Z: 4.0,
  TEMP_SEV_BASE_C: 25.0,
  TEMP_SEV_SPAN_C: 60.0,
  STRESS_SEV_MPA: 80.0,
  HEALTH_CAP_THREAT: 40,
  HEALTH_CAP_SUSPICIOUS: 70,
  BASE_CHAINAGE_KM: 12.0,
  MODEL_TO_REAL_KM_PER_M: 1.0,
  POS_BIN_M: 0.02,
} as const

export const FAULT_PRIORITY = ['rail_crack', 'buckling_risk', 'track_distortion', 'misalignment',
  'rail_wear', 'thermal_expansion', 'thermal_contraction', 'load_change']

export const RANK: Record<string, number> = { normal: 0, suspicious: 1, threat: 2, sensor_error: -1 }

export const worst = (...s: TrackStatus[]): TrackStatus =>
  s.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'normal' as TrackStatus)

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))

// susp_scale (crew feedback) only moves the SUSPICIOUS limits; threat limits never move.
export function tempStatus(t: number, s = 1): TrackStatus {
  if (t < Math.min(CFG.TEMP_SUSPICIOUS_C * s, CFG.TEMP_THREAT_C)) return 'normal'
  return t < CFG.TEMP_THREAT_C ? 'suspicious' : 'threat'
}
export function vibStatus(z: number, s = 1): TrackStatus {
  if (z < Math.min(CFG.Z_SUSPICIOUS * s, CFG.Z_THREAT)) return 'normal'
  return z <= CFG.Z_THREAT ? 'suspicious' : 'threat'
}
export function stressStatus(mpa: number, s = 1): TrackStatus {
  if (mpa < Math.min(CFG.STRESS_SUSPICIOUS_MPA * s, CFG.STRESS_THREAT_MPA)) return 'normal'
  return mpa <= CFG.STRESS_THREAT_MPA ? 'suspicious' : 'threat'
}

export function thermal(tempC: number) {
  const dT = tempC - CFG.T_NEUTRAL_C
  const effect = dT > 0 ? 'thermal_expansion' : dT < 0 ? 'thermal_contraction' : 'neutral'
  return { dT, effect, strainUe: CFG.STEEL_ALPHA_PER_C * dT * 1e6, stressMpa: CFG.STEEL_E_MPA * CFG.STEEL_ALPHA_PER_C * dT }
}

export function stress(loadT: number, tempC: number) {
  const load = (loadT * 1000 * CFG.G_MS2) / CFG.RAIL_AREA_MM2
  const th = thermal(tempC).stressMpa
  const total = load + Math.abs(th)
  return { load, thermal: th, total, buckling: clamp(Math.max(th, 0) / CFG.BUCKLE_LIMIT_MPA) }
}

export function healthScore(z: number, tempC: number, totalMpa: number, status: TrackStatus) {
  const v = clamp(z / CFG.VIB_SEV_Z)
  const t = clamp((tempC - CFG.TEMP_SEV_BASE_C) / CFG.TEMP_SEV_SPAN_C)
  const s = clamp(totalMpa / CFG.STRESS_SEV_MPA)
  let h = Math.round(100 - 100 * (CFG.W_VIB * v + CFG.W_STRESS * s + CFG.W_TEMP * t))
  if (status === 'threat') h = Math.min(h, CFG.HEALTH_CAP_THREAT)
  else if (status === 'suspicious') h = Math.min(h, CFG.HEALTH_CAP_SUSPICIOUS)
  return h
}

export interface Reading {
  temp_c: number; load_t: number; speed_cms: number; vib_rms_g: number; vib_peak_g: number
  kurtosis: number; lateral_x: number
}

/** Expected healthy vibration for a section/speed: {mean, std}. */
export type Baseline = (section: string, speed: number) => { mean: number; std: number }

export function evaluate(p: Reading, section: string, baseline: Baseline, suspScale = 1) {
  const th = thermal(p.temp_c)
  const tStat = tempStatus(p.temp_c, suspScale)
  const { mean, std } = baseline(section, p.speed_cms)
  const z = (p.vib_rms_g - mean) / std
  const vStat = vibStatus(z, suspScale)
  const crest = p.vib_rms_g > 0 ? p.vib_peak_g / p.vib_rms_g : 0
  const st = stress(p.load_t, p.temp_c)
  const sStat = stressStatus(st.total, suspScale)
  const status = worst(tStat, vStat, sStat)

  const faults = new Map<string, TrackStatus>()
  const add = (f: string, sev: TrackStatus) => {
    if (!faults.has(f) || RANK[sev] > RANK[faults.get(f)!]) faults.set(f, sev)
  }
  if (vStat !== 'normal') add(p.kurtosis > CFG.KURTOSIS_CRACK || crest > CFG.CREST_CRACK ? 'rail_crack' : 'rail_wear', vStat)
  if (Math.abs(p.lateral_x) > CFG.LATERAL_LIMIT_G) add('misalignment', 'suspicious')
  const thermalDriven = Math.abs(st.thermal) >= CFG.STRESS_SUSPICIOUS_MPA
  if ((tStat !== 'normal' || thermalDriven) && th.effect !== 'neutral') {
    const sev = tStat !== 'normal' ? tStat : sStat
    add(th.effect, sev !== 'normal' ? sev : 'suspicious')
    if (st.buckling > CFG.BUCKLING_FAULT_RISK) add('buckling_risk', worst(tStat, sStat, 'suspicious'))
  }
  if (sStat === 'suspicious') add('load_change', 'suspicious')
  else if (sStat === 'threat') add('track_distortion', 'threat')
  const sorted = [...faults.entries()].sort((a, b) =>
    RANK[b[1]] - RANK[a[1]] || FAULT_PRIORITY.indexOf(a[0]) - FAULT_PRIORITY.indexOf(b[0]))

  const r2 = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d
  const parameters: Parameters = {
    temperature: { value_c: p.temp_c, status: tStat, delta_c: r2(th.dT), effect: th.effect, thermal_strain_ue: r2(th.strainUe, 1) },
    vibration: {
      rms_g: p.vib_rms_g, peak_g: p.vib_peak_g, kurtosis: p.kurtosis, crest: r2(crest), speed_cms: p.speed_cms,
      z_score: r2(z), baseline_mean: r2(mean, 4), baseline_std: r2(std, 4), status: vStat,
    },
    stress: {
      load_mpa: r2(st.load), thermal_mpa: r2(st.thermal), total_mpa: r2(st.total), buckling_risk: r2(st.buckling, 3),
      status: sStat,
      effect: st.thermal > 0 ? 'compression: rail wants to expand' : st.thermal < 0 ? 'tension: rail wants to contract' : 'load only',
    },
  }
  return {
    status,
    health_score: healthScore(z, p.temp_c, st.total, status),
    parameters,
    faults: sorted.map(([f]) => f),
    primary_fault: sorted.length ? sorted[0][0] : 'none',
    flags: p.temp_c > CFG.TEMP_SENSOR_CHECK_C ? ['sensor_check'] : [],
  }
}

export const defectBin = (posM: number) => Math.floor(posM / CFG.POS_BIN_M + 0.5 + 1e-9)
export const chainageKm = (posM: number) =>
  Math.round((CFG.BASE_CHAINAGE_KM + posM * CFG.MODEL_TO_REAL_KM_PER_M) * 1000) / 1000

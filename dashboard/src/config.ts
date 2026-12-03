// Mirrors the demo values in track-health/config.py (SECTIONS, ROUTE_POINTS).
import type { Status } from './types'

export const API: string = (import.meta.env.VITE_API as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'
export const WS_URL = API.replace(/^http/, 'ws') + '/ws/live'

export const SECTIONS: Record<string, { landmark: string; start_m: number; end_m: number }> = {
  S01: { landmark: 'Yard approach', start_m: 0.0, end_m: 0.15 },
  S02: { landmark: 'Level crossing LC-14', start_m: 0.15, end_m: 0.3 },
  S03: { landmark: 'Open cutting (sun-exposed)', start_m: 0.3, end_m: 0.45 },
  S04: { landmark: 'Curve C3', start_m: 0.45, end_m: 0.6 },
  S05: { landmark: 'Girder bridge B21', start_m: 0.6, end_m: 0.75 },
  S06: { landmark: 'Culvert CV-7', start_m: 0.75, end_m: 0.9 },
  S07: { landmark: 'Station platform', start_m: 0.9, end_m: 1.05 },
  S08: { landmark: 'Home signal S8', start_m: 1.05, end_m: 1.2 },
}
export const SECTION_IDS = Object.keys(SECTIONS)
export const TRACK_LENGTH_M = 1.2

export const ROUTE_POINTS = [
  { pos_m: 0.0, lat: 12.31, lon: 76.61 },
  { pos_m: 0.6, lat: 12.316, lon: 76.616 },
  { pos_m: 1.2, lat: 12.325, lon: 76.619 },
]

export function sectionAt(posM: number): string {
  for (const [id, s] of Object.entries(SECTIONS)) if (posM >= s.start_m && posM < s.end_m) return id
  return 'S08'
}

export function routeLatLon(posM: number): [number, number] {
  const pts = ROUTE_POINTS
  if (posM <= pts[0].pos_m) return [pts[0].lat, pts[0].lon]
  for (let i = 1; i < pts.length; i++) {
    if (posM <= pts[i].pos_m) {
      const f = (posM - pts[i - 1].pos_m) / (pts[i].pos_m - pts[i - 1].pos_m)
      return [pts[i - 1].lat + f * (pts[i].lat - pts[i - 1].lat), pts[i - 1].lon + f * (pts[i].lon - pts[i - 1].lon)]
    }
  }
  const l = pts[pts.length - 1]
  return [l.lat, l.lon]
}

// Status colours + labels: always shown with an icon and text, never colour alone.
export const STATUS: Record<Status, { label: string; color: string; bg: string; ring: string }> = {
  normal: { label: 'Healthy', color: '#16a34a', bg: 'bg-green-500/15', ring: 'ring-green-500/50' },
  suspicious: { label: 'Suspicious', color: '#d97706', bg: 'bg-amber-500/15', ring: 'ring-amber-500/50' },
  threat: { label: 'Critical', color: '#dc2626', bg: 'bg-red-500/15', ring: 'ring-red-500/60' },
  sensor_error: { label: 'Sensor fault', color: '#94a3b8', bg: 'bg-gray-500/20', ring: 'ring-gray-400/50' },
}

export const FAULT_LABEL: Record<string, string> = {
  rail_crack: 'Rail crack', rail_wear: 'Rail wear', misalignment: 'Misalignment',
  thermal_expansion: 'Thermal expansion', thermal_contraction: 'Thermal contraction',
  buckling_risk: 'Buckling risk', load_change: 'Load change', track_distortion: 'Track distortion', none: 'None',
}
export const faultLabel = (f: string | null | undefined) => (f ? FAULT_LABEL[f] ?? f.replace(/_/g, ' ') : '-')

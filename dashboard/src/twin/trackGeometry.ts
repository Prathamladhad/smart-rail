// The model track as a stadium-shaped loop in the XZ plane. pos_m (0 .. 1.2 m) maps to arc length.
import { SECTIONS, TRACK_LENGTH_M } from '../config'

export const R = 6            // curve radius (world units)
export const LS = 14          // straight length
export const GAUGE = 0.75     // half distance between the two rails
export const RAIL_Y = 0.32
export const PERIMETER = 2 * LS + 2 * Math.PI * R

export interface PathPoint { x: number; z: number; yaw: number }

/** Point on the loop at arc length s (0..PERIMETER), with the heading (yaw) of the track there. */
export function atArc(s: number): PathPoint {
  let u = ((s % PERIMETER) + PERIMETER) % PERIMETER
  const half = Math.PI * R
  if (u < LS) return { x: -LS / 2 + u, z: R, yaw: 0 }                                   // bottom straight, +x
  u -= LS
  if (u < half) {                                                                       // right curve
    const th = Math.PI / 2 - u / R
    return { x: LS / 2 + R * Math.cos(th), z: R * Math.sin(th), yaw: Math.PI / 2 - th }
  }
  u -= half
  if (u < LS) return { x: LS / 2 - u, z: -R, yaw: Math.PI }                             // top straight, -x
  u -= LS
  const th = -Math.PI / 2 - u / R                                                       // left curve
  return { x: -LS / 2 + R * Math.cos(th), z: R * Math.sin(th), yaw: Math.PI / 2 - th }
}

export const arcOfPos = (posM: number) => (posM / TRACK_LENGTH_M) * PERIMETER
export const atPos = (posM: number) => atArc(arcOfPos(posM))

/** Point offset sideways from the centre line (positive = left of travel direction). */
export function offset(p: PathPoint, d: number): [number, number] {
  // heading vector (cos yaw, -sin yaw) in XZ; left normal = (-sin yaw, -cos yaw)
  return [p.x - Math.sin(p.yaw) * d, p.z - Math.cos(p.yaw) * d]
}

export function sectionArc(id: string): [number, number] {
  const s = SECTIONS[id]
  return [arcOfPos(s.start_m), arcOfPos(s.end_m)]
}

/** Camera position/target looking at a section from outside the loop. */
export function sectionView(id: string): { pos: [number, number, number]; target: [number, number, number] } {
  const [a, b] = sectionArc(id)
  const m = atArc((a + b) / 2)
  const len = Math.hypot(m.x, m.z) || 1
  const out = [m.x / len, m.z / len]
  return { pos: [m.x + out[0] * 7, 5.5, m.z + out[1] * 7], target: [m.x, 0.3, m.z] }
}

// Display rule, enforced again in the dashboard (the backend enforces it first, in display.py).
//   normal / sensor_error -> nothing
//   suspicious            -> cause + sources ONLY (never solution, alert, tools, steps or cost)
//   threat                -> everything
import type { Explanation, Status } from '../types'

export const SUSPICIOUS_KEYS = ['cause', 'sources'] as const

export function displayExplanation(status: Status | null | undefined, e: Explanation | null | undefined): Explanation | null {
  if (!e) return null
  if (status === 'suspicious') return { cause: e.cause ?? null, sources: e.sources ?? [] }
  if (status === 'threat') return e
  return null
}

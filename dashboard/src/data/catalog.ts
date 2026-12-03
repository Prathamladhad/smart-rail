// Repair catalog bundled with the dashboard (a copy of track-health/rag/repair_catalog.json; a test checks
// the copy is identical). Live mode fetches GET /repair_catalog instead.
import raw from './repair_catalog.json'
import type { CatalogEntry, Range } from '../types'

export type Catalog = Record<string, CatalogEntry> & { _note?: string }
export const BUNDLED_CATALOG = raw as unknown as Catalog
export const CATALOG_NOTE: string = (raw as { _note?: string })._note ?? 'DEMO ESTIMATES'

export function catalogEntry(cat: Catalog, fault: string): CatalogEntry {
  const e = cat[fault] as CatalogEntry | undefined
  return e && Array.isArray(e.tools) ? e : (cat['track_distortion'] as CatalogEntry)
}

/** Same as display.cost_range in the backend: health 20-40 -> lower half, < 20 -> upper half. Always a range. */
export function costRange(cost: Range, health: number | null | undefined): Range {
  const mid = Math.round((cost.min + cost.max) / 2 / 100) * 100
  return health != null && health < 20
    ? { min: mid, max: cost.max, currency: 'INR', basis: 'health < 20: upper half of the estimate' }
    : { min: cost.min, max: mid, currency: 'INR', basis: 'health 20-40: lower half of the estimate' }
}

export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
export const inrRange = (r: Range | undefined) => (r ? `${inr(r.min)} – ${inr(r.max)}` : '-')

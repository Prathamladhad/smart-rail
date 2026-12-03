import { Icon } from './icons'

function flatten(o: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  } else out[prefix] = Array.isArray(o) ? o.join('; ') : o
  return out
}

export function toCSV(rows: unknown[]): string {
  const flat = rows.map((r) => flatten(r))
  const cols = [...new Set(flat.flatMap((r) => Object.keys(r)))]
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.join(','), ...flat.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Download the current view's data as CSV and JSON. */
export function ExportButtons({ name, rows }: { name: string; rows: () => unknown[] }) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return (
    <div className="inline-flex gap-1.5 print:hidden">
      <button className="btn" onClick={() => download(`${name}-${stamp}.csv`, toCSV(rows()), 'text/csv')}>
        <Icon name="download" size={13} /> CSV
      </button>
      <button className="btn" onClick={() => download(`${name}-${stamp}.json`, JSON.stringify(rows(), null, 2), 'application/json')}>
        <Icon name="download" size={13} /> JSON
      </button>
    </div>
  )
}

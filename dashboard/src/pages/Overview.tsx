import { lazy, Suspense } from 'react'
import { AlertsFeed } from '../components/AlertsFeed'
import { ExportButtons } from '../components/ExportButtons'
import { SectionCards } from '../components/SectionCards'
import { sectionRows } from '../data/selectors'
import { getState } from '../data/store'

const Twin3D = lazy(() => import('../twin/Twin3D'))

export default function Overview() {
  return (
    <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-h-0 flex-col gap-3">
        <div className="h-[46vh] min-h-[300px]">
          <Suspense fallback={<div className="flex h-full items-center justify-center rounded-lg border border-slate-800 text-sm text-slate-500">Loading 3D twin…</div>}>
            <Twin3D />
          </Suspense>
        </div>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-300">Sections (highest risk first)</h2>
          <ExportButtons name="sections" rows={() => sectionRows(getState()).map(({ spark: _s, rec, ...r }) => ({ ...r, record: rec }))} />
        </div>
        <SectionCards />
      </div>
      <aside className="min-h-[320px] rounded-lg border border-slate-800 bg-slate-900 p-3 lg:max-h-[calc(100vh-110px)] lg:sticky lg:top-2">
        <AlertsFeed />
      </aside>
    </div>
  )
}

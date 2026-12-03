import { MotionConfig } from 'framer-motion'
import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react'
import { Header } from './components/Header'
import { ReplayBar } from './components/ReplayBar'
import { SectionPanel } from './components/SectionPanel'
import { Toast } from './components/Toast'
import { Icon, type IconName } from './components/icons'
import { installAlarms } from './data/alarms'
import { useStore } from './data/store'
import { useLive } from './data/useLive'
import Overview from './pages/Overview'

const Analytics = lazy(() => import('./pages/Analytics'))
const MapPage = lazy(() => import('./pages/MapPage'))
const Planner = lazy(() => import('./pages/Planner'))
const WhatIf = lazy(() => import('./pages/WhatIf'))
const Replay = lazy(() => import('./pages/Replay'))

const PAGES = [
  { id: 'overview', label: 'Overview', icon: 'layers', el: <Overview /> },
  { id: 'analytics', label: 'Analytics', icon: 'wave', el: <Analytics /> },
  { id: 'map', label: 'Map', icon: 'pin', el: <MapPage /> },
  { id: 'planner', label: 'Planner', icon: 'wrench', el: <Planner /> },
  { id: 'whatif', label: 'What-if', icon: 'thermo', el: <WhatIf /> },
  { id: 'replay', label: 'Replay', icon: 'play', el: <Replay /> },
] as const satisfies readonly { id: string; label: string; icon: IconName; el: ReactElement }[]
type PageId = (typeof PAGES)[number]['id']

const fromHash = (): PageId => {
  const h = window.location.hash.replace('#/', '').replace('#', '')
  return (PAGES.find((p) => p.id === h)?.id ?? 'overview') as PageId
}

export default function App() {
  useLive()
  useEffect(() => installAlarms(), [])
  const [page, setPage] = useState<PageId>(fromHash)
  useEffect(() => {
    const on = () => setPage(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const alerts = useStore((s) => s.alerts.filter((a) => a.status === 'threat').length)
  const current = PAGES.find((p) => p.id === page)!

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col bg-[#eef2f7] text-slate-100">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-slate-100 focus:px-3 focus:py-1 focus:text-slate-900">Skip to content</a>
        <Header />
        <ReplayBar />
        <nav className="topbar flex gap-1 overflow-x-auto border-b border-slate-800 bg-slate-950 px-4 print:hidden" aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p.id} href={`#/${p.id}`} aria-current={page === p.id ? 'page' : undefined}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors ${page === p.id ? 'border-sky-400 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-100'}`}>
              <Icon name={p.icon} size={14} /> {p.label}
              {p.id === 'overview' && alerts > 0 && (
                <span className="rounded bg-red-500 px-1.5 text-[10px] font-semibold text-white" aria-label={`${alerts} critical alerts`}>{alerts}</span>
              )}
            </a>
          ))}
        </nav>
        <main id="main" className="flex min-h-0 flex-1 flex-col">
          <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading {current.label}…</div>}>
            {current.el}
          </Suspense>
        </main>
        <SectionPanel />
        <Toast />
      </div>
    </MotionConfig>
  )
}

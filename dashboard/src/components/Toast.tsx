import { AnimatePresence, motion } from 'framer-motion'
import { useEffect } from 'react'
import { setState, useStore } from '../data/store'

export function Toast() {
  const t = useStore((s) => s.toast)
  useEffect(() => {
    if (!t) return
    const id = setTimeout(() => setState({ toast: null }), 3500)
    return () => clearTimeout(id)
  }, [t])
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[2000] print:hidden" aria-live="polite">
      <AnimatePresence>
        {t && (
          <motion.div key={t.at} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
            className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-900 shadow-xl">{t.text}</motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

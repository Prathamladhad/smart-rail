import { animate, useReducedMotion } from 'framer-motion'
import { useEffect, useRef } from 'react'

/** Counts smoothly to the new value (writes to the DOM directly; no React state per frame). */
export function AnimatedNumber({ value, digits = 0, suffix = '' }: { value: number | null; digits?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef<number>(value ?? 0)
  const reduce = useReducedMotion()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (value == null) { el.textContent = '–'; return }
    if (reduce) { el.textContent = value.toFixed(digits) + suffix; prev.current = value; return }
    const ctl = animate(prev.current, value, {
      duration: 0.6, ease: 'easeOut', onUpdate: (v) => { el.textContent = v.toFixed(digits) + suffix },
    })
    prev.current = value
    return () => ctl.stop()
  }, [value, digits, suffix, reduce])
  return <span ref={ref} className="tabular-nums">{value == null ? '–' : value.toFixed(digits) + suffix}</span>
}

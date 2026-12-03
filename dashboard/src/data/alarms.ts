// What happens on a NEW Critical alert: short alarm (unless muted), a browser notification
// (permission asked once), and the section flashes in the 3D twin.
import { faultLabel } from '../config'
import { getState, onCritical, setState, type AlertItem } from './store'

let ctx: AudioContext | null = null
let lastBeep = 0

export function playAlarm() {
  if (getState().muted || Date.now() - lastBeep < 3000) return
  lastBeep = Date.now()
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    const t = ctx.currentTime
    for (let i = 0; i < 3; i++) {                      // three short two-tone beeps
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'square'
      o.frequency.setValueAtTime(i % 2 ? 660 : 880, t + i * 0.22)
      g.gain.setValueAtTime(0.0001, t + i * 0.22)
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.22 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.22 + 0.18)
      o.connect(g).connect(ctx.destination)
      o.start(t + i * 0.22)
      o.stop(t + i * 0.22 + 0.2)
    }
  } catch { /* audio is optional */ }
}

const ASKED_KEY = 'smartrail.notify.asked'

export function askNotificationPermissionOnce() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  if (localStorage.getItem(ASKED_KEY)) return
  localStorage.setItem(ASKED_KEY, '1')
  Notification.requestPermission().catch(() => {})
}

function notify(a: AlertItem) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const loc = a.record.location
  try {
    new Notification(`CRITICAL: ${faultLabel(a.primary_fault)} – ${a.section}`, {
      body: `${loc.landmark ?? ''}, km ${loc.chainage_km ?? '-'}`, tag: a.id,
    })
  } catch { /* some browsers only allow notifications from a service worker */ }
}

let installed = false
export function installAlarms() {
  if (installed) return
  installed = true
  onCritical((a) => {
    playAlarm()
    askNotificationPermissionOnce()
    notify(a)
    setState({ flash: { section: a.section, until: Date.now() + 4000 } })
  })
}

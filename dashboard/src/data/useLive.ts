// Live connection: WebSocket /ws/live with auto-reconnect (exponential backoff).
// If the backend is offline the dashboard switches to DEMO MODE automatically, and back to live when it returns.
// The header toggle can force demo mode.
import { useEffect } from 'react'
import { WS_URL } from '../config'
import type { Defect, ExplanationMessage, SectionInfo, StatusRecord } from '../types'
import { getJSON } from './api'
import type { Catalog } from './catalog'
import { DemoFeed } from './mock'
import { getState, ingest, resetData, setState, useStore, type Want } from './store'

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 30000]
const CONNECT_TIMEOUT_MS = 2500
const POLL_MS = 3000

class LiveController {
  private ws: WebSocket | null = null
  private attempt = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private demo: DemoFeed | null = null
  private started = false

  start() {
    if (this.started) return
    this.started = true
    if (getState().want === 'demo') this.startDemo('Demo mode selected')
    else this.connect()
  }

  stop() {
    this.started = false
    this.closeWs()
    this.stopDemo()
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
  }

  setWant(want: Want) {
    if (getState().want === want) return
    setState({ want })
    if (want === 'demo') {
      this.closeWs()
      if (this.retry) clearTimeout(this.retry)
      this.startDemo('Demo mode selected')
    } else {
      this.attempt = 0
      this.connect()
    }
  }

  /** Leave replay and go back to the live/demo feed. */
  resume() {
    resetData()
    setState({ mode: 'demo' })
    if (getState().want === 'demo') this.startDemo('Demo mode selected')
    else { this.attempt = 0; this.connect() }
  }

  /** Pause all feeds (used by replay). */
  pauseFeeds() {
    this.closeWs()
    this.stopDemo()
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
  }

  private connect() {
    this.closeWs()
    let opened = false
    let ws: WebSocket
    try {
      ws = new WebSocket(WS_URL)
    } catch (e) {
      this.offline(`WebSocket failed: ${(e as Error).message}`)
      return
    }
    this.ws = ws
    const timeout = setTimeout(() => { if (!opened) ws.close() }, CONNECT_TIMEOUT_MS)
    ws.onopen = () => {
      opened = true
      clearTimeout(timeout)
      this.attempt = 0
      this.stopDemo()
      if (getState().mode !== 'live') resetData()
      setState({ mode: 'live', connected: true, offlineReason: null })
      this.startPolling()
      ws.send('hello')
    }
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as StatusRecord | ExplanationMessage
        if (msg && typeof msg === 'object' && 'timestamp' in msg) ingest(msg)
      } catch { /* ignore malformed frames */ }
    }
    ws.onclose = () => {
      clearTimeout(timeout)
      if (this.ws !== ws) return
      this.ws = null
      this.stopPolling()
      this.offline(opened ? 'Connection to the backend was lost' : 'Backend offline')
    }
    ws.onerror = () => { /* onclose follows */ }
  }

  private offline(reason: string) {
    setState({ connected: false, offlineReason: reason })
    if (!this.started) return
    if (getState().want === 'live') {
      if (!this.demo) this.startDemo(`${reason}: showing demo data`)
      const wait = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]
      this.attempt += 1
      if (this.retry) clearTimeout(this.retry)
      this.retry = setTimeout(() => this.connect(), wait)
    }
  }

  private startDemo(reason: string) {
    if (this.demo) return
    resetData()
    setState({ mode: 'demo', offlineReason: reason })
    this.demo = new DemoFeed(Date.now() % 100000)
    this.demo.start(ingest, (defects) => setState({ defects }))
  }

  private stopDemo() {
    this.demo?.stop()
    this.demo = null
  }

  private closeWs() {
    const ws = this.ws
    this.ws = null
    this.stopPolling()
    if (ws) { ws.onclose = null; ws.close() }
    setState({ connected: false })
  }

  private startPolling() {
    this.stopPolling()
    const pull = async () => {
      try {
        const [defects, sections] = await Promise.all([
          getJSON<Defect[]>('/defects'), getJSON<Record<string, SectionInfo>>('/sections'),
        ])
        if (getState().mode === 'live') setState({ defects, sections })
      } catch { /* the WebSocket handles offline */ }
    }
    pull()
    getJSON<Catalog>('/repair_catalog').then((catalog) => setState({ catalog })).catch(() => {})
    this.poll = setInterval(pull, POLL_MS)
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
  }
}

export const live = new LiveController()

/** Start the live/demo feed (call once, in App). */
export function useLive() {
  useEffect(() => {
    live.start()
    return () => live.stop()
  }, [])
}

/** Read the connection state (any component). */
export function useConnection() {
  const mode = useStore((s) => s.mode)
  const connected = useStore((s) => s.connected)
  const want = useStore((s) => s.want)
  const offlineReason = useStore((s) => s.offlineReason)
  return { mode, connected, want, offlineReason, setWant: (w: Want) => live.setWant(w) }
}

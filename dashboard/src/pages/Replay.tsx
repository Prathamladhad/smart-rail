import { useState } from 'react'
import { Icon } from '../components/icons'
import { SECTION_IDS } from '../config'
import { getJSON } from '../data/api'
import { startReplay, useReplay } from '../data/replay'
import { allRecords, getState, toast, useStore } from '../data/store'
import type { StatusRecord } from '../types'

export default function Replay() {
  const mode = useStore((s) => s.mode)
  const r = useReplay()
  const [minutes, setMinutes] = useState(30)
  const [section, setSection] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setBusy(true)
    try {
      let recs: StatusRecord[]
      if (getState().mode === 'live') {
        const q = new URLSearchParams({ minutes: String(minutes), limit: '20000', ...(section ? { section } : {}) })
        recs = (await getJSON<{ records: StatusRecord[] }>(`/history?${q}`, 15000)).records
      } else {
        recs = allRecords().filter((x) => !section || x.location.track_section === section)
      }
      if (!startReplay(recs)) toast('Nothing to replay yet')
      else toast(`Replaying ${recs.length} readings – open Overview to watch the 3D twin`)
    } catch (e) {
      toast(`Could not load history: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-3 p-3">
      <h1 className="text-lg font-bold">Replay</h1>
      <p className="text-sm text-slate-400">
        Plays recorded readings back through the whole dashboard: the 3D cart, the section cards and charts and the alerts feed
        replay together. Use the replay bar at the top (play/pause, 1x/5x/20x, time scrubber) from any page.
      </p>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3">
        {mode === 'live' || (r.active && mode === 'replay') ? (
          <label className="text-sm">Last
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="ml-2 rounded-md bg-slate-800 p-1.5 ring-1 ring-slate-700">
              {[5, 15, 30, 60, 180, 1440].map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}
            </select>
            <span className="ml-1 text-[11px] text-slate-500">(GET /history; ends at the newest record)</span>
          </label>
        ) : <p className="text-sm text-slate-400">Demo mode: replays the readings currently in memory.</p>}
        <label className="text-sm">Section
          <select value={section} onChange={(e) => setSection(e.target.value)} className="ml-2 rounded-md bg-slate-800 p-1.5 ring-1 ring-slate-700">
            <option value="">all</option>
            {SECTION_IDS.map((id) => <option key={id}>{id}</option>)}
          </select>
        </label>
        <button className="btn btn-primary" onClick={load} disabled={busy || r.active}><Icon name="play" size={13} /> {busy ? 'Loading…' : 'Start replay'}</button>
      </div>
      {r.active && <p className="text-sm text-sky-300">A replay is running ({r.count} readings). Use the bar at the top, or "Exit replay" to go back to {getState().want === 'demo' ? 'demo' : 'live'} data.</p>}
    </div>
  )
}

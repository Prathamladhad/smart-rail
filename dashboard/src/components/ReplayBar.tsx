import { pause, play, seek, setSpeed, stopReplay, useReplay } from '../data/replay'
import { Icon } from './icons'

/** Shown on every page while a replay is running, so the 3D twin, charts and alerts can be watched together. */
export function ReplayBar() {
  const r = useReplay()
  if (!r.active) return null
  const fmt = (t: number) => new Date(t * 1000).toLocaleTimeString()
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-sky-800 bg-sky-950/60 px-4 py-1.5 text-xs print:hidden" role="region" aria-label="Replay controls">
      <span className="font-bold text-sky-200">REPLAY</span>
      <button className="btn" onClick={() => (r.playing ? pause() : play())} aria-label={r.playing ? 'Pause' : 'Play'}>
        <Icon name={r.playing ? 'pause' : 'play'} size={13} /> {r.playing ? 'Pause' : 'Play'}
      </button>
      <div className="inline-flex overflow-hidden rounded-md ring-1 ring-slate-700" role="group" aria-label="Replay speed">
        {([1, 5, 20] as const).map((s) => (
          <button key={s} onClick={() => setSpeed(s)} aria-pressed={r.speed === s}
            className={`px-2 py-0.5 font-semibold ${r.speed === s ? 'bg-slate-700 text-slate-100' : 'text-slate-300'}`}>{s}x</button>
        ))}
      </div>
      <span className="tabular-nums text-slate-300">{fmt(r.vt)}</span>
      <input type="range" min={r.t0} max={r.t1} step={0.1} value={r.vt} onChange={(e) => seek(Number(e.target.value))}
        className="min-w-[200px] flex-1 accent-sky-400" aria-label="Replay time" />
      <span className="tabular-nums text-slate-400">{fmt(r.t1)} · {r.count} readings</span>
      <button className="btn" onClick={stopReplay}><Icon name="close" size={13} /> Exit replay</button>
    </div>
  )
}

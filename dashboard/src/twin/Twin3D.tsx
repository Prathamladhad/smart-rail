// 3D digital twin (lazy-loaded). Everything animated reads plain refs inside useFrame:
// no React state changes per frame. Sleepers are one InstancedMesh.
import { CameraControls } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react'
import * as THREE from 'three'
import { SECTIONS, SECTION_IDS, STATUS, TRACK_LENGTH_M as TRACK_LENGTH, faultLabel } from '../config'
import { STATUS_ICON } from '../components/StatusBadge'
import { Icon } from '../components/icons'
import { sectionRows } from '../data/selectors'
import { cart, getState, setState, subscribe, useStore, type Layer } from '../data/store'
import type { Defect, TrackStatus } from '../types'
import { GAUGE, PERIMETER, RAIL_Y, atArc, atPos, offset, sectionArc, sectionView } from './trackGeometry'

type Controls = ComponentRef<typeof CameraControls>
interface SecVis { status: TrackStatus | null; temp: number; z: number; total: number; health: number | null }

const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const HOME = { pos: [0, 17, 23] as const, target: [0, 0, 0] as const }
const COLD = new THREE.Color('#2563eb'), HOT = new THREE.Color('#dc2626'), MID = new THREE.Color('#d97706')
const STATUS_COLOR = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, new THREE.Color(v.color)])) as Record<string, THREE.Color>
const NO_DATA = new THREE.Color('#94a3b8')
const STEEL = new THREE.Color('#8b97a6')

function tempColor(t: number, out: THREE.Color) {
  const f = Math.max(0, Math.min(1, (t - 20) / 50))           // 20 °C blue -> 45 yellow -> 70 red
  return f < 0.5 ? out.copy(COLD).lerp(MID, f * 2) : out.copy(MID).lerp(HOT, (f - 0.5) * 2)
}

/** Section visuals derived from the store, kept in a ref (updated at the 4 Hz flush, read every frame). */
function useSectionVis() {
  const ref = useRef<Record<string, SecVis>>({})
  useEffect(() => {
    const update = () => {
      const out: Record<string, SecVis> = {}
      // same held status/values as the section cards (worst reading of the last passes + open defects)
      for (const row of sectionRows(getState())) {
        const p = row.rec?.parameters
        out[row.id] = {
          status: row.status, temp: p?.temperature.value_c ?? 27, z: p?.vibration.z_score ?? 0,
          total: p?.stress.total_mpa ?? 0, health: row.health,
        }
      }
      ref.current = out
    }
    update()
    return subscribe(update)
  }, [])
  return ref
}

export default function Twin3D() {
  const controls = useRef<Controls>(null)
  const vis = useSectionVis()
  const layers = useStore((s) => s.layers)
  const selected = useStore((s) => s.selected)
  const [hovered, setHovered] = useState<string | null>(null)
  const labelEls = useRef<Record<string, HTMLElement>>({})
  const [touring, setTouring] = useState(false)
  const tourId = useRef(0)
  const reduce = useMemo(reduceMotion, [])

  const fly = (id: string) => {
    const v = sectionView(id)
    controls.current?.setLookAt(...v.pos, ...v.target, !reduce)
  }
  const reset = () => { tourId.current++; setTouring(false); controls.current?.setLookAt(...HOME.pos, ...HOME.target, !reduce) }
  const tour = async () => {
    const my = ++tourId.current
    setTouring(true)
    for (const id of SECTION_IDS) {
      if (tourId.current !== my) return
      const v = sectionView(id)
      await controls.current?.setLookAt(...v.pos, ...v.target, !reduce)
      await new Promise((r) => setTimeout(r, 1600))
    }
    if (tourId.current === my) { setTouring(false); controls.current?.setLookAt(...HOME.pos, ...HOME.target, !reduce) }
  }
  useEffect(() => { if (selected) fly(selected) }, [selected])  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg border border-slate-800 bg-[#eef2f7]">
      <Canvas dpr={[1, 1.75]} camera={{ position: [...HOME.pos], fov: 45 }} gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={() => setHovered(null)} aria-label="3D digital twin of the track">
        <color attach="background" args={['#eef2f7']} />
        <fog attach="fog" args={['#eef2f7', 32, 75]} />
        <hemisphereLight args={['#ffffff', '#b6c2d0', 1.1]} />
        <directionalLight position={[10, 22, 12]} intensity={1.2} />
        <Ground />
        <Ballast />
        <Sleepers />
        {SECTION_IDS.map((id) => (
          <SectionRails key={id} id={id} vis={vis} reduce={reduce}
            onHover={(h) => setHovered((cur) => (h ? id : cur === id ? null : cur))}
            onClick={() => { setState({ selected: id }); fly(id) }} />
        ))}
        <LabelProjector els={labelEls} />
        <Cart reduce={reduce} />
        {layers.defects && <Defects reduce={reduce} />}
        <CameraControls ref={controls} makeDefault minDistance={4} maxDistance={60} maxPolarAngle={Math.PI / 2.15}
          onStart={() => { if (touring) { tourId.current++; setTouring(false) } }} />
      </Canvas>

      {/* labels + hover card: plain DOM positioned from the 3D scene every frame (see LabelProjector) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {SECTION_IDS.map((id) => (
          <div key={id} ref={labelRef(labelEls, id)} className="absolute left-0 top-0 invisible rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 whitespace-nowrap">{id}</div>
        ))}
        {hovered && <div ref={labelRef(labelEls, `tip:${hovered}`)} className="absolute left-0 top-0 invisible"><HoverTip id={hovered} /></div>}
      </div>

      <div className="absolute left-2 top-2 flex flex-wrap gap-1" role="group" aria-label="3D layers">
        {(['temperature', 'vibration', 'stress', 'defects'] as Layer[]).map((l) => (
          <button key={l} onClick={() => setState({ layers: { ...getState().layers, [l]: !layers[l] } })} aria-pressed={layers[l]}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold ring-1 backdrop-blur ${layers[l] ? 'bg-sky-500/30 text-sky-100 ring-sky-400/60' : 'bg-slate-900 text-slate-400 ring-slate-700'}`}>
            {l[0].toUpperCase() + l.slice(1)}
          </button>
        ))}
      </div>
      <div className="absolute right-2 top-2 flex gap-1">
        <button className="btn" onClick={reset}><Icon name="reset" size={13} /> Reset view</button>
        <button className="btn" onClick={() => (touring ? reset() : tour())} aria-pressed={touring}><Icon name="tour" size={13} /> {touring ? 'Stop tour' : 'Tour'}</button>
      </div>
      <div className="absolute bottom-2 left-2 flex flex-wrap gap-2 rounded-md bg-slate-950/70 px-2 py-1 text-[11px]" aria-label="Legend">
        {(['normal', 'suspicious', 'threat'] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1 text-slate-300"><Icon name={STATUS_ICON[s]} size={11} style={{ color: STATUS[s].color }} />{STATUS[s].label}</span>
        ))}
        <span className="text-slate-400">· beacon: ring = watch, solid = confirmed</span>
        {layers.temperature && <span className="text-slate-300">· rails: blue cold → red hot</span>}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ static scenery
function Ground() {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
      <planeGeometry args={[120, 120]} />
      <meshStandardMaterial color="#dbe3ec" roughness={1} />
    </mesh>
  )
}

function loopCurve(lateral = 0, y = 0, n = 240) {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < n; i++) {
    const [x, z] = offset(atArc((i / n) * PERIMETER), lateral)
    pts.push(new THREE.Vector3(x, y, z))
  }
  return new THREE.CatmullRomCurve3(pts, true)
}

function Ballast() {
  const geo = useMemo(() => new THREE.TubeGeometry(loopCurve(0, 0), 400, 1.35, 6, true), [])
  return (
    <mesh geometry={geo} scale-y={0.12}>
      <meshStandardMaterial color="#b3aea6" roughness={1} flatShading />
    </mesh>
  )
}

function Sleepers() {
  const n = Math.floor(PERIMETER / 0.55)
  const geo = useMemo(() => new THREE.BoxGeometry(0.28, 0.12, 2.2), [])
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8a7a66', roughness: 0.9 }), [])
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = new THREE.Object3D()
    for (let i = 0; i < n; i++) {
      const p = atArc((i / n) * PERIMETER)
      m.position.set(p.x, 0.2, p.z)
      m.rotation.set(0, p.yaw, 0)
      m.updateMatrix()
      ref.current!.setMatrixAt(i, m.matrix)
    }
    ref.current!.instanceMatrix.needsUpdate = true
  }, [n])
  return <instancedMesh ref={ref} args={[geo, mat, n]} />
}

// ------------------------------------------------------------------ rails per section
function SectionRails({ id, vis, reduce, onHover, onClick }: {
  id: string; vis: RefObject<Record<string, SecVis>>; reduce: boolean
  onHover: (h: boolean) => void; onClick: () => void
}) {
  const group = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.7, roughness: 0.35, emissive: '#000000' }), [])
  const stripMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#94a3b8' }), [])
  const shimmerMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ea580c', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), [])
  const tmp = useMemo(() => new THREE.Color(), [])
  const phase = useMemo(() => Math.random() * 6, [])
  const [a, b] = sectionArc(id)
  const { left, right, strip, hit, shimmer } = useMemo(() => {
    const path = (lat: number, y: number, n = 24) => {
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= n; i++) {
        const [x, z] = offset(atArc(a + ((b - a) * i) / n), lat)
        pts.push(new THREE.Vector3(x, y, z))
      }
      return new THREE.CatmullRomCurve3(pts)
    }
    return {
      left: new THREE.TubeGeometry(path(GAUGE, RAIL_Y), 48, 0.09, 6),
      right: new THREE.TubeGeometry(path(-GAUGE, RAIL_Y), 48, 0.09, 6),
      strip: new THREE.TubeGeometry(path(1.55, 0.06), 48, 0.12, 4),
      hit: new THREE.TubeGeometry(path(0, 0.3), 32, 1.2, 6),
      shimmer: new THREE.TubeGeometry(path(0, 0.9), 32, 0.55, 8),
    }
  }, [a, b])

  useFrame(({ clock }) => {
    const v = vis.current?.[id]
    const L = getState().layers
    const flash = getState().flash
    const t = clock.elapsedTime
    const statusCol = v?.status ? STATUS_COLOR[v.status] : NO_DATA
    stripMat.color.copy(statusCol).multiplyScalar(0.85)
    // steel rails with a status tint (not fully painted), so the scene stays calm; the strip carries the status
    const target = L.temperature && v ? tempColor(v.temp, tmp) : STEEL.clone().lerp(statusCol, v?.status === 'normal' ? 0.35 : 0.7)
    mat.color.lerp(target, 0.15)
    mat.emissive.copy(mat.color)
    let glow = v?.status === 'threat' ? 0.3 : 0.12
    if (L.stress && v) glow = 0.15 + Math.min(1, v.total / 80) * 1.6
    if (flash && flash.section === id && Date.now() < flash.until) glow = reduce ? 1.6 : 1.2 + Math.abs(Math.sin(t * 12)) * 1.4
    mat.emissiveIntensity = glow
    if (group.current) {
      const amp = L.vibration && v && !reduce ? Math.min(0.14, Math.max(0, v.z) * 0.03) : 0
      group.current.position.y = amp * Math.sin(t * 42 + phase)
    }
    const hot = L.temperature && v && v.temp > 35
    shimmerMat.opacity = hot ? (reduce ? 0.12 : 0.08 + 0.07 * Math.sin(t * 6 + phase)) * Math.min(1, (v!.temp - 35) / 20 + 0.4) : 0
  })

  return (
    <group>
      <group ref={group}>
        <mesh geometry={left} material={mat} />
        <mesh geometry={right} material={mat} />
      </group>
      <mesh geometry={strip} material={stripMat} />
      <mesh geometry={shimmer} material={shimmerMat} />
      <mesh geometry={hit} onClick={(e) => { e.stopPropagation(); onClick() }}
        onPointerOver={(e) => { e.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { onHover(false); document.body.style.cursor = '' }}>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

// World positions of the section labels and hover cards.
const LABEL_POS: Record<string, [number, number, number]> = Object.fromEntries(SECTION_IDS.map((id) => {
  const [a, b] = sectionArc(id)
  const [x, z] = offset(atArc((a + b) / 2), 2.4)
  return [id, [x, 0.6, z]]
}))
const TIP_POS: Record<string, [number, number, number]> = Object.fromEntries(SECTION_IDS.map((id) => {
  const [a, b] = sectionArc(id)
  const m = atArc((a + b) / 2)
  return [id, [m.x, 2.2, m.z]]
}))

const labelRef = (els: RefObject<Record<string, HTMLElement>>, key: string) => (el: HTMLElement | null) => {
  if (el) els.current[key] = el
  else delete els.current[key]
}

/** Moves the DOM labels to their projected screen positions each frame (no extra React roots, no re-renders). */
function LabelProjector({ els }: { els: RefObject<Record<string, HTMLElement>> }) {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    for (const [key, el] of Object.entries(els.current)) {
      const pos = key.startsWith('tip:') ? TIP_POS[key.slice(4)] : LABEL_POS[key]
      if (!pos) continue
      v.set(pos[0], pos[1], pos[2]).project(camera)
      const off = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1
      el.style.visibility = off ? 'hidden' : 'visible'
      el.style.transform = `translate(${(v.x * 0.5 + 0.5) * size.width}px, ${(-v.y * 0.5 + 0.5) * size.height}px) translate(-50%, -50%)`
    }
  })
  return null
}

function HoverTip({ id }: { id: string }) {
  const r = useStore((s) => s.latest[id])
  const row = useStore((s) => sectionRows(s).find((x) => x.id === id))   // same status/health/fault as the cards
  const p = r?.parameters
  const st = row?.status ?? r?.status ?? 'normal'
  return (
      <div className="w-48 rounded-lg border border-slate-600 bg-slate-950/95 p-2 text-[11px] text-slate-200 shadow-xl">
        <div className="flex items-center justify-between font-bold">
          <span>{id}</span>
          <span className="inline-flex items-center gap-1 text-slate-300"><Icon name={STATUS_ICON[st]} size={11} style={{ color: STATUS[st].color }} />{STATUS[st].label}</span>
        </div>
        <div className="text-slate-400">{SECTIONS[id].landmark}</div>
        {p ? (
          <div className="mt-1 grid grid-cols-2 gap-x-2">
            <span>Temp</span><b>{p.temperature.value_c.toFixed(1)} °C</b>
            <span>Vib z</span><b>{p.vibration.z_score.toFixed(2)}</b>
            <span>Stress</span><b>{p.stress.total_mpa.toFixed(1)} MPa</b>
            <span>Health</span><b>{row?.health ?? r?.health_score}</b>
            <span>Fault</span><b>{faultLabel(row?.fault ?? r?.primary_fault)}</b>
          </div>
        ) : <div className="mt-1 text-slate-500">No data yet</div>}
        <div className="mt-1 text-slate-500">Click to open</div>
      </div>
  )
}

// ------------------------------------------------------------------ cart (interpolated between packets)
function Cart({ reduce }: { reduce: boolean }) {
  const g = useRef<THREE.Group>(null)
  const disp = useRef(0)
  useFrame((_, dt) => {
    if (!g.current) return
    g.current.visible = cart.seen
    if (!cart.seen) return
    let diff = cart.pos - disp.current
    if (diff < -TRACK_LENGTH / 2) diff += TRACK_LENGTH
    if (diff > TRACK_LENGTH / 2) diff -= TRACK_LENGTH
    disp.current = reduce || Math.abs(diff) > 0.3 ? cart.pos : disp.current + diff * Math.min(1, dt * 6)
    disp.current = ((disp.current % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH
    const p = atPos(disp.current)
    g.current.position.set(p.x, RAIL_Y + 0.32, p.z)
    g.current.rotation.y = p.yaw
  })
  return (
    <group ref={g} visible={false}>
      <mesh><boxGeometry args={[1.3, 0.45, 1.5]} /><meshStandardMaterial color="#2563eb" emissive="#1d4ed8" emissiveIntensity={0.5} metalness={0.4} roughness={0.4} /></mesh>
      <mesh position={[0, 0.38, 0]}><boxGeometry args={[0.5, 0.3, 0.5]} /><meshStandardMaterial color="#e5e7eb" /></mesh>
      {[-0.45, 0.45].map((x) => [-GAUGE, GAUGE].map((z) => (
        <mesh key={`${x}${z}`} position={[x, -0.25, z]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.16, 0.16, 0.1, 12]} /><meshStandardMaterial color="#e2e8f0" />
        </mesh>
      )))}
    </group>
  )
}

// ------------------------------------------------------------------ defect beacons
function Defects({ reduce }: { reduce: boolean }) {
  const defects = useStore((s) => s.defects)
  return <>{defects.filter((d) => d.active).map((d) => <Beacon key={`${d.track_section}|${d.defect_bin}`} d={d} reduce={reduce} />)}</>
}

function Beacon({ d, reduce }: { d: Defect; reduce: boolean }) {
  const ref = useRef<THREE.Group>(null)
  const p = atPos(d.defect_bin * 0.02)
  const color = STATUS[d.worst_status].color
  const speed = d.worst_status === 'threat' ? 7 : 2.5
  useFrame(({ clock }) => {
    if (!ref.current || reduce) return
    const s = 1 + 0.25 * Math.sin(clock.elapsedTime * speed)
    ref.current.scale.set(s, s, s)
  })
  return (
    <group position={[p.x, 1.3, p.z]}>
      <mesh position={[0, -0.5, 0]}><cylinderGeometry args={[0.03, 0.03, 1, 6]} /><meshBasicMaterial color={color} /></mesh>
      <group ref={ref}>
        {d.confirmed ? (
          <mesh><sphereGeometry args={[0.32, 16, 12]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.2} /></mesh>
        ) : (
          <mesh rotation-x={Math.PI / 2}><torusGeometry args={[0.32, 0.07, 8, 24]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={1} /></mesh>
        )}
      </group>
    </group>
  )
}

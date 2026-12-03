// Small 3D preview for the what-if page: one piece of track coloured by the predicted status.
import { Canvas, useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { STATUS } from '../config'
import type { Status } from '../types'

const STEEL = new THREE.Color('#8b97a6')

function Piece({ status, temp }: { status: Status; temp: number }) {
  const g = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ metalness: 0.6, roughness: 0.35 }), [])
  const reduce = useMemo(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])
  useFrame(({ clock }, dt) => {
    // steel rail tinted by status (same treatment as the main 3D twin)
    const c = STEEL.clone().lerp(new THREE.Color(STATUS[status].color), status === 'normal' ? 0.35 : 0.7)
    mat.color.lerp(c, Math.min(1, dt * 6))
    mat.emissive.copy(mat.color)
    mat.emissiveIntensity = status === 'threat' && !reduce ? 0.2 + 0.25 * Math.abs(Math.sin(clock.elapsedTime * 4)) : 0.12
    if (g.current && !reduce) g.current.rotation.y = Math.sin(clock.elapsedTime * 0.3) * 0.5
    // bend the rail slightly when it is hot (just a visual hint of expansion)
    if (g.current) g.current.scale.x = 1 + Math.max(0, temp - 27) * 0.002
  })
  return (
    <group ref={g}>
      {[-0.75, 0.75].map((z) => (
        <mesh key={z} position={[0, 0.3, z]} rotation-z={Math.PI / 2} material={mat}>
          <cylinderGeometry args={[0.09, 0.09, 8, 10]} />
        </mesh>
      ))}
      {Array.from({ length: 13 }, (_, i) => (
        <mesh key={i} position={[-3.6 + i * 0.6, 0.15, 0]}>
          <boxGeometry args={[0.28, 0.12, 2.2]} /><meshStandardMaterial color="#8a7a66" />
        </mesh>
      ))}
      <mesh position={[0, 0, 0]} scale={[1, 0.12, 1]}>
        <boxGeometry args={[8.4, 1, 2.8]} /><meshStandardMaterial color="#b3aea6" />
      </mesh>
    </group>
  )
}

export default function MiniRail({ status, temp }: { status: Status; temp: number }) {
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 4, 7], fov: 40 }} aria-label={`Preview: ${STATUS[status].label}`}>
      <color attach="background" args={['#eef2f7']} />
      <hemisphereLight args={['#ffffff', '#b6c2d0', 1.1]} />
      <directionalLight position={[4, 8, 5]} intensity={1.1} />
      <Piece status={status} temp={temp} />
    </Canvas>
  )
}

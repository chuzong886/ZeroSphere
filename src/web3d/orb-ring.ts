import * as THREE from 'three'
import { createRingEmbers } from './burn-reaction'

export interface OrbRing {
  update: (dt: number, heat: number, pulse: number, burnPower: number, paused: boolean) => void
}

export function attachOrbRing(ring: THREE.Object3D, vesselPivot: THREE.Object3D): OrbRing {
  const mount = new THREE.Group()
  mount.name = 'OrbRingTilt'
  vesselPivot.add(mount)
  mount.attach(ring)
  const glow = new THREE.PointLight(0xff492f, 0, 1.1, 2)
  glow.position.set(0.29, 0.12, 0.26)
  mount.add(glow)
  const updateEmbers = createRingEmbers(mount)
  const paints: Array<{
    material: THREE.MeshPhysicalMaterial
    color: THREE.Color
    emissive?: THREE.Color
    sheen?: THREE.Color
    intensity: number
  }> = []
  const red = new THREE.Color('#fa5349')
  const ember = new THREE.Color('#ec271b')
  const redSheen = new THREE.Color('#ff6153')
  ring.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return
    const material = (object as THREE.Mesh).material as THREE.MeshPhysicalMaterial
    paints.push({
      material,
      color: material.color.clone(),
      emissive: material.emissive?.clone(),
      sheen: material.sheenColor?.clone(),
      intensity: material.emissiveIntensity
    })
    if (material.map) material.emissiveMap = material.map
  })

  let phase = 0
  return {
    update(dt, heat, pulse, burnPower, paused) {
      if (!paused) phase = (phase + dt * (1 + 0.45 * burnPower)) % 4.1
      const turn = phase * Math.PI * 2 / 4.1
      const swing = Math.sin(turn)
      mount.rotation.set(heat * 0.19 * swing, heat * 0.12 * swing, heat * (-0.16 + 0.19 * Math.cos(turn)))
      glow.intensity = 1.1 * heat + 1.25 * pulse + 0.49 * burnPower
      updateEmbers(dt, burnPower)
      for (const { material, color, emissive, sheen, intensity } of paints) {
        material.color.copy(color).lerp(red, heat)
        if (emissive) {
          material.emissive.copy(emissive).lerp(ember, heat)
          material.emissiveIntensity = THREE.MathUtils.lerp(intensity, 2.30, heat) + pulse * 0.55 + burnPower * 0.56
        }
        if (sheen) material.sheenColor.copy(sheen).lerp(redSheen, heat)
      }
    }
  }
}

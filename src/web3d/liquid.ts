import * as THREE from 'three'

const segments = 64
const surfaceRows = 10
const wallRows = 12
const tau = Math.PI * 2

export interface Chamber {
  origin: THREE.Vector3
  center: THREE.Vector3
  floor: number
  top: number
  inlet: number
  chamberRadius: number
  radiusAt: (y: number) => number
  sphere: boolean
}

export function createChamber(subject: THREE.Object3D, shape: 'sphere' | 'bottle'): Chamber {
  const bounds = new THREE.Box3().setFromObject(subject)
  const center = bounds.getCenter(new THREE.Vector3())
  const size = bounds.getSize(new THREE.Vector3())
  const height = size.y
  const width = Math.min(size.x, size.z) / 2
  const origin = center.clone().setY(bounds.min.y)
  const sphere = shape === 'sphere'
  const chamberRadius = width * (sphere ? 0.91 : 0.92)
  const chamberHeight = sphere ? height * 0.47 : 0
  const floor = sphere ? height / 2 - chamberHeight + 0.005 : height * 0.045
  const top = height * (sphere ? 0.79 : 0.67)
  const inlet = height * (sphere ? 0.89 : 0.965)
  function radiusAt(y: number): number {
    if (sphere) {
      const latitude = (y - height / 2) / chamberHeight
      return chamberRadius * Math.sqrt(Math.max(0, 1 - latitude * latitude))
    }
    if (y > height * 0.8) return width * 0.35
    if (y > top) return THREE.MathUtils.lerp(chamberRadius, width * 0.35, (y - top) / (height * 0.8 - top))
    return chamberRadius * THREE.MathUtils.lerp(0.95, 1, Math.min(1, Math.max(0, (y - floor) / (height * 0.055))))
  }
  return { origin, center, floor, top, inlet, chamberRadius, radiusAt, sphere }
}

function grid(rows: number, flip = false): THREE.BufferGeometry {
  const mesh = new THREE.BufferGeometry()
  const vertexCount = (rows + 1) * (segments + 1)
  mesh.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage))
  const indices: number[] = []
  for (let row = 0; row < rows; row++) {
    for (let side = 0; side < segments; side++) {
      const a = row * (segments + 1) + side
      const b = a + segments + 1
      if (flip) indices.push(a, b + 1, b, a, a + 1, b + 1)
      else indices.push(a, b, b + 1, a, b + 1, a + 1)
    }
  }
  mesh.setIndex(indices)
  return mesh
}

export interface Liquid {
  volume: THREE.Group
  update: (depth: number, heightAt: (x: number, z: number) => number) => void
  setHeat: (heat: number) => void
}

export function createLiquid(container: THREE.Object3D, chamber: Chamber): Liquid {
  const volume = new THREE.Group()
  container.add(volume)
  const sideMesh = new THREE.Mesh(grid(wallRows), new THREE.MeshPhysicalMaterial({
    color: 0x183e9a, emissive: 0x10235d, emissiveIntensity: 0.3,
    roughness: 0.28, clearcoat: 0.18, transparent: true, opacity: 0.5, depthWrite: false
  }))
  const surface = new THREE.Mesh(grid(surfaceRows, true), new THREE.MeshPhysicalMaterial({
    color: 0x4389c6, emissive: 0x203d70, emissiveIntensity: 0.21,
    roughness: 0.23, clearcoat: 0.35, transparent: true, opacity: 0.53,
    depthWrite: false, side: THREE.DoubleSide
  }))
  const lineGeometry = new THREE.BufferGeometry()
  const linePositions = new THREE.BufferAttribute(new Float32Array((segments + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage)
  lineGeometry.setAttribute('position', linePositions)
  const edge = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({
    color: 0x8dc9ef, transparent: true, opacity: 0.41, depthWrite: false
  }))
  sideMesh.renderOrder = 3
  surface.renderOrder = 4
  edge.renderOrder = 5
  for (const object of [sideMesh, surface, edge]) {
    object.frustumCulled = false
    volume.add(object)
  }
  const directions = Array.from({ length: segments + 1 }, (_, i) => [Math.cos(i * tau / segments), Math.sin(i * tau / segments)] as const)
  const palette: Array<[THREE.Color, THREE.Color, THREE.Color]> = [
    [sideMesh.material.color, sideMesh.material.color.clone(), new THREE.Color(0x981b36)],
    [sideMesh.material.emissive, sideMesh.material.emissive.clone(), new THREE.Color(0x64101d)],
    [surface.material.color, surface.material.color.clone(), new THREE.Color(0xd74a60)],
    [surface.material.emissive, surface.material.emissive.clone(), new THREE.Color(0xa32936)],
    [edge.material.color, edge.material.color.clone(), new THREE.Color(0xff8991)]
  ]
  volume.visible = false

  function update(depth: number, heightAt: (x: number, z: number) => number): void {
    volume.visible = depth > 0.003
    if (!volume.visible) return
    const surfacePositions = surface.geometry.attributes.position as THREE.BufferAttribute
    const wallPositions = sideMesh.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i <= segments; i++) {
      const [dx, dz] = directions[i]
      let min = 0
      let max = chamber.chamberRadius
      for (let j = 0; j < 10; j++) {
        const radius = (min + max) / 2
        if (radius <= chamber.radiusAt(heightAt(dx * radius, dz * radius))) min = radius
        else max = radius
      }
      const r = min * 0.994
      const surfaceY = heightAt(dx * r, dz * r)
      linePositions.setXYZ(i, dx * r, surfaceY, dz * r)
      for (let row = 0; row <= surfaceRows; row++) {
        const localRadius = r * row / surfaceRows
        const x = dx * localRadius
        const z = dz * localRadius
        surfacePositions.setXYZ(row * (segments + 1) + i, x, heightAt(x, z), z)
      }
      for (let row = 0; row <= wallRows; row++) {
        const y = THREE.MathUtils.lerp(chamber.floor, surfaceY, row / wallRows)
        const radius = row === wallRows ? r : chamber.radiusAt(y) * 0.994
        wallPositions.setXYZ(row * (segments + 1) + i, dx * radius, y, dz * radius)
      }
    }
    linePositions.needsUpdate = true
    surfacePositions.needsUpdate = true
    wallPositions.needsUpdate = true
    surface.geometry.computeVertexNormals()
    sideMesh.geometry.computeVertexNormals()
  }
  return {
    volume,
    update,
    setHeat(heat: number) {
      for (const [color, blue, red] of palette) color.copy(blue).lerp(red, heat)
    }
  }
}
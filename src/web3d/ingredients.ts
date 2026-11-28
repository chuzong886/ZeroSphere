import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { VisualKind } from '@/domain/types'

export interface IngredientDefinition {
  id: string
  kind: VisualKind
  label: string
  shape: 'butter' | 'star' | 'marshmallow' | 'orb'
  radius: number
  floatOffset: number | null
  file?: string
}

const styles: Record<IngredientDefinition['shape'], THREE.MeshPhysicalMaterialParameters> = {
  butter: { color: 0xffd368, roughness: 0.43, clearcoat: 0.21 },
  star: { color: 0xffbd55, emissive: 0xf49227, emissiveIntensity: 0.34, roughness: 0.29, metalness: 0.43 },
  marshmallow: { color: 0xffbacc, roughness: 0.73, sheen: 0.45, sheenColor: new THREE.Color(0xffd4ee) },
  orb: { color: 0x50e8e5, roughness: 0.19, metalness: 0.22, clearcoat: 0.85 }
}

function makeStar(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + i * Math.PI / 5
    const radius = i % 2 ? 0.43 : 0.91
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.27, bevelEnabled: true, bevelSize: 0.075, bevelThickness: 0.075, bevelSegments: 3, steps: 1
  })
  geometry.center()
  return geometry
}

export type BuildPiece = (definition: IngredientDefinition) => Promise<THREE.Group>

export function createIngredientFactory(loader: GLTFLoader, assetsUrl: string): BuildPiece {
  const sourceModels = new Map<string, Promise<GLTF>>()
  const prototypes = new Map<IngredientDefinition['shape'], THREE.Mesh>()
  return async (definition) => {
    if (definition.file) {
      if (!sourceModels.has(definition.file)) {
        const source = loader.loadAsync(new URL(definition.file, assetsUrl).href).catch((error: unknown) => {
          sourceModels.delete(definition.file!)
          throw error
        })
        sourceModels.set(definition.file, source)
      }
      const source = await sourceModels.get(definition.file)!
      const model = source.scene.clone(true)
      const bounds = new THREE.Box3().setFromObject(model)
      const size = bounds.getSize(new THREE.Vector3())
      const largest = Math.max(size.x, size.y, size.z)
      if (!Number.isFinite(largest) || largest <= 0) throw new Error('Invalid ingredient bounds')
      const part = new THREE.Group()
      part.add(model)
      const center = bounds.getCenter(new THREE.Vector3())
      model.position.sub(center)
      part.scale.setScalar(2 * definition.radius / largest)
      const piece = new THREE.Group()
      piece.add(part)
      return piece
    }
    if (!prototypes.has(definition.shape)) {
      const geometry = {
        butter: () => new RoundedBoxGeometry(1.86, 0.94, 1.26, 4, 0.19),
        star: makeStar,
        marshmallow: () => new RoundedBoxGeometry(1.49, 1.76, 1.49, 5, 0.57),
        orb: () => new THREE.SphereGeometry(0.98, 24, 16)
      }[definition.shape]()
      prototypes.set(definition.shape, new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial(styles[definition.shape])))
    }
    const mesh = prototypes.get(definition.shape)!.clone()
    mesh.scale.setScalar(definition.radius)
    const piece = new THREE.Group()
    piece.add(mesh)
    return piece
  }
}
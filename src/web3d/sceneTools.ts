import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createStarfieldPipeline, enhanceStarfield, type StarfieldPipeline } from './starfield'
import { createExperiment, type BurnUpdate, type Experiment } from './experiment'
import { createIngredientFactory, type BuildPiece, type IngredientDefinition } from './ingredients'
import { attachOrbRing, type OrbRing } from './orb-ring'
import { createOrbPulse, orbTransitionDuration, orbTransitionSwap, transitionFrame, type OrbPulse } from './orb-transition'

export type VesselId = 'planet-ring' | 'planet-ring-fire' | 'glass-bottle'

export interface VesselManifest {
  id: VesselId
  label: string
  vessel: 'sphere' | 'bottle'
  fireMode?: boolean
  attachmentNode?: string
  file: string
  subjectNode: string
  focus: [number, number, number]
  animation: { clip: string; durationSeconds: number; speed?: number } | null
}

export interface SceneStatus {
  state: 'idle' | 'loading' | 'ready' | 'error'
  message?: string
  vessel?: VesselId
}

interface VesselRecord {
  id: VesselId
  scene: THREE.Group
  target: THREE.Vector3
  position: THREE.Vector3
  mixer: THREE.AnimationMixer | null
  action: THREE.AnimationAction | null
  experiment: Experiment
  ring: OrbRing | null
  fireMode: boolean
  updateSky: (dt: number) => void
  fov: number
  aspect: number
}

interface VesselTransition {
  record: VesselRecord
  asset: VesselManifest
  elapsed: number
  swapped: boolean
  resolve: () => void
  promise: Promise<void>
}

const MODELS_URL = new URL('/models/', window.location.href).href

function disposeModel(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) geometries.add(mesh.geometry)
    for (const material of [mesh.material].flat().filter(Boolean) as THREE.Material[]) {
      materials.add(material)
      for (const value of Object.values(material)) {
        if ((value as THREE.Texture)?.isTexture) textures.add(value as THREE.Texture)
      }
    }
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
  const images = new Set<{ close?: () => void }>()
  for (const texture of textures) {
    images.add(texture.source.data as { close?: () => void })
    texture.dispose()
  }
  for (const image of images) image?.close?.()
}

export class SceneHost {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls
  readonly pipeline: StarfieldPipeline
  ingredients: IngredientDefinition[] = []

  private canvas: HTMLCanvasElement
  private loader = new GLTFLoader()
  private buildPiece: BuildPiece
  private records = new Map<VesselManifest['vessel'], VesselRecord>()
  private manifest: VesselManifest[] = []
  private current: VesselRecord | null = null
  private transition: VesselTransition | null = null
  private pulse: OrbPulse
  private pulseCenter = new THREE.Vector3()
  private loadId = 0
  private previousTime: number | null = null
  private reducedMotion = false
  private viewCenter: { x: number; y: number } | null = null
  private viewZoom = 1
  private rightDrag: { id: number; x: number; y: number } | null = null
  private forward = new THREE.Vector3()
  private resizeObserver: ResizeObserver
  private statusListeners = new Set<(status: SceneStatus) => void>()
  private disposed = false
  private readyPromise: Promise<void>

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color('#060b18')
    const environment = new RoomEnvironment()
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const environmentTarget = pmrem.fromScene(environment, 0.2)
    this.scene.environment = environmentTarget.texture
    this.scene.environmentIntensity = 0.49
    environment.dispose()
    pmrem.dispose()

    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.02, 100)
    this.pipeline = createStarfieldPipeline(this.renderer, this.scene, this.camera)
    this.pulse = createOrbPulse(this.scene, this.renderer.getPixelRatio())
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.enablePan = false
    this.controls.mouseButtons.RIGHT = null as unknown as THREE.MOUSE
    this.controls.maxDistance = 12
    this.controls.minDistance = 0.8
    this.buildPiece = createIngredientFactory(this.loader, MODELS_URL)

    canvas.addEventListener('contextmenu', this.onContextMenu)
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(event, this.endShake as EventListener)
    }
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)

    this.readyPromise = this.loadConfig()
    this.renderer.setAnimationLoop(this.loop)
  }

  private async loadConfig(): Promise<void> {
    const [manifest, ingredients] = await Promise.all([
      fetch(new URL('manifest.json', MODELS_URL)).then((r) => {
        if (!r.ok) throw new Error(`manifest HTTP ${r.status}`)
        return r.json() as Promise<VesselManifest[]>
      }),
      fetch(new URL('ingredients.json', MODELS_URL)).then((r) => {
        if (!r.ok) throw new Error(`ingredients HTTP ${r.status}`)
        return r.json() as Promise<IngredientDefinition[]>
      })
    ])
    this.manifest = manifest
    this.ingredients = ingredients
  }

  onStatus(listener: (status: SceneStatus) => void): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  private emit(status: SceneStatus): void {
    for (const listener of this.statusListeners) listener(status)
  }

  get activeVessel(): VesselId | null {
    return this.current?.id ?? null
  }

  get experiment(): Experiment | null {
    return this.current?.experiment ?? null
  }

  get hasPendingBurns(): boolean {
    return this.current?.experiment.hasPendingBurns ?? false
  }

  ingredientByKind(kind: IngredientDefinition['kind']): IngredientDefinition | undefined {
    return this.ingredients.find((item) => item.kind === kind)
  }

  private cancelTransition(): void {
    this.transition?.resolve()
    this.transition = null
  }

  private activateScene(record: VesselRecord, asset: VesselManifest, keepCamera = false): void {
    if (this.current !== record) {
      this.current?.scene.removeFromParent()
      this.current = record
      this.scene.add(record.scene)
    }
    record.id = asset.id
    record.fireMode = Boolean(asset.fireMode)
    record.experiment.setFireMode(record.fireMode)
    this.canvas.dataset.activeVessel = asset.id
    if (!keepCamera) this.resetCamera()
    this.resize()
    this.emit({ state: 'ready', vessel: asset.id })
  }

  async showVessel(id: VesselId): Promise<void> {
    await this.readyPromise
    if (this.disposed) return
    const asset = this.manifest.find((item) => item.id === id)
    if (!asset) throw new Error(`未知容器 ${id}`)
    if (this.current?.id === id) {
      if (this.transition && this.transition.asset.id !== id) this.cancelTransition()
      return
    }
    if (this.transition?.asset.id === id) return this.transition.promise
    const request = ++this.loadId
    this.cancelTransition()
    let gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>> | null = null
    try {
      let record = this.records.get(asset.vessel)
      if (!record) {
        this.emit({ state: 'loading', vessel: id, message: `正在加载${asset.label}…` })
        gltf = await this.loader.loadAsync(new URL(asset.file, MODELS_URL).href)
        if (request !== this.loadId || this.disposed) {
          disposeModel(gltf.scene)
          return
        }
        const subject = gltf.scene.getObjectByName(asset.subjectNode)
        if (!subject) throw new Error(`缺少主体节点 ${asset.subjectNode}`)
        const updateSky = enhanceStarfield(gltf.scene.getObjectByName('Starfield_Dome'))
        gltf.scene.traverse((object) => {
          if ((object as THREE.PointLight).isPointLight) (object as THREE.PointLight).intensity *= 0.00056
        })
        const modelCamera = gltf.cameras[0] as THREE.PerspectiveCamera | undefined
        gltf.scene.updateMatrixWorld(true)
        const target = new THREE.Vector3(...asset.focus)
        const position = asset.vessel === 'bottle'
          ? new THREE.Vector3(1.42, 1.18, 3.02)
          : modelCamera?.getWorldPosition(new THREE.Vector3()) ?? target.clone().add(new THREE.Vector3(1.4, 1, 2.8))
        const clip = asset.animation ? THREE.AnimationClip.findByName(gltf.animations, asset.animation.clip) : null
        if (asset.animation && !clip) throw new Error(`缺少动画 ${asset.animation.clip}`)
        const experiment = createExperiment(subject, this.buildPiece, asset.vessel)
        gltf.scene.add(experiment.pivot)
        experiment.pivot.attach(subject)
        let ring: OrbRing | null = null
        if (asset.attachmentNode) {
          const attachment = gltf.scene.getObjectByName(asset.attachmentNode)
          if (!attachment) throw new Error(`缺少附件节点 ${asset.attachmentNode}`)
          ring = attachOrbRing(attachment, experiment.pivot)
        }
        const mixer = clip ? new THREE.AnimationMixer(gltf.scene) : null
        const action = mixer && clip ? mixer.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity).play() : null
        record = {
          id: asset.id,
          scene: gltf.scene,
          target,
          position,
          mixer,
          action,
          experiment,
          ring,
          fireMode: Boolean(asset.fireMode),
          updateSky,
          fov: modelCamera?.fov ?? 36,
          aspect: modelCamera?.aspect ?? 16 / 9
        }
        this.records.set(asset.vessel, record)
      }
      if (this.current === record && record.ring && !this.reducedMotion) {
        let resolve!: () => void
        const promise = new Promise<void>((done) => { resolve = done })
        this.transition = { record, asset, elapsed: 0, swapped: false, resolve, promise }
        return promise
      }
      this.activateScene(record, asset)
    } catch (error) {
      if (gltf && gltf.scene !== this.current?.scene) disposeModel(gltf.scene)
      if (request !== this.loadId) return
      console.error(error)
      this.emit({ state: 'error', vessel: id, message: `${asset.label}加载失败` })
      throw error
    }
  }

  setLevel(value: number): void {
    this.current?.experiment.setLevel(value)
  }

  async addPiece(definition: IngredientDefinition, energyKcal?: number, grams?: number): Promise<boolean> {
    return (await this.current?.experiment.add(definition, energyKcal, grams)) ?? false
  }

  consumeEnergy(kcal: number): boolean {
    return this.current?.experiment.consumeEnergy(kcal) ?? false
  }

  onBurnUpdate(listener: (update: BurnUpdate | null) => void): () => void {
    return this.current?.experiment.onBurnUpdate(listener) ?? (() => {})
  }

  clear(): void {
    this.current?.experiment.clear()
  }

  shake(x: number, z: number): void {
    this.current?.experiment.shake(x, z)
  }

  pour(): void {
    this.current?.experiment.pour()
  }

  setBloom(enabled: boolean): void {
    this.pipeline.bloom.enabled = enabled
  }

  setSpinPaused(paused: boolean): void {
    if (this.current?.action) this.current.action.paused = paused
  }

  setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled
    if (enabled) this.setSpinPaused(true)
  }

  resetCamera(): void {
    if (!this.current) return
    this.camera.position.copy(this.current.position)
    this.controls.target.copy(this.current.target)
    this.controls.update()
  }

  setViewCenter(x: number | null, y = 0.5, zoom = 1): void {
    this.viewCenter = x === null ? null : { x, y }
    this.viewZoom = zoom
    this.resize()
  }

  resize(): void {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    if (!width || !height) return
    this.camera.aspect = width / height
    const baseFov = this.current?.fov ?? 36
    const referenceAspect = this.current?.aspect ?? 16 / 9
    const verticalTangent = Math.tan(THREE.MathUtils.degToRad(baseFov / 2))
    const fit = Math.max(1, Math.min(referenceAspect, 1.25) / this.camera.aspect) * this.viewZoom
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(verticalTangent * fit))
    const autoCenterY = this.camera.aspect < 0.95 ? 0.25 : height <= 760 ? 0.4 : 0.5
    const centerX = this.viewCenter?.x ?? 0.5
    const centerY = this.viewCenter?.y ?? autoCenterY
    const offsetX = (0.5 - centerX) * width
    const offsetY = (0.5 - centerY) * height
    if (offsetX !== 0 || offsetY !== 0) this.camera.setViewOffset(width, height, offsetX, offsetY, width, height)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    this.pipeline.composer.setSize(width, height)
  }

  private onContextMenu = (event: Event): void => event.preventDefault()

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 2 || !this.current?.experiment) return
    event.preventDefault()
    this.rightDrag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    this.canvas.setPointerCapture(event.pointerId)
    this.canvas.classList.add('is-shaking')
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.rightDrag?.id || !this.current?.experiment) return
    if (!(event.buttons & 2)) {
      this.endShake(event)
      return
    }
    const x = THREE.MathUtils.clamp((event.clientX - this.rightDrag.x) * 0.012, -0.21, 0.21)
    const y = THREE.MathUtils.clamp((event.clientY - this.rightDrag.y) * 0.012, -0.21, 0.21)
    this.camera.getWorldDirection(this.forward)
    this.forward.y = 0
    this.forward.normalize()
    this.current.experiment.shake(-this.forward.z * x + this.forward.x * y, this.forward.x * x + this.forward.z * y)
    this.rightDrag.x = event.clientX
    this.rightDrag.y = event.clientY
  }

  private endShake = (event: PointerEvent): void => {
    if (event.pointerId !== this.rightDrag?.id) return
    this.rightDrag = null
    this.canvas.classList.remove('is-shaking')
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId)
  }

  private loop = (time: number): void => {
    const deltaSeconds = this.previousTime == null ? 0 : Math.min((time - this.previousTime) / 1000, 0.1)
    this.previousTime = time
    const current = this.current
    if (!current) {
      this.controls.update()
      this.pipeline.composer.render(deltaSeconds)
      return
    }
    let heat = Number(current.fireMode)
    let pulse = 0
    let sparks = 0
    if (this.transition) {
      const change = this.transition
      change.elapsed += deltaSeconds
      const progress = this.reducedMotion ? 1 : Math.min(1, change.elapsed / orbTransitionDuration)
      ;({ heat, pulse, sparks } = transitionFrame(progress, Boolean(change.asset.fireMode)))
      if (!change.swapped && progress >= orbTransitionSwap) {
        this.activateScene(change.record, change.asset, true)
        change.swapped = true
        change.resolve()
      }
      if (progress >= 1) this.transition = null
    }
    current.experiment.setHeat(heat)
    current.experiment.tick(deltaSeconds)
    const burnPower = current.experiment.burnPower
    if (current.ring && current.action) {
      current.action.setEffectiveTimeScale(THREE.MathUtils.lerp(1, 4, heat) + 4 * burnPower)
      current.ring.update(deltaSeconds, heat, pulse, burnPower, current.action.paused)
    }
    current.mixer?.update(deltaSeconds)
    this.pipeline.setRedBloom(heat, pulse + 0.20 * burnPower)
    if (pulse > 0) {
      current.experiment.pivot.getWorldPosition(this.pulseCenter)
      this.pulse.update(this.pulseCenter, sparks, pulse)
    } else {
      this.pulse.update(this.pulseCenter, 0, 0)
    }
    if (!this.reducedMotion) current.updateSky(deltaSeconds)
    this.controls.update()
    this.pipeline.composer.render(deltaSeconds)
  }

  dispose(): void {
    this.disposed = true
    this.cancelTransition()
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.canvas.removeEventListener(event, this.endShake as EventListener)
    }
    this.controls.dispose()
    this.pulse.dispose()
    for (const record of this.records.values()) {
      record.scene.removeFromParent()
      disposeModel(record.scene)
    }
    this.records.clear()
    this.pipeline.composer.dispose()
    this.renderer.dispose()
  }
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

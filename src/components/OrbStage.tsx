import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { DaySummary, VisualObject } from '@/domain/types'
import { createRandom } from '@/domain/seed'
import styles from './OrbStage.module.css'

interface OrbStageProps {
  summary: DaySummary
  seed: string
  waterGoalMl: number
  onSelectObject: (object: VisualObject) => void
  reducedMotion?: boolean
}

interface OrbBody {
  object: VisualObject
  mesh: THREE.Mesh
  radius: number
  velocity: THREE.Vector3
  spin: THREE.Vector3
  sleepTimer: number
  sleeping: boolean
}

interface StageApi {
  pick: (x: number, y: number) => OrbBody | null
  beginDrag: (body: OrbBody, x: number, y: number) => void
  moveDrag: (x: number, y: number) => void
  endDrag: () => VisualObject | null
  setWater: (ratio: number) => void
}

const ORB_RADIUS = 1
const GRAVITY = 3.6
const AIR_DRAG = 0.55
const RESTITUTION = 0.18
const STEP = 1 / 60

const KIND_HEX: Record<VisualObject['kind'], number> = {
  sugar: 0xfff7df,
  fat: 0xffc75f,
  protein: 0x6fe9bd,
  additive: 0x8ddcff
}

function makeGeometry(kind: VisualObject['kind']): THREE.BufferGeometry {
  if (kind === 'protein') return new THREE.SphereGeometry(0.045, 18, 12)
  if (kind === 'additive') return new RoundedBoxGeometry(0.125, 0.058, 0.058, 2, 0.024)
  return new RoundedBoxGeometry(0.095, 0.095, 0.095, 2, 0.02)
}

function makeMaterial(kind: VisualObject['kind']): THREE.Material {
  const color = KIND_HEX[kind]
  if (kind === 'sugar') {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.16,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      emissive: 0x2b2617,
      emissiveIntensity: 0.18
    })
  }
  if (kind === 'fat') {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.04 })
  }
  if (kind === 'protein') {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.05 })
  }
  return new THREE.MeshStandardMaterial({ color, roughness: 0.24, metalness: 0.12 })
}

function collisionRadius(kind: VisualObject['kind']): number {
  if (kind === 'protein') return 0.045
  if (kind === 'additive') return 0.058
  return 0.056
}

export function OrbStage({ summary, seed, waterGoalMl, onSelectObject, reducedMotion = false }: OrbStageProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<StageApi | null>(null)
  const waterRatioRef = useRef(0)
  const [size, setSize] = useState(0)
  const [webglFailed, setWebglFailed] = useState(false)

  waterRatioRef.current = waterGoalMl > 0 ? Math.min(1, summary.waterMl / waterGoalMl) : 0
  const objectKey = summary.visualObjects.map((object) => object.id).join('|')

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0)
      setSize((current) => (Math.abs(current - next) > 2 ? next : current))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size <= 0 || webglFailed) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
    } catch {
      setWebglFailed(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
    renderer.setSize(size, size, false)
    renderer.localClippingEnabled = true

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30)
    camera.position.set(0, 0.12, 4.05)
    camera.lookAt(0, 0, 0)

    scene.add(new THREE.AmbientLight(0xcdeee4, 0.9))
    const keyLight = new THREE.DirectionalLight(0xfff3d9, 2.4)
    keyLight.position.set(-1.6, 2.4, 2.6)
    scene.add(keyLight)
    const rimLight = new THREE.DirectionalLight(0x64e3b5, 1.4)
    rimLight.position.set(1.8, -0.6, -2.4)
    scene.add(rimLight)
    const fillLight = new THREE.PointLight(0x8ff5d2, 10, 9, 2)
    fillLight.position.set(0.5, -0.8, 1.3)
    scene.add(fillLight)

    const waterRatio = { value: Math.min(1, waterRatioRef.current) }

    const liquidPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)
    const liquid = new THREE.Mesh(
      new THREE.SphereGeometry(ORB_RADIUS * 0.985, 32, 20),
      new THREE.MeshPhysicalMaterial({
        color: 0x1f8b6b,
        transparent: true,
        opacity: 0.22,
        roughness: 0.22,
        metalness: 0,
        side: THREE.DoubleSide,
        clippingPlanes: [liquidPlane],
        depthWrite: false
      })
    )
    liquid.renderOrder = 1
    scene.add(liquid)

    const surface = new THREE.Mesh(
      new THREE.CircleGeometry(1, 44),
      new THREE.MeshPhysicalMaterial({
        color: 0x46d6ac,
        transparent: true,
        opacity: 0.22,
        roughness: 0.08,
        metalness: 0,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    )
    surface.rotation.x = -Math.PI / 2
    surface.renderOrder = 2
    scene.add(surface)

    const waterLinePoints: THREE.Vector3[] = []
    for (let index = 0; index <= 72; index += 1) {
      const angle = (index / 72) * Math.PI * 2
      waterLinePoints.push(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)))
    }
    const waterLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(waterLinePoints),
      new THREE.LineBasicMaterial({ color: 0x9ef7d6, transparent: true, opacity: 0.32, depthWrite: false })
    )
    waterLine.renderOrder = 2
    scene.add(waterLine)

    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(ORB_RADIUS, 40, 28),
      new THREE.MeshPhysicalMaterial({
        color: 0xaef4da,
        transparent: true,
        opacity: 0.075,
        roughness: 0.02,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        side: THREE.FrontSide,
        depthWrite: false
      })
    )
    glass.renderOrder = 3
    scene.add(glass)

    const rim = new THREE.Mesh(
      new THREE.SphereGeometry(ORB_RADIUS * 1.002, 40, 28),
      new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color(0xe6fff6) } },
        vertexShader: `
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vNormalView = normalize(mat3(modelMatrix) * normal);
            vViewDir = normalize(cameraPosition - world.xyz);
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            float edge = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.8);
            gl_FragColor = vec4(uColor, edge * 0.6);
          }
        `
      })
    )
    rim.renderOrder = 4
    scene.add(rim)

    const outlinePoints: THREE.Vector3[] = []
    for (let index = 0; index <= 96; index += 1) {
      const angle = (index / 96) * Math.PI * 2
      outlinePoints.push(new THREE.Vector3(Math.cos(angle) * ORB_RADIUS * 0.997, Math.sin(angle) * ORB_RADIUS * 0.997, 0))
    }
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(outlinePoints),
      new THREE.LineBasicMaterial({ color: 0xd2ffef, transparent: true, opacity: 0.32, depthWrite: false })
    )
    outline.renderOrder = 5
    scene.add(outline)

    const sheenTexture = (() => {
      const sheet = document.createElement('canvas')
      sheet.width = 128
      sheet.height = 128
      const context = sheet.getContext('2d')
      if (context) {
        const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 62)
        gradient.addColorStop(0, 'rgba(236, 255, 247, 0.55)')
        gradient.addColorStop(0.45, 'rgba(160, 235, 205, 0.22)')
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
        context.fillStyle = gradient
        context.fillRect(0, 0, 128, 128)
      }
      const texture = new THREE.CanvasTexture(sheet)
      texture.colorSpace = THREE.SRGBColorSpace
      return texture
    })()
    const sheen = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sheenTexture,
        color: 0xcff7e8,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    )
    sheen.position.set(-0.22, 0.26, 0.62)
    sheen.scale.setScalar(1.9)
    sheen.renderOrder = 4
    scene.add(sheen)

    const highlightArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.013, 8, 64, 0.55),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    )
    highlightArc.position.set(0, 0, 0.42)
    highlightArc.rotation.z = Math.PI * 0.6
    highlightArc.renderOrder = 5
    scene.add(highlightArc)

    const highlightDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false })
    )
    highlightDot.position.set(-0.4, 0.48, 0.7)
    highlightDot.renderOrder = 5
    scene.add(highlightDot)

    const random = createRandom(seed || `${summary.date}:empty`)
    const bodies: OrbBody[] = []
    const contents = new THREE.Group()
    scene.add(contents)

    for (const object of summary.visualObjects) {
      const radius = collisionRadius(object.kind)
      const mesh = new THREE.Mesh(makeGeometry(object.kind), makeMaterial(object.kind))
      const theta = random() * Math.PI * 2
      const ring = Math.sqrt(random()) * 0.62
      mesh.position.set(Math.cos(theta) * ring, 0.2 + random() * 0.58, Math.sin(theta) * ring)
      const limit = ORB_RADIUS - radius - 0.02
      if (mesh.position.length() > limit) mesh.position.normalize().multiplyScalar(limit)
      mesh.rotation.set(random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2)
      contents.add(mesh)
      bodies.push({
        object,
        mesh,
        radius,
        velocity: new THREE.Vector3(0, 0, 0),
        spin: new THREE.Vector3((random() - 0.5) * 1.4, (random() - 0.5) * 1.4, (random() - 0.5) * 1.4),
        sleepTimer: 0,
        sleeping: false
      })
    }

    const raycaster = new THREE.Raycaster()
    const pointerNdc = new THREE.Vector2()
    const dragPlane = new THREE.Plane()
    const dragOffset = new THREE.Vector3()
    let held: OrbBody | null = null
    let movedDistance = 0
    let lastX = 0
    let lastY = 0

    const setPointer = (x: number, y: number) => {
      pointerNdc.set((x / size) * 2 - 1, -(y / size) * 2 + 1)
      raycaster.setFromCamera(pointerNdc, camera)
    }

    const pick = (x: number, y: number): OrbBody | null => {
      setPointer(x, y)
      const hit = raycaster.intersectObjects(
        bodies.map((body) => body.mesh),
        false
      )[0]
      if (!hit) return null
      return bodies.find((body) => body.mesh === hit.object) ?? null
    }

    const beginDrag = (body: OrbBody, x: number, y: number) => {
      dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1), body.mesh.position)
      setPointer(x, y)
      const hitPoint = new THREE.Vector3()
      if (!raycaster.ray.intersectPlane(dragPlane, hitPoint)) return
      dragOffset.copy(body.mesh.position).sub(hitPoint)
      held = body
      movedDistance = 0
      lastX = x
      lastY = y
      body.velocity.set(0, 0, 0)
      body.spin.set(0, 0, 0)
      body.sleeping = false
      body.sleepTimer = 0
    }

    const moveDrag = (x: number, y: number) => {
      if (!held) return
      movedDistance += Math.abs(x - lastX) + Math.abs(y - lastY)
      lastX = x
      lastY = y
      setPointer(x, y)
      const target = new THREE.Vector3()
      if (!raycaster.ray.intersectPlane(dragPlane, target)) return
      target.add(dragOffset)
      const limit = ORB_RADIUS - held.radius - 0.01
      if (target.length() > limit) target.normalize().multiplyScalar(limit)
      held.mesh.position.copy(target)
      held.velocity.set(0, 0, 0)
    }

    const endDrag = (): VisualObject | null => {
      if (!held) return null
      const body = held
      held = null
      if (movedDistance < 7) return body.object
      body.velocity.set(0, 0, 0)
      return null
    }

    const constrain = (body: OrbBody) => {
      const position = body.mesh.position
      const length = position.length()
      const limit = ORB_RADIUS - body.radius
      if (length <= limit) return
      const nx = position.x / length
      const ny = position.y / length
      const nz = position.z / length
      position.multiplyScalar(limit / length)
      const vn = body.velocity.x * nx + body.velocity.y * ny + body.velocity.z * nz
      if (vn > 0) {
        body.velocity.x -= (1 + RESTITUTION) * vn * nx
        body.velocity.y -= (1 + RESTITUTION) * vn * ny
        body.velocity.z -= (1 + RESTITUTION) * vn * nz
        body.velocity.multiplyScalar(0.94)
        body.spin.x += (body.velocity.y * 0.6) / ORB_RADIUS
        body.spin.z -= (body.velocity.x * 0.6) / ORB_RADIUS
      }
    }

    const resolvePairs = () => {
      for (let index = 0; index < bodies.length; index += 1) {
        const a = bodies[index]
        for (let other = index + 1; other < bodies.length; other += 1) {
          const b = bodies[other]
          const dx = a.mesh.position.x - b.mesh.position.x
          const dy = a.mesh.position.y - b.mesh.position.y
          const dz = a.mesh.position.z - b.mesh.position.z
          const minimum = a.radius + b.radius
          const distanceSq = dx * dx + dy * dy + dz * dz
          if (distanceSq >= minimum * minimum) continue
          const distance = Math.sqrt(distanceSq)
          const nx = distance > 1e-5 ? dx / distance : 1
          const ny = distance > 1e-5 ? dy / distance : 0
          const nz = distance > 1e-5 ? dz / distance : 0
          const overlap = minimum - distance
          a.mesh.position.x += nx * overlap * 0.5
          a.mesh.position.y += ny * overlap * 0.5
          a.mesh.position.z += nz * overlap * 0.5
          b.mesh.position.x -= nx * overlap * 0.5
          b.mesh.position.y -= ny * overlap * 0.5
          b.mesh.position.z -= nz * overlap * 0.5
          if ((a.sleeping || b.sleeping) && overlap > 0.003) {
            const awake = a.sleeping ? b : a
            if (awake.velocity.length() > 0.06) {
              a.sleeping = false
              b.sleeping = false
              a.sleepTimer = 0
              b.sleepTimer = 0
            }
          }
          if (!a.sleeping || !b.sleeping) {
            const rvx = a.velocity.x - b.velocity.x
            const rvy = a.velocity.y - b.velocity.y
            const rvz = a.velocity.z - b.velocity.z
            const vn = rvx * nx + rvy * ny + rvz * nz
            if (vn < 0) {
              const impulse = (-(1 + RESTITUTION) * vn) / 2
              a.velocity.x += impulse * nx
              a.velocity.y += impulse * ny
              a.velocity.z += impulse * nz
              b.velocity.x -= impulse * nx
              b.velocity.y -= impulse * ny
              b.velocity.z -= impulse * nz
            }
          }
        }
      }
      for (const body of bodies) constrain(body)
    }

    const step = (dt: number) => {
      for (const body of bodies) {
        if (body === held || body.sleeping) continue
        body.velocity.y -= GRAVITY * dt
        body.velocity.multiplyScalar(Math.max(0, 1 - AIR_DRAG * dt))
        body.mesh.position.addScaledVector(body.velocity, dt)
        constrain(body)
      }
      resolvePairs()
      for (const body of bodies) {
        if (body === held) continue
        body.mesh.rotation.x += body.spin.x * dt
        body.mesh.rotation.y += body.spin.y * dt
        body.mesh.rotation.z += body.spin.z * dt
        body.spin.multiplyScalar(Math.max(0, 1 - 1.8 * dt))
        if (body.sleeping) continue
        if (body.velocity.length() < 0.035) {
          body.sleepTimer += dt
          if (body.sleepTimer > 0.45) {
            body.sleeping = true
            body.velocity.set(0, 0, 0)
          }
        } else {
          body.sleepTimer = 0
        }
      }
    }

    const applyWater = (elapsed: number) => {
      const ratio = Math.min(1, waterRatio.value)
      const filled = ratio > 0.012
      liquid.visible = filled
      surface.visible = filled
      waterLine.visible = filled
      if (!filled) return
      const wave = reducedMotion ? 0 : Math.sin(elapsed * 1.7) * 0.006
      const level = -ORB_RADIUS + ORB_RADIUS * 2 * ratio + wave
      liquidPlane.constant = level
      surface.position.y = level
      waterLine.position.y = level
      const surfaceRadius = Math.sqrt(Math.max(0, ORB_RADIUS * ORB_RADIUS - level * level)) * 0.99
      surface.scale.setScalar(Math.max(0.0001, surfaceRadius))
      waterLine.scale.setScalar(Math.max(0.0001, surfaceRadius))
    }

    if (reducedMotion) {
      for (let index = 0; index < 150; index += 1) step(STEP)
    }

    let raf = 0
    let disposed = false
    let last = performance.now()
    let elapsed = 0
    let accumulator = 0

    const renderFrame = () => {
      applyWater(elapsed)
      renderer.render(scene, camera)
    }

    const tick = (now: number) => {
      if (disposed) return
      const delta = Math.min((now - last) / 1000, 0.05)
      last = now
      elapsed += delta
      accumulator = Math.min(accumulator + delta, STEP * 4)
      while (accumulator >= STEP) {
        step(STEP)
        accumulator -= STEP
      }
      renderFrame()
      raf = requestAnimationFrame(tick)
    }

    if (reducedMotion) {
      renderFrame()
    } else {
      raf = requestAnimationFrame(tick)
    }

    const onContextLost = (event: Event) => {
      event.preventDefault()
      disposed = true
      cancelAnimationFrame(raf)
      setWebglFailed(true)
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    stageRef.current = {
      pick,
      beginDrag,
      moveDrag,
      endDrag,
      setWater: (ratio: number) => {
        waterRatio.value = Math.min(1, ratio)
        if (reducedMotion) renderFrame()
      }
    }

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      stageRef.current = null
      scene.traverse((node) => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
          node.geometry.dispose()
          const material = node.material
          if (Array.isArray(material)) material.forEach((entry) => entry.dispose())
          else material.dispose()
        } else if (node instanceof THREE.Sprite) {
          node.material.dispose()
        }
      })
      sheenTexture.dispose()
      renderer.dispose()
    }
  }, [objectKey, seed, size, reducedMotion, summary.date, summary.visualObjects, webglFailed])

  useEffect(() => {
    stageRef.current?.setWater(waterRatioRef.current)
  }, [summary.waterMl, waterGoalMl])

  const pointerPosition = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stage = stageRef.current
    if (!stage) return
    const point = pointerPosition(event)
    const body = stage.pick(point.x, point.y)
    if (!body) return
    if (reducedMotion) {
      onSelectObject(body.object)
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    stage.beginDrag(body, point.x, point.y)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stage = stageRef.current
    if (!stage) return
    const point = pointerPosition(event)
    stage.moveDrag(point.x, point.y)
  }

  const finishDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stage = stageRef.current
    if (!stage) return
    const selected = stage.endDrag()
    if (selected) onSelectObject(selected)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div ref={containerRef} className={styles.wrap}>
      {webglFailed ? (
        <div className={styles.fallback} role="img" aria-label={`${summary.date} 的玻璃球，3D 渲染不可用，请查看文本列表`}>
          <span>3D 渲染不可用</span>
          <small>用“文本列表”查看今天的全部成分</small>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          style={{ width: size, height: size }}
          role="img"
          aria-label={`${summary.date} 的玻璃球，含 ${summary.visualObjects.length} 个成分物体，饮水 ${summary.waterMl} 毫升`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
        />
      )}
      {!webglFailed && summary.visualObjects.length === 0 ? (
        <p className={styles.emptyHint}>
          <span>空球</span>
          今天还没有成分落进来
        </p>
      ) : null}
      {webglFailed || summary.visualObjects.length === 0 ? null : (
        <span className={styles.interactionHint}>{reducedMotion ? '点击成分 · 查看详情' : '拖动成分 · 点击查看'}</span>
      )}
    </div>
  )
}
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { ArchiveDay } from '@/services/archiveService'
import { createRandom } from '@/domain/seed'
import { formatChineseDate } from '@/domain/date'
import styles from './ArchiveGallery.module.css'

interface ArchiveGalleryProps {
  days: ArchiveDay[]
  selectedDate: string | null
  onSelect: (date: string) => void
  reducedMotion?: boolean
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const KIND_COLORS = {
  sugar: 0xfff7df,
  fat: 0xffc75f,
  protein: 0x6fe9bd,
  additive: 0x8ddcff
}



function buildOrb(day: ArchiveDay, selected: boolean, reducedMotion: boolean): THREE.Group {
  const group = new THREE.Group()
  group.userData.date = day.date
  const radius = 0.7
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 28, 20),
    new THREE.MeshPhysicalMaterial({
      color: selected ? 0xb8ffe4 : 0x8edfc3,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  )
  group.add(glass)

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.03, 24, 16),
    new THREE.MeshBasicMaterial({
      color: selected ? 0xffd478 : 0x6fe9bd,
      transparent: true,
      opacity: selected ? 0.06 : 0.022,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  )
  group.add(halo)

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.05, 0.008, 4, 80),
    new THREE.MeshBasicMaterial({
      color: selected ? 0xffd478 : 0x9fe8cf,
      transparent: true,
      opacity: selected ? 0.7 : 0.22
    })
  )
  ring.rotation.x = 0.48
  group.add(ring)

  const random = createRandom(day.seed || day.date)
  const count = day.eventCount > 0 ? Math.min(42, 10 + day.summary.visualObjects.length) : 7
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const palette = day.eventCount > 0
    ? day.summary.visualObjects.map((object) => new THREE.Color(KIND_COLORS[object.kind]))
    : [new THREE.Color(0x587268)]
  for (let index = 0; index < count; index += 1) {
    const theta = random() * Math.PI * 2
    const phi = Math.acos(2 * random() - 1)
    const distance = Math.cbrt(random()) * radius * 0.78
    positions[index * 3] = Math.sin(phi) * Math.cos(theta) * distance
    positions[index * 3 + 1] = Math.cos(phi) * distance - 0.03
    positions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * distance
    const color = palette[Math.floor(random() * palette.length)] ?? new THREE.Color(0x6fe9bd)
    colors[index * 3] = color.r
    colors[index * 3 + 1] = color.g
    colors[index * 3 + 2] = color.b
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 0.045,
      vertexColors: true,
      transparent: true,
      opacity: day.eventCount > 0 ? 0.92 : 0.32,
      sizeAttenuation: true
    })
  )
  group.add(points)

  group.scale.setScalar(selected ? 1.12 : 0.92)
  group.userData.baseY = reducedMotion ? 0 : 0
  return group
}

export function ArchiveGallery({ days, selectedDate, onSelect, reducedMotion = false }: ArchiveGalleryProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [webglAvailable] = useState(supportsWebGL)
  const [ready, setReady] = useState(false)
  const daysKey = days.map((day) => `${day.date}:${day.eventCount}`).join('|')

  useEffect(() => {
    if (!webglAvailable) return
    const host = hostRef.current
    if (!host) return
    setReady(false)

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
    renderer.setClearColor(0x000000, 0)
    host.appendChild(renderer.domElement)
    renderer.domElement.className = styles.canvas
    renderer.domElement.setAttribute('aria-hidden', 'true')

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
    camera.position.set(0, 0.15, 11.8)
    scene.add(camera)
    scene.add(new THREE.AmbientLight(0xa8ffe4, 1.55))
    const key = new THREE.PointLight(0xfff1c8, 40, 30)
    key.position.set(-4, 5, 7)
    scene.add(key)
    const rim = new THREE.PointLight(0x6fe9bd, 28, 24)
    rim.position.set(5, -3, 4)
    scene.add(rim)

    const world = new THREE.Group()
    scene.add(world)
    const orbs: THREE.Group[] = []
    const spacing = 1.62
    days.forEach((day, index) => {
      const orb = buildOrb(day, day.date === selectedDate, reducedMotion)
      orb.position.x = (index - (days.length - 1) / 2) * spacing
      world.add(orb)
      orbs.push(orb)
    })

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let dragging = false
    let moved = 0
    let lastX = 0
    let lastY = 0
    let baseRotationX = 0
    let baseRotationY = 0
    let raf = 0
    let disposed = false

    const resize = () => {
      const width = host.clientWidth
      const height = host.clientHeight
      if (width <= 0 || height <= 0) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()

    const onPointerDown = (event: PointerEvent) => {
      dragging = false
      moved = 0
      lastX = event.clientX
      lastY = event.clientY
      baseRotationX = world.rotation.x
      baseRotationY = world.rotation.y
      renderer.domElement.setPointerCapture(event.pointerId)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!renderer.domElement.hasPointerCapture(event.pointerId)) return
      const dx = event.clientX - lastX
      const dy = event.clientY - lastY
      moved += Math.abs(dx) + Math.abs(dy)
      if (moved > 5) dragging = true
      world.rotation.y = baseRotationY + dx * 0.006
      world.rotation.x = Math.max(-0.5, Math.min(0.5, baseRotationX + dy * 0.004))
      lastX = event.clientX
      lastY = event.clientY
    }
    const onPointerUp = (event: PointerEvent) => {
      if (!renderer.domElement.hasPointerCapture(event.pointerId)) return
      renderer.domElement.releasePointerCapture(event.pointerId)
      if (dragging) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(orbs, true)
      for (const hit of hits) {
        let node: THREE.Object3D | null = hit.object
        while (node && !node.userData.date) node = node.parent
        if (node?.userData.date) {
          onSelect(String(node.userData.date))
          break
        }
      }
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      camera.position.z = Math.max(8.4, Math.min(15.5, camera.position.z + event.deltaY * 0.006))
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

    const clock = new THREE.Clock()
    const animate = () => {
      if (disposed) return
      const time = clock.getElapsedTime()
      if (!reducedMotion) {
        orbs.forEach((orb, index) => {
          orb.position.y = Math.sin(time * 0.65 + index * 0.8) * 0.035
          const inner = orb.children[3]
          if (inner) inner.rotation.y = time * 0.06 + index
        })
      }
      world.rotation.z = reducedMotion ? 0 : Math.sin(time * 0.18) * 0.008
      renderer.render(scene, camera)
      raf = requestAnimationFrame(animate)
    }
    animate()
    setReady(true)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('wheel', onWheel)
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh
        mesh.geometry?.dispose()
        const material = mesh.material
        if (Array.isArray(material)) for (const item of material) item.dispose()
        else material?.dispose()
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [webglAvailable, daysKey, selectedDate, reducedMotion, onSelect])

  if (!webglAvailable) {
    return (
      <div className={styles.fallback}>
        <p>这个设备暂不支持 3D 渲染，下面用静态玻璃球保留全部历史信息。</p>
        <div className={styles.fallbackGrid}>
          {days.map((day) => (
            <button
              key={day.date}
              type="button"
              className={`${styles.fallbackOrb} ${day.date === selectedDate ? styles.fallbackSelected : ''}`}
              onClick={() => onSelect(day.date)}
              aria-label={`${formatChineseDate(day.date)}，${day.eventCount} 条记录`}
            >
              <span style={{ opacity: day.eventCount > 0 ? 0.7 : 0.25 }} />
              <strong>{formatChineseDate(day.date)}</strong>
              <small>{day.eventCount} 条记录</small>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className={styles.gallery}>
      <div ref={hostRef} className={styles.canvasHost} />
      {!ready ? <span className={styles.loading}>正在铺开历史玻璃球…</span> : null}
      <div className={styles.labels} style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}>
        {days.map((day) => (
          <button
            key={day.date}
            type="button"
            className={`${styles.label} ${day.date === selectedDate ? styles.labelSelected : ''}`}
            onClick={() => onSelect(day.date)}
          >
            <span>{formatChineseDate(day.date)}</span>
            <small>{day.eventCount > 0 ? `${day.summary.calories.known || 0} kcal` : '空记录'}</small>
          </button>
        ))}
      </div>
      <span className={styles.help}>拖动旋转 · 滚轮缩放 · 点击玻璃球查看</span>
    </div>
  )
}
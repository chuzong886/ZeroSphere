import * as THREE from 'three'
import { createChamber, createLiquid, type Chamber } from './liquid'
import { burnAnimationRateKcal, createOrbCombustion, type CombustionEffect } from './combustion'
import { createBoilBubbles } from './burn-reaction'
import type { BuildPiece, IngredientDefinition } from './ingredients'

export const experimentLimits = { maxPieces: 24 }
const tau = Math.PI * 2

function customizeGlass(bottle: THREE.Object3D): void {
  bottle.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return
    const mesh = object as THREE.Mesh
    const glass = mesh.material as THREE.MeshPhysicalMaterial
    glass.transmission = 0
    glass.transparent = true
    glass.opacity = 0.54
    glass.roughness = 0.29
    glass.depthWrite = false
    glass.side = THREE.FrontSide
    glass.clearcoat = 0.08
    glass.specularIntensity = 0.55
    mesh.renderOrder = 8
    glass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float glassEdge = pow(1.0 - clamp(abs(normal.z), 0.0, 1.0), 2.5);
        diffuseColor.a *= mix(0.11, 1.0, glassEdge);
        float glassHighlight = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        outgoingLight *= 1.48 / (1.48 + glassHighlight);
        #include <opaque_fragment>
      `)
    }
    glass.needsUpdate = true
  })
}

function createSparkles(root: THREE.Object3D, chamber: Chamber): (
  time: number,
  dt: number,
  depth: number,
  heightAt: (x: number, z: number) => number,
  energy: number,
  heat: number
) => void {
  const driftCount = 100
  const count = 148
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const orbits = Array.from({ length: count }, (_, i) => {
    if (i < driftCount) {
      seeds[i] = Math.random()
      return [Math.random() * tau, Math.sqrt(Math.random()) * 0.94, Math.random(), false] as const
    }
    const u = Math.random()
    const arm = (i % 2) * Math.PI
    seeds[i] = 0.41 + Math.random() * 0.54
    return [arm + u * 4.4 + (Math.random() - 0.5) * 0.29, 0.4 + 0.32 * u + Math.random() * 0.08, 0.17 + 0.66 * u, true] as const
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      warm: { value: 0 },
      pixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.65) }
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float seed;
      uniform float pixelRatio;
      varying float vSeed;
      void main() {
        vSeed = seed;
        vec4 viewPoint = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewPoint;
        gl_PointSize = pixelRatio * mix(1.6, 7.0, pow(seed, 6.0)) * (3.3 / -viewPoint.z);
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform float warm;
      varying float vSeed;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float radius2 = dot(p, p);
        float roundLight = exp(-4.5 * radius2);
        float crossLight = exp(-22.0 * min(abs(p.x), abs(p.y))) * max(0.0, 1.0 - max(abs(p.x), abs(p.y)));
        float alpha = (roundLight + 0.32 * smoothstep(0.88, 1.0, vSeed) * crossLight)
          * (1.0 - smoothstep(0.52, 1.0, radius2));
        vec3 tint = mix(vec3(0.20, 0.74, 1.0), vec3(0.89, 0.48, 1.0), smoothstep(0.42, 0.73, vSeed));
        tint = mix(tint, vec3(1.0, 0.76, 0.46), smoothstep(0.86, 0.99, vSeed));
        tint = mix(tint, mix(vec3(1.0, 0.10, 0.17), vec3(1.0, 0.72, 0.37),
          smoothstep(0.44, 0.98, vSeed)), warm);
        float pulse = 0.66 + 0.34 * sin(time * (0.8 + vSeed) + vSeed * 37.0);
        gl_FragColor = vec4(tint * mix(0.95, 7.0, pow(vSeed, 5.0)) * pulse, alpha);
      }
    `
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 5
  root.add(points)
  let swirl = 0
  return (time, dt, depth, heightAt, energy, heat) => {
    points.visible = depth > 0.006
    if (!points.visible) return
    material.uniforms.time.value = time
    material.uniforms.warm.value = heat
    swirl = (swirl + dt * (0.23 + 0.85 * energy)) % tau
    for (let i = 0; i < count; i++) {
      const [angle, radialFraction, height, inSpiral] = orbits[i]
      const phase = angle + (inSpiral ? swirl : time * (0.09 + height * 0.08))
      const fraction = THREE.MathUtils.clamp(height + Math.sin(phase * 2) * 0.045, 0.035, 0.96)
      const dx = Math.cos(phase)
      const dz = Math.sin(phase)
      const estimate = radialFraction * chamber.radiusAt(chamber.floor + fraction * depth)
      const y = chamber.floor + fraction * Math.min(depth * 1.45, heightAt(dx * estimate, dz * estimate) - chamber.floor)
      const radius = Math.min(estimate, radialFraction * chamber.radiusAt(y))
      positions[i * 3] = dx * radius
      positions[i * 3 + 1] = Math.min(y, heightAt(dx * radius, dz * radius) - 0.001)
      positions[i * 3 + 2] = dz * radius
    }
    geometry.attributes.position.needsUpdate = true
  }
}

interface Piece {
  mesh: THREE.Group
  definition: IngredientDefinition
  velocity: THREE.Vector3
  spin: number
  submerged: boolean
  radius: number
  energyKcal: number
  grams: number
  remainingKcal: number
  displayedKcal: number
  order: number
}

interface ActiveBurn {
  piece: Piece
  elapsed: number
  effect: CombustionEffect
  catchingUp: boolean
}

export interface BurnUpdate {
  order: number
  grams: number
  consumed: boolean
}

export interface BurnListItem {
  order: number
  label: string
  burning: boolean
  remaining: number
}

export interface Experiment {
  root: THREE.Group
  pivot: THREE.Group
  setLevel: (value: number) => number
  add: (definition: IngredientDefinition, energyKcal?: number, grams?: number) => Promise<boolean>
  clear: () => void
  tick: (dt: number) => void
  shake: (x: number, z: number) => void
  pour: () => number
  setHeat: (heat: number) => void
  setFireMode: (enabled: boolean) => void
  consumeEnergy: (kcal: number) => boolean
  onBurnUpdate: (listener: (update: BurnUpdate | null) => void) => () => void
  readonly lastAddedOrder: number | null
  readonly isBurning: boolean
  readonly hasPendingBurns: boolean
  readonly burnPower: number
  readonly level: number
  readonly count: number
  counts: () => Record<string, number>
  burnList: () => BurnListItem[]
}

export function createExperiment(subject: THREE.Object3D, buildPiece: BuildPiece, shape: 'sphere' | 'bottle'): Experiment {
  const chamber = createChamber(subject, shape)
  const { floor, top, inlet, chamberRadius } = chamber
  customizeGlass(subject)
  const pivot = new THREE.Group()
  pivot.name = 'VesselShakePivot'
  pivot.position.copy(chamber.center)
  const root = new THREE.Group()
  root.name = 'VesselContents'
  root.position.copy(chamber.origin).sub(chamber.center)
  pivot.add(root)
  let ignite: ((radius: number) => CombustionEffect) | null = null
  let fireMode = false
  let heat = 0
  const listeners = new Set<(update: BurnUpdate | null) => void>()
  const water = createLiquid(root, chamber)
  const updateSparkles = createSparkles(water.volume, chamber)
  const updateBubbles = chamber.sphere ? createBoilBubbles(water.volume, chamber) : null
  const boilOrigin = new THREE.Vector3()
  const pour = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.017, 1, 16),
    new THREE.MeshBasicMaterial({ color: 0x77ceff, transparent: true, opacity: 0.4, depthWrite: false }))
  const bluePour = pour.material.color.clone()
  const redPour = new THREE.Color(0xf75870)
  pour.renderOrder = 5
  pour.visible = false
  root.add(pour)

  const pieces: Piece[] = []
  let activeBurn: ActiveBurn | null = null
  let nextIngredientOrder = 0
  let lastAddedOrder: number | null = null
  const collisionDelta = new THREE.Vector3()
  let level = 0
  let fill = 0
  let time = 0
  let pouring = 0
  let pending = 0
  let revision = 0
  let waveEnergy = 0
  let burnPower = 0
  let waterY = floor
  const tilt = new THREE.Vector2()
  const impulse = new THREE.Vector2()
  const slosh = new THREE.Vector2()
  const sloshVelocity = new THREE.Vector2()

  function shake(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return
    impulse.x = THREE.MathUtils.clamp(impulse.x + x, -0.49, 0.49)
    impulse.y = THREE.MathUtils.clamp(impulse.y + z, -0.49, 0.49)
    sloshVelocity.x += x * 5.2
    sloshVelocity.y += z * 5.2
    sloshVelocity.clampLength(0, 4.2)
    waveEnergy = Math.min(1, waveEnergy + 2.5 * Math.hypot(x, z))
  }

  function setHeat(value: number): void {
    if (heat === value) return
    heat = value
    water.setHeat(heat)
    pour.material.color.copy(bluePour).lerp(redPour, heat)
  }

  function heightAt(x: number, z: number): number {
    const span = Math.hypot(x, z) / chamberRadius
    const ripples = (
      Math.sin(15 * span - time * 7.6) * (0.0012 + 0.012 * waveEnergy) +
      Math.sin(19 * x - 14 * z + time * 5.3) * (0.0014 + 0.009 * waveEnergy)
    ) * Math.min(1, fill * 5)
    const boil = burnPower * Math.min(1, fill * 5.8)
    let rolling = 0
    if (boil > 0.001) {
      const u = x / chamberRadius
      const v = z / chamberRadius
      const hotDistance = Math.hypot(x - boilOrigin.x, z - boilOrigin.z) / chamberRadius
      rolling = boil * (
        0.025 * Math.sin(u * 4.8 + v * 2.6 - time * 10.7) +
        0.016 * Math.sin(v * 8.6 - u * 3.7 + time * 13.8) +
        0.011 * Math.sin(hotDistance * 17 - time * 15) * Math.exp(-hotDistance * 0.75)
      )
    }
    const rise = (tilt.x + slosh.x) * x + (tilt.y + slosh.y) * z + ripples + rolling
    return THREE.MathUtils.clamp(waterY + rise, floor + 0.002, inlet - 0.012)
  }

  function setLevel(value: number): number {
    if (Number.isFinite(value)) {
      const next = THREE.MathUtils.clamp(Math.round(value), 0, 100)
      waveEnergy = Math.min(1, waveEnergy + Math.abs(next - level) * 0.006)
      level = next
    }
    return level
  }

  async function add(definition: IngredientDefinition, energyKcal = 20, grams = 5): Promise<boolean> {
    if (pieces.length + pending >= experimentLimits.maxPieces) return false
    const started = revision
    const order = nextIngredientOrder++
    lastAddedOrder = null
    pending++
    try {
      const mesh = await buildPiece(definition)
      if (started !== revision) return false
      const angle = Math.random() * tau
      mesh.position.set(Math.cos(angle) * 0.024, inlet - definition.radius * 0.55, Math.sin(angle) * 0.024)
      mesh.rotation.set(Math.random(), angle, Math.random())
      root.add(mesh)
      pieces.push({
        mesh,
        definition,
        velocity: new THREE.Vector3(Math.cos(angle) * 0.09, -0.15, Math.sin(angle) * 0.09),
        spin: (Math.random() - 0.5) * 5,
        submerged: false,
        radius: definition.radius,
        energyKcal: Math.max(0, energyKcal),
        grams: Math.max(0, grams),
        remainingKcal: Math.max(0, energyKcal),
        displayedKcal: Math.max(0, energyKcal),
        order
      })
      lastAddedOrder = order
      return true
    } finally {
      pending--
    }
  }

  function ignitePiece(piece: Piece): ActiveBurn {
    ignite ??= createOrbCombustion(root)
    return { piece, elapsed: 0, effect: ignite(piece.radius), catchingUp: false }
  }

  function setFireMode(enabled: boolean): void {
    fireMode = chamber.sphere && Boolean(enabled)
    if (!fireMode) {
      activeBurn?.effect.dispose()
      activeBurn = null
    }
  }

  function consumeEnergy(kcal: number): boolean {
    if (!fireMode || !Number.isFinite(kcal) || kcal <= 0) return false
    let remaining = kcal
    const updates: BurnUpdate[] = []
    for (const piece of pieces) {
      if (remaining <= 0) break
      if (piece.energyKcal <= 0 || piece.remainingKcal <= 0) continue
      const used = Math.min(piece.remainingKcal, remaining)
      piece.remainingKcal -= used
      remaining -= used
      updates.push({
        order: piece.order,
        grams: (used / piece.energyKcal) * piece.grams,
        consumed: false
      })
      if (!activeBurn) activeBurn = ignitePiece(piece)
      activeBurn.catchingUp = true
    }
    if (remaining >= kcal) return false
    for (const listener of listeners) {
      for (const update of updates) listener(update)
      listener(null)
    }
    return true
  }

  function tickCombustion(dt: number): void {
    if (!activeBurn || dt <= 0) return
    const { piece, effect } = activeBurn
    activeBurn.elapsed += dt
    piece.displayedKcal = Math.max(piece.remainingKcal, piece.displayedKcal - burnAnimationRateKcal * dt)
    const fraction = piece.energyKcal > 0 ? piece.displayedKcal / piece.energyKcal : 0
    const scale = Math.cbrt(Math.max(0, fraction))
    piece.mesh.scale.setScalar(scale)
    piece.mesh.visible = scale > 0.013
    piece.radius = piece.definition.radius * Math.max(0.06, scale)
    effect.update(piece.mesh.position, activeBurn.elapsed, 1)
    if (activeBurn.catchingUp && piece.displayedKcal <= piece.remainingKcal + 0.0001) {
      activeBurn.catchingUp = false
      for (const listener of listeners) listener(null)
    }
    if (piece.displayedKcal > 0.0001) return
    effect.dispose()
    piece.mesh.removeFromParent()
    pieces.splice(pieces.indexOf(piece), 1)
    activeBurn = null
    for (const listener of listeners) listener({ order: piece.order, grams: piece.grams, consumed: true })
    const next = pieces.find((item) => item.displayedKcal > item.remainingKcal + 0.0001)
    if (next) activeBurn = ignitePiece(next)
  }

  function clear(): void {
    revision++
    activeBurn?.effect.dispose()
    activeBurn = null
    for (const piece of pieces) root.remove(piece.mesh)
    pieces.length = 0
    lastAddedOrder = null
    fill = 0
    level = 0
    pouring = 0
    waveEnergy = 0
    burnPower = 0
    water.volume.visible = false
    pour.visible = false
  }

  function advance(dt: number, depth: number): void {
    for (const piece of pieces) {
      const { mesh, definition, velocity } = piece
      const pos = mesh.position
      const r = piece.radius
      const surfaceY = heightAt(pos.x, pos.z)
      const submerged = depth > 0.009 && pos.y < surfaceY + r * 0.75
      if (submerged && !piece.submerged && velocity.y < -0.18) {
        waveEnergy = Math.min(1, waveEnergy - velocity.y * 0.25)
      }
      piece.submerged = submerged
      let acceleration = submerged ? -0.75 : -3.1
      if (submerged && definition.floatOffset != null) {
        acceleration = (Math.max(floor + r, surfaceY + definition.floatOffset) - pos.y) * 31 - velocity.y * 5.4
      }
      velocity.y += acceleration * dt
      velocity.x += (tilt.x * 3.9 - sloshVelocity.x * 0.65) * dt
      velocity.z += (tilt.y * 3.9 - sloshVelocity.y * 0.65) * dt
      velocity.multiplyScalar(Math.exp(-(submerged ? 2.1 : 0.13) * dt))
      pos.addScaledVector(velocity, dt)
      mesh.rotation.y += piece.spin * dt * Math.min(1, Math.abs(velocity.y) + 0.08)
      mesh.rotation.x += piece.spin * dt * Math.min(1, velocity.length()) * 0.56
    }
    for (let i = 0; i < pieces.length; i++) {
      const a = pieces[i]
      for (let j = i + 1; j < pieces.length; j++) {
        const b = pieces[j]
        const delta = collisionDelta.subVectors(a.mesh.position, b.mesh.position)
        const distance = delta.length()
        const minimum = (a.radius + b.radius) * 0.88
        if (distance >= minimum) continue
        if (distance > 0.0001) delta.multiplyScalar(1 / distance)
        else delta.set(1, 0, 0)
        const correction = (minimum - distance) * 0.5
        a.mesh.position.addScaledVector(delta, correction)
        b.mesh.position.addScaledVector(delta, -correction)
      }
    }
    for (const { mesh, radius, velocity } of pieces) {
      const pos = mesh.position
      const base = floor + radius * (chamber.sphere ? 0.87 : 0.72)
      if (pos.y < base) {
        pos.y = base
        velocity.y = velocity.y < -0.15 ? -velocity.y * 0.24 : Math.max(0, velocity.y)
        velocity.x *= 0.73
        velocity.z *= 0.73
      }
      pos.y = Math.min(pos.y, inlet - radius * 0.48)
      const cavity = chamber.sphere
        ? Math.min(chamber.radiusAt(pos.y - radius * 0.45), chamber.radiusAt(pos.y + radius * 0.45))
        : chamber.radiusAt(pos.y)
      const limit = Math.max(0.019, cavity - radius)
      const distance = Math.hypot(pos.x, pos.z)
      if (distance > limit) {
        const nx = pos.x / distance
        const nz = pos.z / distance
        pos.x = nx * limit
        pos.z = nz * limit
        const outward = Math.max(0, velocity.x * nx + velocity.z * nz)
        velocity.x -= 1.33 * outward * nx
        velocity.z -= 1.33 * outward * nz
      }
    }
  }

  function tick(dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / 0.017))
    for (let step = 0; step < steps; step++) {
      const elapsed = dt / steps
      impulse.multiplyScalar(Math.exp(-5.4 * elapsed))
      tilt.lerp(impulse, 1 - Math.exp(-19 * elapsed))
      sloshVelocity.addScaledVector(slosh, -43 * elapsed)
      sloshVelocity.multiplyScalar(Math.exp(-2.9 * elapsed))
      slosh.addScaledVector(sloshVelocity, elapsed).clampLength(0, 0.38)
      advance(elapsed, waterY - floor)
      tickCombustion(elapsed)
    }
    pivot.rotation.set(tilt.y, 0, -tilt.x)
    pivot.position.copy(chamber.center)
    pivot.position.x += tilt.x * 0.19
    pivot.position.z += tilt.y * 0.19
    time += dt
    const targetPower = activeBurn ? 1 : 0
    burnPower = THREE.MathUtils.damp(burnPower, targetPower, targetPower > burnPower ? 8 : 4.1, dt)
    if (activeBurn) boilOrigin.copy(activeBurn.piece.mesh.position)
    waveEnergy *= Math.exp(-1.45 * dt)
    fill = THREE.MathUtils.damp(fill, level / 100, 4.6, dt)
    if (level === 0 && fill < 0.002) fill = 0
    const depth = (top - floor) * fill
    waterY = floor + depth
    water.update(depth, heightAt)
    updateSparkles(time, dt, depth, heightAt, Math.min(1, waveEnergy + 0.64 * burnPower), heat)
    updateBubbles?.(time, depth, burnPower, boilOrigin, heightAt)
    pouring = Math.max(0, pouring - dt)
    pour.visible = pouring > 0
    if (pour.visible) {
      const length = inlet - heightAt(0, 0)
      pour.scale.y = length
      pour.position.y = inlet - length / 2
      ;(pour.material as THREE.MeshBasicMaterial).opacity = Math.min(0.38, pouring * 1.6)
    }
  }

  return {
    root,
    pivot,
    setLevel,
    add,
    clear,
    tick,
    shake,
    setHeat,
    setFireMode,
    consumeEnergy,
    onBurnUpdate(listener: (update: BurnUpdate | null) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get lastAddedOrder() { return lastAddedOrder },
    get isBurning() { return Boolean(activeBurn) },
    get hasPendingBurns() {
      return Boolean(activeBurn && activeBurn.piece.displayedKcal > activeBurn.piece.remainingKcal + 0.0001)
    },
    get burnPower() { return burnPower },
    get level() { return level },
    get count() { return pieces.length },
    counts() {
      const result: Record<string, number> = {}
      for (const { definition } of pieces) result[definition.id] = (result[definition.id] ?? 0) + 1
      return result
    },
    burnList() {
      return pieces.map(({ order, definition, remainingKcal, energyKcal }) => ({
        order,
        label: definition.label,
        burning: activeBurn?.piece.order === order,
        remaining: energyKcal > 0 ? remainingKcal / energyKcal : 1
      })).sort((a, b) => a.order - b.order)
    },
    pour() {
      if (level < 100) {
        setLevel(level + 25)
        pouring = 1.08
      }
      return level
    }
  }
}
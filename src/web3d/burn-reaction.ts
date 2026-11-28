import * as THREE from 'three'
import type { Chamber } from './liquid'

const tau = Math.PI * 2

type HeightAt = (x: number, z: number) => number

export function createBoilBubbles(water: THREE.Object3D, chamber: Chamber): (
  time: number,
  depth: number,
  power: number,
  origin: THREE.Vector3,
  heightAt: HeightAt
) => void {
  const count = 56
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const life = new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage)
  const seeds = Float32Array.from({ length: count }, (_, i) => (i + 0.37) / count)
  const offsets = Array.from({ length: count }, () => ({
    angle: Math.random() * tau,
    radius: Math.sqrt(Math.random()),
    phase: Math.random()
  }))
  geometry.setAttribute('position', positions)
  geometry.setAttribute('life', life)
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { power: { value: 0 }, pixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.65) } },
    vertexShader: `
      attribute float life;
      attribute float seed;
      uniform float pixelRatio;
      varying float vLife;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp((3.5 + 7.5 * seed + 3.5 * life) * pixelRatio * 2.8 / -p.z, 2.0, 16.0);
        vLife = life;
      }
    `,
    fragmentShader: `
      uniform float power;
      varying float vLife;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        float rimDistance = (d - 0.69) * 7.8;
        float ring = exp(-rimDistance * rimDistance);
        float glint = exp(-11.0 * dot(p - vec2(-0.40, -0.45), p - vec2(-0.40, -0.45)));
        float alpha = power * vLife * (0.42 * ring + 0.49 * glint) * (1.0 - smoothstep(0.87, 1.0, d));
        gl_FragColor = vec4(1.35, 0.47, 0.28, alpha);
      }
    `
  })
  const bubbles = new THREE.Points(geometry, material)
  bubbles.name = 'BoilingBubbles'
  bubbles.renderOrder = 5
  bubbles.frustumCulled = false
  bubbles.visible = false
  water.add(bubbles)
  return (time, depth, power, origin, heightAt) => {
    bubbles.visible = depth > 0.017 && power > 0.035
    if (!bubbles.visible) return
    material.uniforms.power.value = power
    for (let i = 0; i < count; i++) {
      const seed = seeds[i]
      const { angle, radius, phase } = offsets[i]
      const progress = (time * (0.92 + seed * 0.87) + phase) % 1
      const drift = angle + progress * 0.85
      const spread = radius * (0.15 + progress * 0.43) * chamber.chamberRadius
      const x = origin.x * 0.60 * (1 - progress) + Math.cos(drift) * spread
      const z = origin.z * 0.60 * (1 - progress) + Math.sin(drift) * spread
      const surface = heightAt(x, z)
      const start = chamber.floor + (surface - chamber.floor) * (0.1 + seed * 0.37)
      const y = Math.max(chamber.floor + 0.001, THREE.MathUtils.lerp(start, surface - 0.003, progress))
      const boundary = Math.max(0.001, chamber.radiusAt(y) - 0.012)
      const scale = Math.min(1, boundary / Math.max(0.001, Math.hypot(x, z)))
      const localTop = heightAt(x * scale, z * scale)
      positions.setXYZ(i, x * scale, Math.max(chamber.floor + 0.0005, Math.min(y, localTop - 0.001)), z * scale)
      life.setX(i, THREE.MathUtils.smoothstep(progress, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(progress, 0.75, 1)))
    }
    positions.needsUpdate = true
    life.needsUpdate = true
  }
}

export function createRingEmbers(mount: THREE.Object3D): (dt: number, power: number) => void {
  const count = 112
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  geometry.setAttribute('seed', new THREE.BufferAttribute(
    Float32Array.from({ length: count }, (_, i) => (i + 0.43) / count), 1))
  const uniforms = { time: { value: 0 }, power: { value: 0 } }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float seed;
      uniform float time;
      uniform float power;
      varying float opacity;
      varying float colorSeed;
      varying vec2 trail;
      void main() {
        float random = fract(sin(seed * 372.63) * 14291.74);
        float life = fract(time * (1.05 + 0.6 * random) + random);
        float angle = seed * 6.2831853 + 0.74 * sin(time * 1.9 - life * 2.9 + random);
        vec3 direction = normalize(vec3(cos(angle), sin(angle) * 0.85, sin(seed * 58.4) * 0.62));
        float distance = 0.34 + 0.13 * random + life * (0.23 + random * 0.49);
        vec3 p = direction * distance;
        p.y += life * (0.18 + random * 0.11) - 0.18 * life * life;
        vec4 viewPoint = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewPoint;
        gl_PointSize = clamp((5.0 + 10.5 * random) * 2.9 / -viewPoint.z, 2.0, 16.0);
        vec2 projected = (modelViewMatrix * vec4(direction, 0.0)).xy;
        trail = normalize(projected + vec2(0.0001, 0.0));
        opacity = power * smoothstep(0.0, 0.11, life) * (1.0 - smoothstep(0.24, 0.96, life));
        colorSeed = random;
      }
    `,
    fragmentShader: `
      varying float opacity;
      varying float colorSeed;
      varying vec2 trail;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        p.y *= -1.0;
        vec2 along = vec2(dot(p, trail), dot(p, vec2(-trail.y, trail.x)));
        float d = length(vec2(along.x * 1.10, along.y * 4.1));
        float alpha = exp(-3.8 * d * d) * (1.0 - smoothstep(0.68, 1.0, length(p)));
        vec3 color = mix(vec3(3.8, 0.25, 0.055), vec3(5.2, 2.6, 0.44), colorSeed);
        gl_FragColor = vec4(color, alpha * opacity);
      }
    `
  })
  const sparks = new THREE.Points(geometry, material)
  sparks.name = 'RingEmbers'
  sparks.renderOrder = 9
  sparks.frustumCulled = false
  sparks.visible = false
  mount.add(sparks)
  return (dt, power) => {
    sparks.visible = power > 0.025
    uniforms.time.value += dt
    uniforms.power.value = power
  }
}

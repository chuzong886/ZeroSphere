import * as THREE from 'three'

export const orbTransitionDuration = 1.35
export const orbTransitionSwap = 0.84

export function transitionFrame(progress: number, intoFire: boolean) {
  const ramp = THREE.MathUtils.smoothstep(progress, 0.08, 0.98)
  const strike = THREE.MathUtils.smoothstep(progress, 0.57, orbTransitionSwap)
    * (1 - THREE.MathUtils.smoothstep(progress, orbTransitionSwap, 1))
  return {
    heat: intoFire ? ramp : 1 - ramp,
    pulse: strike * (intoFire ? 1 : 0.35),
    sparks: THREE.MathUtils.smoothstep(progress, 0.62, 1)
  }
}

export interface OrbPulse {
  update: (position: THREE.Vector3, spread: number, brightness: number) => void
  dispose: () => void
}

export function createOrbPulse(scene: THREE.Scene, pixelRatio: number): OrbPulse {
  const geometry = new THREE.BufferGeometry()
  const count = 84
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  geometry.setAttribute('seed', new THREE.BufferAttribute(
    Float32Array.from({ length: count }, (_, i) => (i + 0.31) / count), 1))
  const uniforms = { spread: { value: 0 }, brightness: { value: 0 }, pixelRatio: { value: pixelRatio } }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float seed;
      uniform float spread;
      uniform float brightness;
      uniform float pixelRatio;
      varying float sparkOpacity;
      varying float sparkTint;
      void main() {
        float variety = fract(sin(seed * 58.9) * 1943.41);
        float offset = seed * 6.2831853 + (variety - 0.5) * 0.35 + spread * 0.49;
        float radius = mix(0.32, 0.49, variety) + spread * (0.11 + 0.34 * variety);
        vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        center.xy += vec2(cos(offset), sin(offset)) * radius * vec2(1.03, 0.79);
        center.z += 0.17 * sin(offset * 2.0);
        gl_Position = projectionMatrix * center;
        gl_PointSize = clamp(3.3 / -center.z * pixelRatio * mix(2.1, 7.4, variety * variety), 1.0, 9.0);
        sparkOpacity = brightness * mix(0.28, 0.98, variety) * (1.0 - spread * 0.52);
        sparkTint = variety;
      }
    `,
    fragmentShader: `
      varying float sparkOpacity;
      varying float sparkTint;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float distance2 = dot(p, p);
        float dotGlow = exp(-5.0 * distance2) * (1.0 - smoothstep(0.57, 1.0, distance2));
        vec3 tint = mix(vec3(2.85, 0.19, 0.045), vec3(4.5, 1.35, 0.24), sparkTint);
        gl_FragColor = vec4(tint, dotGlow * sparkOpacity);
      }
    `
  })
  const sparks = new THREE.Points(geometry, material)
  sparks.frustumCulled = false
  sparks.renderOrder = 9
  sparks.visible = false
  scene.add(sparks)
  return {
    update(position, spread, brightness) {
      sparks.visible = brightness > 0.006
      if (!sparks.visible) return
      sparks.position.copy(position)
      uniforms.spread.value = spread
      uniforms.brightness.value = brightness
    },
    dispose() {
      sparks.removeFromParent()
      geometry.dispose()
      material.dispose()
    }
  }
}

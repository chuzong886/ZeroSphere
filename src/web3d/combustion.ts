import * as THREE from 'three'

export const burnAnimationRateKcal = 1.5

export interface CombustionEffect {
  update: (position: THREE.Vector3, elapsed: number, intensity: number) => void
  dispose: () => void
}

export function createOrbCombustion(root: THREE.Object3D): (radius: number) => CombustionEffect {
  const flameGeometry = new THREE.PlaneGeometry(1, 1)
  const emberCount = 23
  const emberGeometry = new THREE.BufferGeometry()
  const seeds = Float32Array.from({ length: emberCount }, (_, i) => (i + 0.37) / emberCount)
  emberGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(emberCount * 3), 3))
  emberGeometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))

  return (radius) => {
    const group = new THREE.Group()
    group.name = 'IngredientCombustion'
    root.add(group)
    const age = { value: 0 }
    const heat = { value: 0 }
    const size = { value: radius }
    const phase = { value: Math.random() * 12 }
    const flame = new THREE.Mesh(flameGeometry, new THREE.ShaderMaterial({
      uniforms: { age, heat, size, phase },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float size;
        uniform float heat;
        varying vec2 fireUV;
        void main() {
          fireUV = uv;
          vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          center.xy += vec2(position.x * 2.7, (position.y + 0.34) * 3.1)
            * size * (0.74 + heat * 0.26);
          gl_Position = projectionMatrix * center;
        }
      `,
      fragmentShader: `
        uniform float age;
        uniform float heat;
        uniform float phase;
        varying vec2 fireUV;
        void main() {
          float y = fireUV.y;
          float x = (fireUV.x - 0.5) * 2.0;
          float time = age * 13.0 + phase;
          float arc = 0.18 * y * sin(time + y * 7.8) + 0.11 * y * sin(time * 0.57 - y * 12.0);
          float ripple = sin(time * 1.25 + y * 16.0 + x * 7.0) * 0.10 * y;
          float width = (0.69 - 0.57 * y) * (0.83 + 0.16 * sin(time - y * 8.0));
          float core = 1.0 - smoothstep(0.17, 1.0, abs(x - arc + ripple) / max(width, 0.05));
          float tipLength = 0.78 + 0.13 * sin(time * 0.64 + x * 4.0);
          float body = core * smoothstep(0.0, 0.19, y) * (1.0 - smoothstep(0.36, tipLength, y));
          float fork = exp(-abs(x + 0.24 + 0.11 * sin(time * 0.83 - y * 10.0)) * (5.0 + 8.0 * y))
            * smoothstep(0.09, 0.32, y) * (1.0 - smoothstep(0.42, 0.72, y));
          float alpha = min(0.86, body + 0.46 * fork) * heat;
          vec3 hot = mix(vec3(4.9, 2.7, 0.49), vec3(3.4, 0.46, 0.036),
            smoothstep(0.09, 0.76, y) + (1.0 - core) * 0.13);
          gl_FragColor = vec4(hot, alpha);
        }
      `
    }))
    flame.frustumCulled = false
    flame.renderOrder = 6
    group.add(flame)

    const embers = new THREE.Points(emberGeometry, new THREE.ShaderMaterial({
      uniforms: { age, heat, size, phase },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float seed;
        uniform float size;
        uniform float age;
        uniform float heat;
        uniform float phase;
        varying float life;
        varying float tint;
        void main() {
          float travel = fract(age * (0.81 + 0.35 * seed) - seed + 12.0);
          float angle = seed * 53.1 + phase + travel * 2.7;
          float radius = size * (0.3 + 0.86 * travel) * fract(seed * 6.13 + 0.3);
          vec3 offset = vec3(cos(angle)*radius, size*(0.32 + travel*3.15), sin(angle)*radius);
          vec4 center = modelViewMatrix * vec4(offset, 1.0);
          gl_Position = projectionMatrix * center;
          gl_PointSize = clamp((1.5 + 5.4 * (1.0 - travel)) * 2.5 / -center.z, 1.0, 8.0);
          life = heat * (1.0 - travel) * smoothstep(0.0, 0.13, travel);
          tint = seed;
        }
      `,
      fragmentShader: `
        varying float life;
        varying float tint;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float alpha = exp(-r*r*3.5) * (1.0 - smoothstep(0.62, 1.0, r)) * life;
          gl_FragColor = vec4(mix(vec3(3.8, 0.54, 0.045), vec3(4.4, 2.55, 0.52), tint), alpha);
        }
      `
    }))
    embers.frustumCulled = false
    embers.renderOrder = 7
    group.add(embers)
    return {
      update(position, elapsed, intensity) {
        group.position.copy(position)
        age.value = elapsed
        heat.value = THREE.MathUtils.smoothstep(elapsed, 0, 0.27) * intensity
      },
      dispose() {
        group.removeFromParent()
        flame.material.dispose()
        embers.material.dispose()
      }
    }
  }
}

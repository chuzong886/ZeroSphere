import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export const starBloom = { strength: 0.35, radius: 0.76, threshold: 2.8 }

export interface StarfieldPipeline {
  composer: EffectComposer
  bloom: UnrealBloomPass
  setRedBloom: (heat: number, pulse?: number) => void
}

export function createStarfieldPipeline(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): StarfieldPipeline {
  const composer = new EffectComposer(renderer)
  const bloom = new UnrealBloomPass(renderer.getSize(new THREE.Vector2()), starBloom.strength, starBloom.radius, starBloom.threshold)
  ;(bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth.value = 0.65
  const redBloomGain = { value: 0 }
  ;(bloom.highPassUniforms as Record<string, THREE.IUniform>).redBloomGain = redBloomGain
  const filter = bloom.materialHighPassFilter
  filter.fragmentShader = `uniform float redBloomGain;\n${filter.fragmentShader}`.replace(
    'float v = luminance( texel.xyz );',
    `float redExcess = max(0.0, texel.r - max(texel.g, texel.b) * 1.55);
     float v = max(luminance(texel.xyz), redExcess * redBloomGain);`)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  return {
    composer,
    bloom,
    setRedBloom(heat: number, pulse = 0) {
      redBloomGain.value = 3.6 * heat + 0.7 * pulse
    }
  }
}

export function enhanceStarfield(dome: THREE.Object3D | null | undefined): (dt: number) => void {
  const clock = { value: 0 }
  dome?.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.MeshBasicMaterial
    if (!material.isMeshBasicMaterial || !material.map) return
    material.onBeforeCompile = (shader) => {
      shader.uniforms.dreamSkyTime = clock
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', `
        uniform float dreamSkyTime;

        float skyNoise(vec2 p) {
          vec2 cell = floor(p);
          vec2 f = fract(p);
          vec2 s = f*f*(3.0-2.0*f);
          vec4 seed = vec4(
            dot(cell, vec2(127.1, 311.7)),
            dot(cell+vec2(1.0, 0.0), vec2(127.1, 311.7)),
            dot(cell+vec2(0.0, 1.0), vec2(127.1, 311.7)),
            dot(cell+vec2(1.0, 1.0), vec2(127.1, 311.7))
          );
          vec4 v = fract(sin(seed)*43758.5453);
          return mix(mix(v.x,v.y,s.x), mix(v.z,v.w,s.x), s.y);
        }

        void main() {
      `).replace('#include <map_fragment>', `
        #include <map_fragment>
        vec2 skyUV = vMapUv;
        float longitude = skyUV.x * 6.2831853;
        vec2 field = vec2(cos(longitude)*4.5, sin(longitude)*4.5 + skyUV.y*15.0);
        float broad = skyNoise(field);
        float fine = skyNoise(field*2.1 + vec2(9.2, 3.7));
        float band = 0.50 + 0.14*sin(longitude + 1.0);
        float offset = (skyUV.y - band + (broad - 0.5)*0.14) / 0.17;
        float dust = exp(-offset*offset) * pow(0.70*broad + 0.30*fine, 2.35);
        vec3 tint = mix(vec3(0.018, 0.039, 0.090), vec3(0.069, 0.025, 0.088), fine);
        float drift = dreamSkyTime * 0.15;
        float fold = skyNoise(field * 1.15 + vec2(drift * 0.22, -drift * 0.16));
        float veilY = 0.557 + 0.043*sin(2.0*longitude - 0.96 + drift * 0.24)
          + 0.017*sin(5.0*longitude + drift * 0.45);
        float veilOffset = (skyUV.y - veilY + (fold - 0.5)*0.035) / 0.047;
        float veil = exp(-veilOffset*veilOffset) * mix(0.10, 0.58, fold*fold);
        float hue = smoothstep(0.16, 0.82, 0.5 + 0.5*sin(3.0*longitude - drift * 0.28));
        vec3 veilColor = mix(vec3(0.026, 0.12, 0.19), vec3(0.14, 0.042, 0.19), hue);
        float brightness = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float starlight = smoothstep(0.20, 0.81, brightness);
        vec3 starTint = mix(vec3(0.68, 0.82, 1.0), vec3(1.0, 0.84, 0.68),
          smoothstep(0.40, 0.78, fine));
        float twinkle = 0.88 + 0.21*sin(dreamSkyTime * (0.68 + 0.9 * fine) + 29.0 * broad);

        float passTime = mod(dreamSkyTime + 8.0, 13.0);
        float progress = clamp(passTime / 2.3, 0.0, 1.0);
        vec2 meteorHead = vec2(0.286, 0.561) + vec2(0.019, 0.016) * progress;
        vec2 toMeteor = vec2((skyUV.x - meteorHead.x) * 2.0, skyUV.y - meteorHead.y);
        vec2 track = normalize(vec2(0.038, 0.016));
        float tail = -dot(toMeteor, track);
        float crossTrack = abs(dot(toMeteor, vec2(-track.y, track.x)));
        float envelope = smoothstep(0.0, 0.20, progress) * (1.0 - smoothstep(0.58, 1.0, progress));
        float streak = exp(-crossTrack * 2050.0) * exp(-max(tail, 0.0) * 245.0)
          * smoothstep(-0.001, 0.001, tail);
        float meteor = envelope * min(1.0, streak + 0.5 * exp(-length(toMeteor) * 1100.0));
        diffuseColor.rgb = diffuseColor.rgb * 0.70 + tint*dust*0.85 + veilColor*veil
          + starTint * (5.6 * twinkle) * starlight * starlight + vec3(0.86, 1.2, 2.0) * meteor;
      `)
    }
    material.needsUpdate = true
  })
  return (dt) => { clock.value += dt }
}
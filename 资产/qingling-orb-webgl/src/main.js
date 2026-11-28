import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.querySelector('#scene');
const toolbar = document.querySelector('#controls');
const status = document.querySelector('#status');
const playButton = document.querySelector('#play');
const assetButtons = document.querySelector('#asset-buttons');
const assetsUrl = new URL('../assets/', import.meta.url);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#060b18');
const environment = new RoomEnvironment();
const pmrem = new THREE.PMREMGenerator(renderer);
const environmentTarget = pmrem.fromScene(environment, 0.08);
scene.environment = environmentTarget.texture;
scene.environmentIntensity = 0.55;
environment.dispose();
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.02, 100);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.enablePan = false;
controls.maxDistance = 12;
controls.minDistance = 0.8;
const loader = new GLTFLoader();
let current = null;
let loadId = 0;

function disposeModel(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of [object.material].flat().filter(Boolean)) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  const images = new Set();
  for (const texture of textures) {
    images.add(texture.source.data);
    texture.dispose();
  }
  for (const image of images) image?.close?.();
}

function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height;
  const baseFov = current?.fov ?? 36;
  const referenceAspect = current?.aspect ?? 16 / 9;
  const verticalTangent = Math.tan(THREE.MathUtils.degToRad(baseFov / 2));
  const fit = Math.max(1, Math.min(referenceAspect, 1.25) / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(verticalTangent * fit));
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

function resetCamera() {
  if (!current) return;
  camera.position.copy(current.position);
  controls.target.copy(current.target);
  controls.update();
}

async function showAsset(asset, button) {
  const request = ++loadId;
  status.hidden = false;
  status.textContent = `正在加载${asset.label}…`;
  let gltf;
  try {
    gltf = await loader.loadAsync(new URL(asset.file, assetsUrl).href);
    if (request !== loadId) {
      disposeModel(gltf.scene);
      return;
    }
    const subject = gltf.scene.getObjectByName(asset.subjectNode);
    if (!subject) throw new Error(`缺少主体节点 ${asset.subjectNode}`);
    const modelCamera = gltf.cameras[0];
    gltf.scene.updateMatrixWorld(true);
    const target = new THREE.Vector3(...asset.focus);
    const position = modelCamera?.getWorldPosition(new THREE.Vector3())
      ?? target.clone().add(new THREE.Vector3(1.4, 1, 2.8));
    const clip = asset.animation && THREE.AnimationClip.findByName(gltf.animations, asset.animation.clip);
    if (asset.animation && !clip) throw new Error(`缺少动画 ${asset.animation.clip}`);
    const mixer = clip ? new THREE.AnimationMixer(gltf.scene) : null;
    const action = mixer?.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity).play();
    if (current) {
      current.mixer?.stopAllAction();
      current.mixer?.uncacheRoot(current.scene);
      current.scene.removeFromParent();
      disposeModel(current.scene);
    }
    current = { scene: gltf.scene, target, position, mixer, action,
      fov: modelCamera?.fov ?? 36, aspect: modelCamera?.aspect ?? 16 / 9 };
    scene.add(gltf.scene);
    resetCamera();
    resize();
    for (const item of assetButtons.children) item.setAttribute('aria-pressed', String(item === button));
    toolbar.hidden = false;
    playButton.hidden = !action;
    playButton.textContent = '暂停动画';
    status.hidden = true;
    canvas.dataset.activeAsset = asset.id;
  } catch (error) {
    if (gltf && gltf.scene !== current?.scene) disposeModel(gltf.scene);
    if (request !== loadId) return;
    console.error(error);
    status.textContent = `${asset.label}加载失败。请检查资源清单和 GLB 文件。`;
  }
}

playButton.addEventListener('click', () => {
  if (!current?.action) return;
  current.action.paused = !current.action.paused;
  playButton.textContent = current.action.paused ? '播放动画' : '暂停动画';
});
document.querySelector('#reset').addEventListener('click', resetCamera);
new ResizeObserver(resize).observe(canvas);

const response = await fetch(new URL('manifest.json', assetsUrl));
if (!response.ok) throw new Error(`资源清单 HTTP ${response.status}`);
const assets = await response.json();
if (!assets.length) throw new Error('资源清单为空');
for (const asset of assets) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = asset.label;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => showAsset(asset, button));
  assetButtons.append(button);
}
showAsset(assets[0], assetButtons.firstElementChild);

let previousTime;
renderer.setAnimationLoop((time) => {
  const deltaSeconds = previousTime == null ? 0 : Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  current?.mixer?.update(deltaSeconds);
  controls.update();
  renderer.render(scene, camera);
});

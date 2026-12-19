import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadModel, loadTexture, type BedrockModel } from './bedrock';
import { nombreAnimacion } from './site';

const PREFERIDAS = ['ground_idle', 'battle_idle', 'idle', 'float', 'air_idle', 'water_idle'];

export async function mountViewer(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas');
  const stage = root.querySelector<HTMLElement>('[data-stage]');
  const animBar = root.querySelector<HTMLElement>('[data-anims]');
  const status = root.querySelector<HTMLElement>('[data-status]');
  const shinyBtn = root.querySelector<HTMLButtonElement>('[data-shiny]');
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]');
  if (!canvas || !stage) return;

  const modelUrl = root.dataset.model;
  const animUrl = root.dataset.anim || undefined;
  const textureUrl = root.dataset.texture;
  const shinyUrl = root.dataset.shiny || undefined;
  if (!modelUrl || !textureUrl) return;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    fail('Tu navegador no soporta WebGL');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 4000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a86a8, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(3, 6, 5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7);
  fill.position.set(-4, 2, -4);
  scene.add(fill);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.7;

  let model: BedrockModel | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  let action: THREE.AnimationAction | null = null;
  let materials: THREE.MeshLambertMaterial[] = [];
  let running = true;

  function fail(message: string) {
    if (status) status.textContent = message;
    status?.classList.remove('hidden');
  }

  function frame() {
    if (!model) return;
    const { size } = model;
    const maxDim = Math.max(size.x, size.y, size.z);
    const dist = (maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.38;
    controls.target.set(0, size.y * 0.42, 0);
    camera.position.set(dist * 0.22, size.y * 0.52, dist);
    controls.minDistance = dist * 0.45;
    controls.maxDistance = dist * 3.2;
    controls.update();
  }

  function play(name: string) {
    if (!mixer || !model?.clips[name]) return;
    action?.stop();
    action = mixer.clipAction(model.clips[name]);
    action.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    animBar?.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('bg-pink', b.dataset.anim === name);
    });
  }

  try {
    model = await loadModel(modelUrl, textureUrl, animUrl);
  } catch (err) {
    console.error(err);
    fail('No se pudo cargar el modelo');
    return;
  }

  // Los modelos de Cobblemon miran hacia -Z
  model.group.rotation.y = Math.PI;
  scene.add(model.group);

  model.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshLambertMaterial) {
      if (!materials.includes(obj.material)) materials.push(obj.material);
    }
  });

  status?.classList.add('hidden');
  frame();

  const clips = Object.keys(model.clips);
  if (clips.length) {
    mixer = new THREE.AnimationMixer(model.group);
    const orden = [
      ...PREFERIDAS.filter((n) => clips.includes(n)),
      ...clips.filter((n) => !PREFERIDAS.includes(n)).sort(),
    ];
    for (const name of orden) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip hover:bg-pink/40';
      btn.dataset.anim = name;
      btn.textContent = nombreAnimacion(name);
      btn.addEventListener('click', () => play(name));
      animBar?.append(btn);
    }
    play(orden[0]);
  }

  let shinyOn = false;
  let normalTex: THREE.Texture | null = null;
  let shinyTex: THREE.Texture | null = null;
  shinyBtn?.addEventListener('click', async () => {
    if (!shinyUrl) return;
    shinyOn = !shinyOn;
    try {
      if (shinyOn) {
        shinyTex ??= await loadTexture(shinyUrl);
        for (const m of materials) m.map = shinyTex;
      } else {
        normalTex ??= materials[0]?.map ?? null;
        for (const m of materials) m.map = normalTex;
      }
      for (const m of materials) m.needsUpdate = true;
      shinyBtn.classList.toggle('bg-sun', shinyOn);
    } catch {
      shinyOn = false;
    }
  });

  resetBtn?.addEventListener('click', () => {
    frame();
    controls.autoRotate = true;
  });

  // Pausa el giro automático al interactuar y lo retoma después
  let idleTimer: number | undefined;
  const pauseAuto = () => {
    controls.autoRotate = false;
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => (controls.autoRotate = true), 5000);
  };
  canvas.addEventListener('pointerdown', pauseAuto);
  canvas.addEventListener('wheel', pauseAuto, { passive: true });

  const resize = () => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    if (!running) return;
    const dt = Math.min(clock.getDelta(), 0.1);
    controls.update();
    mixer?.update(dt);
    renderer.render(scene, camera);
  });

  const io = new IntersectionObserver((entries) => {
    running = entries[0]?.isIntersecting ?? true;
    if (running) clock.getDelta();
  });
  io.observe(root);

  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
  });

  window.addEventListener(
    'pagehide',
    () => {
      renderer.setAnimationLoop(null);
      io.disconnect();
      mixer?.stopAllAction();
      model?.dispose();
      renderer.dispose();
    },
    { once: true }
  );
}

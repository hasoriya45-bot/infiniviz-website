/**
 * INFINIVIZ Section 04 — "Step inside. Look around."
 * A photorealistic interior built entirely in code with Three.js (WebGL).
 *
 *   360°         look around from six viewpoints (drag, pinch/scroll to zoom)
 *   Walkthrough  first person: drag to look, WASD/arrows or the on-screen pad, click the floor to walk there
 *   Free camera  orbit a dollhouse cut-away of the whole apartment
 *   Photo        in 360° and walkthrough, the view refines to a path-traced image while the camera is still
 *   Materials    floor, walls, sofa, worktop, cabinetry
 *   Lighting     morning, afternoon, golden hour, evening; lamp dimmer and colour temperature; exposure
 *
 * Real time: 4K scanned PBR materials (KTX2), sun + sky through the glazing, soft shadows, an interior
 * light probe captured from the room (two bounces), GTAO, bloom, AgX tone mapping, a photographic grade.
 * Photo: three-gpu-pathtracer — physically based global illumination, with each glazing bay acting as a
 * sky portal so the interior converges quickly.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createMaterials, kelvin, ASSETS } from './materials.js';
import { buildInterior, ROOM, DOOR, VIEWS } from './scene.js';
import { createPost } from './post.js';
import { webglSupport, showViewerFallback } from '../viewer-fallback.js';

const ICON = {
  full: '<svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg>',
  reset: '<svg viewBox="0 0 16 16"><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2 2v3h3"/></svg>',
  help: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5"/><path d="M6.3 6.2a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.9.7-.9 1.3v.4"/><path d="M8 11.6v.2"/></svg>',
  up: '<svg viewBox="0 0 16 16"><path d="M8 13V3M4 7l4-4 4 4"/></svg>',
  down: '<svg viewBox="0 0 16 16"><path d="M8 3v10M4 9l4 4 4-4"/></svg>',
  left: '<svg viewBox="0 0 16 16"><path d="M13 8H3M7 4L3 8l4 4"/></svg>',
  right: '<svg viewBox="0 0 16 16"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
};

/**
 * Light presets. Sun elevation in degrees; az = horizontal direction towards the sun (outside is −z).
 * wb = the camera's white balance in kelvin: an interior photographer shoots lamp-lit rooms at about
 * 3300 K, so 2700 K lamps read warm white instead of deep orange.
 */
const PRESETS = {
  morning:   { label: 'Morning', elev: 24, az: [-0.62, -0.78], sunColor: 0xffeedb, sun: 7, sky: 2, plate: 2.4, exposure: 0.9, lamps: 0, accents: 0, wb: 6500 },
  afternoon: { label: 'Afternoon', elev: 32, az: [0.62, -0.78], sunColor: 0xfff3e2, sun: 7.5, sky: 2.2, plate: 2.6, exposure: 0.85, lamps: 0, accents: 0, wb: 6500 },
  golden:    { label: 'Golden hour', elev: 10, az: [0.82, -0.57], sunColor: 0xffb36e, sun: 5.5, sky: 1, plate: 1.2, exposure: 1.05, lamps: 0.35, accents: 0.3, wb: 4500 },
  evening:   { label: 'Evening', elev: 10, az: [0.82, -0.57], sunColor: 0xffb36e, sun: 0, sky: 0.08, plate: 0.09, exposure: 0.95, lamps: 1, accents: 1, wb: 3300 },
};
/** Lamp colour as the camera records it: blackbody colour divided by the white-balance colour. */
function balancedLamp(k, wb) {
  const c = kelvin(k), w = kelvin(wb);
  c.setRGB(c.r / Math.max(w.r, 1e-3), c.g / Math.max(w.g, 1e-3), c.b / Math.max(w.b, 1e-3));
  const m = Math.max(c.r, c.g, c.b);
  return c.multiplyScalar(1 / m);
}
const SLOTS = {
  floor: { label: 'Floor', options: [['oakFloor', 'White oak', '#cdb498'], ['mochaFloor', 'Smoked oak', '#7d6a58']] },
  walls: { label: 'Walls', options: [['plaster', 'Warm white', '#e8e2d9'], ['plasterGreige', 'Greige', '#c9beb0']] },
  sofa: { label: 'Sofa', options: [['woolHerringbone', 'Grey wool', '#a8a39b'], ['linenOat', 'Oat linen', '#d8cbb6']] },
  worktop: { label: 'Worktop', options: [['marble', 'Carrara marble', '#e9e9e6'], ['travertine', 'Travertine', '#d6c7ad']] },
  cabinetry: { label: 'Joinery', options: [['walnut', 'Walnut', '#6b4a33'], ['blackOak', 'Black oak', '#2c2824']] },
};
const PHOTO_EV = 0.6;

export async function createInteriorViewer(root, { title = 'InfiniViz Residence' } = {}) {
  if (!webglSupport()) { showViewerFallback(root, 'no-webgl'); return null; }
  const params = new URLSearchParams(location.search);
  const coarse = matchMedia('(pointer: coarse)').matches;
  const phone = params.get('tier') === 'mobile' || (params.get('tier') !== 'desktop' && coarse);
  const Q = phone
    ? { tier: 'mobile', dpr: Math.min(devicePixelRatio, 2), shadow: 2048, ptScale: 0.5, ptPixels: 0.35e6, ptTex: 512, plate: '4k', samples: 300, bounces: 3, tiles: 3, probe: 128 }
    : { tier: 'desktop', dpr: Math.min(devicePixelRatio, 2), shadow: 4096, ptScale: 1, ptPixels: 1.6e6, ptTex: 1536, plate: '8k', samples: 1024, bounces: 4, tiles: 2, probe: 256 };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status = { status: 'starting', views: VIEWS.length, panoramasLoaded: 0, model: 'Three.js interior (built in code)', errors: [] };
  const setStatus = (s, detail) => { status.status = s; root.dataset.status = s; if (detail) root.dataset.detail = detail; };

  /* ---------------------------------------------------------------- renderer */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  } catch (e) { showViewerFallback(root, 'renderer', e?.message || e); return null; }
  renderer.setPixelRatio(Q.dpr);
  // Photo mode packs every material texture into one array (1536² × ~56 layers ≈ 500 MB). Integrated and
  // mobile-class GPUs share system memory, so they get 1024² (≈ 220 MB); the path tracer resamples anyway.
  try {
    const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    if (Q.tier === 'desktop' && /Intel|UHD|Iris|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Microsoft Basic/i.test(gpu)) Q.ptTex = 1024;
  } catch { /* keep the default */ }
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  RectAreaLightUniformsLib.init();
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'Interactive 3D interior. Drag to look around.');
  canvas.tabIndex = 0;

  /* ---------------------------------------------------------------- UI */
  root.classList.add('is-project');
  root.classList.remove('is-idle');
  root.querySelectorAll('.viewer-ui, .viewer-activate, .viewer-loading, .viewer-fade').forEach((n) => n.remove());
  root.prepend(canvas);
  const lead = document.querySelector('[data-exp-lead]');
  if (lead) lead.textContent = `${title}: an open-plan living, dining and kitchen space built entirely in code with Three.js, with 4K scanned materials, real-time light and an in-browser path-traced Photo mode. Choose a viewpoint, step inside and walk around, or orbit the whole apartment.`;
  const metaModel = document.querySelector('[data-exp-model]');
  if (metaModel) metaModel.textContent = 'Built in code with Three.js (WebGL). Materials and selected furniture are CC0 scans from Poly Haven and ambientCG. A studio showcase, not a client project.';
  root.insertAdjacentHTML('beforeend', `
    <div class="pv-fade" data-iv-fade aria-hidden="true"></div>
    <div class="pv-ui">
      <div class="pv-top">
        <p class="pv-title"><b>${title}</b><span data-iv-viewname></span></p>
        <div class="vu-group pv-modes" role="tablist" aria-label="Viewing mode">
          <button class="vu-btn" type="button" role="tab" data-iv-mode="pano">360°</button>
          <button class="vu-btn" type="button" role="tab" data-iv-mode="walk">Walkthrough</button>
          <button class="vu-btn" type="button" role="tab" data-iv-mode="orbit">Free camera</button>
        </div>
        <div class="vu-group pv-tools" role="group" aria-label="Tools">
          <button class="vu-btn" type="button" data-iv-panel="materials" aria-pressed="false">Materials</button>
          <button class="vu-btn" type="button" data-iv-panel="lighting" aria-pressed="false">Lighting</button>
          <button class="vu-btn" type="button" data-iv-photo aria-pressed="false" title="Path-traced photo quality while the camera is still">Photo</button>
          <button class="vu-btn vu-icon" type="button" data-iv-panel="help" aria-pressed="false" aria-label="Help">${ICON.help}</button>
          <button class="vu-btn vu-icon" type="button" data-iv-reset aria-label="Reset view">${ICON.reset}</button>
          <button class="vu-btn vu-icon" type="button" data-iv-full aria-label="Full screen">${ICON.full}</button>
        </div>
      </div>
      <div class="pv-panel" data-iv-panelbox hidden></div>
      <div class="pv-views" role="group" aria-label="Viewpoints">
        ${VIEWS.map((v, i) => `<button class="pv-view" type="button" data-iv-view="${i}" aria-pressed="false" title="${v.label}"><canvas width="264" height="132" aria-hidden="true"></canvas><span><i>${String(i + 1).padStart(2, '0')}</i>${v.label}</span></button>`).join('')}
      </div>
      <div class="vu-pad pv-pad" role="group" aria-label="Move">
        <button class="vu-btn vu-icon" type="button" data-move="fwd" aria-label="Walk forward">${ICON.up}</button>
        <button class="vu-btn vu-icon" type="button" data-move="left" aria-label="Turn left">${ICON.left}</button>
        <button class="vu-btn vu-icon" type="button" data-move="back" aria-label="Walk back">${ICON.down}</button>
        <button class="vu-btn vu-icon" type="button" data-move="right" aria-label="Turn right">${ICON.right}</button>
      </div>
      <p class="iv-hud" data-iv-hud hidden></p>
      <div class="pv-progress is-indeterminate" data-iv-progress><i></i><span>Loading the interior</span></div>
    </div>`);
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const progressEl = $('[data-iv-progress]'), hud = $('[data-iv-hud]'), fadeEl = $('[data-iv-fade]');
  const setProgress = (p, label) => {
    progressEl.hidden = false;
    progressEl.classList.toggle('is-indeterminate', p == null);
    if (p != null) progressEl.querySelector('i').style.transform = `scaleX(${p})`;
    if (label) progressEl.querySelector('span').textContent = label;
  };
  const fadeTo = (on) => new Promise((r) => { if (reduceMotion) return r(); fadeEl.classList.toggle('is-on', on); setTimeout(r, 270); });

  /* ---------------------------------------------------------------- scene */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.03, 120);
  const manager = new THREE.LoadingManager();
  manager.onProgress = (url, loaded, total) => {
    if (root.classList.contains('is-ready')) return; // the background 4K upgrade loads quietly
    setProgress(loaded / total, `Loading 4K materials · ${Math.round((loaded / total) * 100)}%`);
  };
  const mats = createMaterials(renderer, { tier: Q.tier, manager });
  const mat = mats.lib;
  const built = buildInterior(mat);
  scene.add(built.root);
  const { lights, obstacles, cutaway, slots } = built;

  // sun, shadows
  const sun = new THREE.DirectionalLight(0xfff4e6, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.015; sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 50 });
  scene.add(sun, sun.target);
  const pendantLights = [];
  const hallLight = new THREE.PointLight(0xffd2a0, 0, 0, 2);
  hallLight.position.set((DOOR.minX + DOOR.maxX) / 2, 2.4, ROOM.maxZ + 0.2 + DOOR.hallDepth / 2);
  scene.add(hallLight);

  // scanned models
  const gltf = new GLTFLoader(manager).setKTX2Loader(mats.ktx2);
  const modelCache = new Map();
  const loadModel = (id) => {
    if (!modelCache.has(id)) modelCache.set(id, gltf.loadAsync(`${ASSETS}models/${id}/${id}.gltf`).then((g) => g.scene));
    return modelCache.get(id);
  };
  const pendantGlass = [];
  const modelsReady = Promise.all(built.placements.map(async ([id, x, y, z, ry, opt = {}]) => {
    const src = await loadModel(id);
    const m = src.clone(true);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3());
    const holder = new THREE.Group(); holder.name = id;
    m.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    holder.add(m);
    if (opt.height) holder.scale.setScalar(opt.height / size.y);
    let yy = y;
    if (y === 'ceiling') {
      const drop = Math.max(size.y, opt.drop || size.y);
      holder.scale.setScalar(drop / size.y);
      yy = ROOM.height - drop;
      m.traverse((o) => { if (o.isMesh && /glass|bulb|shade|globe/i.test(o.material?.name || o.name)) pendantGlass.push(o.material); });
      const l = new THREE.PointLight(0xffd2a0, 0, 0, 2);
      l.position.set(x, yy + 0.14, z);
      pendantLights.push(l); scene.add(l);
    }
    holder.position.set(x, yy, z);
    holder.rotation.y = ry;
    if (opt.lean) holder.rotation.x = -0.12;
    if (opt.obstacle) obstacles.push([x - opt.obstacle, z - opt.obstacle, x + opt.obstacle, z + opt.obstacle]);
    scene.add(holder);
  }));

  // sky: sharp garden backplate seen through the glazing
  let plate = null;
  const plateReady = new THREE.TextureLoader(manager).loadAsync(`${ASSETS}sky/garden_${Q.plate}.jpg`).then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    plate = t;
  });
  // tiny neutral environment for the path tracer (it lights nothing; the windows are the sky)
  const ptEnv = new THREE.DataTexture(new Float32Array(64 * 32 * 4).fill(0.5), 64, 32, THREE.RGBAFormat, THREE.FloatType);
  ptEnv.mapping = THREE.EquirectangularReflectionMapping; ptEnv.needsUpdate = true;

  /* ---------------------------------------------------------------- interior light probe (real time) */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cubeRT = new THREE.WebGLCubeRenderTarget(Q.probe, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.05, 60, cubeRT);
  cubeCam.position.set(0, 1.4, -0.6);
  scene.add(cubeCam);
  let probe = null;
  const glassMeshes = [];
  function bakeProbe() {
    const bg = scene.background;
    glassMeshes.forEach((g) => (g.visible = false));
    scene.environment = null;
    cubeCam.update(renderer, scene);
    const first = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = first.texture;
    cubeCam.update(renderer, scene);
    const second = pmrem.fromCubemap(cubeRT.texture);
    first.dispose(); probe?.dispose(); probe = second;
    scene.environment = probe.texture;
    scene.background = bg;
    glassMeshes.forEach((g) => (g.visible = true));
  }

  /* ---------------------------------------------------------------- state */
  const state = { mode: null, view: 0, preset: 'afternoon', dimmer: 0.8, kelvin: 2700, ev: 0, photo: false,
    choice: { floor: 'oakFloor', walls: 'plaster', sofa: 'woolHerringbone', worktop: 'marble', cabinetry: 'walnut' } };

  function applyLighting({ rebake = true } = {}) {
    const p = PRESETS[state.preset];
    const e = THREE.MathUtils.degToRad(p.elev), h = Math.hypot(p.az[0], p.az[1]);
    sun.position.set(p.az[0] / h * Math.cos(e), Math.sin(e), p.az[1] / h * Math.cos(e)).multiplyScalar(25);
    sun.target.position.set(0, 0, -0.5);
    sun.color.set(p.sunColor); sun.intensity = p.sun; sun.visible = p.sun > 0;
    lights.windows.forEach((l) => { l.intensity = p.sky; l.visible = p.sky > 0; });
    const c = balancedLamp(state.kelvin, p.wb), lamp = p.lamps * state.dimmer, acc = p.accents * state.dimmer;
    pendantLights.forEach((l) => { l.color.copy(c); l.intensity = 14 * lamp; });
    lights.downlights.forEach((l) => { l.color.copy(c); l.intensity = 30 * acc; });
    lights.strips.forEach((l) => { l.color.copy(c); l.intensity = 26 * acc; });
    hallLight.color.copy(c); hallLight.intensity = 6 * Math.max(lamp, 0.15);
    pendantGlass.forEach((m) => { if ('emissive' in m) { m.emissive.copy(c); m.emissiveIntensity = 2.2 * lamp; } });
    mat.downlightLens.emissive.copy(c); mat.downlightLens.emissiveIntensity = 3 * acc;
    setExposure(false);
    if (state.mode !== 'orbit') { scene.background = plate; scene.backgroundIntensity = p.plate; }
    mat.curtainLinen.transmission = 0;
    mat.curtainLinen.emissiveIntensity = 0.06 * p.sky;
    if (rebake) bakeProbe();
    if (state.photo) syncPathTracer();
    requestRender();
  }

  function applyMaterials() {
    for (const [slot, list] of Object.entries(slots)) list.forEach((m) => { m.material = mat[state.choice[slot]]; });
    bakeProbe();
    if (state.photo && pt) { pathTracingState(true); pt.setScene(scene, camera); pathTracingState(false); syncPathTracer(); }
    requestRender();
  }

  /* ---------------------------------------------------------------- camera: look, walk, orbit */
  const look = { yaw: 0, pitch: 0 };
  const EYE = 1.6, RADIUS = 0.28;
  const setLook = (pos, target) => {
    const d = new THREE.Vector3().subVectors(target, pos);
    look.yaw = Math.atan2(-d.x, -d.z);
    look.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  };
  const applyLook = () => camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  const orbit = new OrbitControls(camera, canvas);
  orbit.enabled = false; orbit.enableDamping = true; orbit.dampingFactor = 0.08;
  orbit.minDistance = 4; orbit.maxDistance = 18; orbit.maxPolarAngle = 1.32;
  orbit.target.set(0, 0.6, -0.2);
  orbit.addEventListener('change', () => { if (state.mode === 'orbit') { updateCutaway(); requestRender(); } });

  /** Walkthrough collision: room bounds (plus the doorway into the hall) and furniture footprints. */
  function clampToRoom(p) {
    const inDoor = p.x > DOOR.minX + RADIUS && p.x < DOOR.maxX - RADIUS;
    p.x = THREE.MathUtils.clamp(p.x, ROOM.minX + RADIUS, ROOM.maxX - RADIUS);
    p.z = THREE.MathUtils.clamp(p.z, ROOM.minZ + RADIUS, inDoor ? ROOM.maxZ + 0.2 + DOOR.hallDepth - RADIUS : ROOM.maxZ - RADIUS);
    if (p.z > ROOM.maxZ - RADIUS) p.x = THREE.MathUtils.clamp(p.x, DOOR.minX + RADIUS, DOOR.maxX - RADIUS);
    return p;
  }
  const grown = ([x0, z0, x1, z1]) => [x0 - RADIUS, z0 - RADIUS, x1 + RADIUS, z1 + RADIUS];
  const inBox = (p, [a, b, c, d]) => p.x > a && p.x < c && p.z > b && p.z < d;
  const blocked = (p) => obstacles.some((o) => inBox(p, grown(o)));
  /** Push the eye out of furniture by the shortest route that is actually free (furniture can stand
   *  closer together than the walker is wide, e.g. the sofa and the coffee table). */
  function collide(p) {
    clampToRoom(p);
    for (let pass = 0; pass < 4; pass++) {
      const hit = obstacles.find((o) => inBox(p, grown(o)));
      if (!hit) break;
      const [ax0, az0, ax1, az1] = grown(hit), e = 0.001;
      const exits = [[ax0 - e, p.z], [ax1 + e, p.z], [p.x, az0 - e], [p.x, az1 + e]]
        .map(([x, z]) => clampToRoom(new THREE.Vector3(x, p.y, z)))
        .sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p));
      p.copy(exits.find((c) => !blocked(c)) || exits[0]);
    }
    return p;
  }

  /** Dollhouse cut-away: hide the ceiling and every wall between the camera and the room. */
  function updateCutaway(on = state.mode === 'orbit') {
    cutaway.ceiling.forEach((c) => (c.visible = !on));
    cutaway.walls.forEach((w) => {
      if (!on) { w.visible = true; return; }
      const [fx, fz] = w.userData.facing;
      const c = new THREE.Box3().setFromObject(w).getCenter(new THREE.Vector3());
      w.visible = (camera.position.x - c.x) * fx + (camera.position.z - c.z) * fz < 0;
    });
  }

  let tween = null;
  function tweenCamera(toPos, toYaw, toPitch, toFov, dur = 900) {
    const from = { p: camera.position.clone(), yaw: look.yaw, pitch: look.pitch, fov: camera.fov };
    let dyaw = toYaw - from.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    tween = { from, to: { p: toPos.clone(), yaw: from.yaw + dyaw, pitch: toPitch, fov: toFov }, t0: performance.now(), dur: reduceMotion ? 1 : dur };
  }
  const fovFor = (fov) => (camera.aspect < 1 ? Math.min(85, fov * (1 + (1 - camera.aspect) * 0.9)) : fov);

  async function goView(i, { instant = false } = {}) {
    state.view = i;
    const v = VIEWS[i];
    $$('[data-iv-view]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.ivView === i)));
    $('[data-iv-viewname]').textContent = ` · ${v.label}`;
    const pos = new THREE.Vector3(...v.pos), target = new THREE.Vector3(...v.target);
    if (state.mode === 'walk') { pos.y = EYE; collide(pos); } // e.g. "From the sofa" would start inside the sofa
    const d = new THREE.Vector3().subVectors(target, pos);
    const yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    if (state.mode === 'orbit') await setMode('pano', { keepView: true });
    if (instant) { camera.position.copy(pos); look.yaw = yaw; look.pitch = pitch; camera.fov = fovFor(v.fov); camera.updateProjectionMatrix(); applyLook(); onCameraMoved(); return; }
    await fadeTo(true);
    camera.position.copy(pos); look.yaw = yaw; look.pitch = pitch; camera.fov = fovFor(v.fov); camera.updateProjectionMatrix(); applyLook();
    onCameraMoved();
    await fadeTo(false);
  }

  async function setMode(m, { keepView = false } = {}) {
    if (state.mode === m) return;
    const prev = state.mode;
    if (prev) await fadeTo(true);
    state.mode = m;
    root.dataset.mode = m;
    $$('[data-iv-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ivMode === m)));
    orbit.enabled = m === 'orbit';
    $('[data-iv-photo]').disabled = m === 'orbit';
    if (m === 'orbit') {
      if (state.photo) await setPhoto(false);
      camera.fov = 40; camera.updateProjectionMatrix();
      camera.position.set(7, 8.5, 9.5);
      orbit.target.set(0, 0.6, -0.2);
      orbit.update();
      scene.background = new THREE.Color(0x1b1915);
      updateCutaway(true);
    } else {
      updateCutaway(false);
      if (prev === 'orbit' || !prev) { scene.background = plate; scene.backgroundIntensity = PRESETS[state.preset].plate; }
      if (!keepView && prev === 'orbit') { await goView(state.view, { instant: true }); }
      if (m === 'walk') { camera.position.y = EYE; collide(camera.position); camera.fov = fovFor(68); camera.updateProjectionMatrix(); }
      applyLook();
    }
    onCameraMoved();
    if (prev) await fadeTo(false);
    requestRender();
  }

  /* ---------------------------------------------------------------- pointer, keys, touch */
  let activated = false;
  const activate = () => { if (!activated) { activated = true; root.classList.add('is-active'); } };
  const pointers = new Map();
  let drag = null, pinch0 = null, fov0 = 60;
  canvas.addEventListener('pointerdown', (e) => {
    activate();
    canvas.focus({ preventScroll: true });
    if (state.mode === 'orbit') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0 };
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); fov0 = camera.fov; drag = null; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || state.mode === 'orbit') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch0) {
      const [a, b] = [...pointers.values()];
      camera.fov = THREE.MathUtils.clamp(fov0 * pinch0 / Math.hypot(a.x - b.x, a.y - b.y), 30, 85);
      camera.updateProjectionMatrix(); onCameraMoved(); return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = 0.0042 * (camera.fov / 60);
    look.yaw += dx * k;
    look.pitch = THREE.MathUtils.clamp(look.pitch + dy * k, -1.35, 1.35);
    applyLook(); onCameraMoved();
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch0 = null;
    if (drag && drag.moved < 6 && state.mode === 'walk' && e.type === 'pointerup') walkToPointer(e);
    if (!pointers.size) drag = null;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    if (!activated || state.mode === 'orbit') return;
    e.preventDefault();
    camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.03, 30, 85);
    camera.updateProjectionMatrix(); onCameraMoved();
  }, { passive: false });
  document.addEventListener('pointerdown', (e) => { if (activated && !root.contains(e.target)) { activated = false; root.classList.remove('is-active'); } });

  const raycaster = new THREE.Raycaster();
  const floors = [];
  scene.traverse((o) => { if (o.isMesh && o.userData.slot === 'floor') floors.push(o); });
  function walkToPointer(e) {
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = raycaster.intersectObjects(floors, false)[0];
    if (!hit) return;
    const to = collide(new THREE.Vector3(hit.point.x, EYE, hit.point.z));
    tweenCamera(to, look.yaw, look.pitch, camera.fov, 300 + camera.position.distanceTo(to) * 380);
  }

  const keys = new Set();
  const KEYMAP = { KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  addEventListener('keydown', (e) => {
    if (state.mode !== 'walk' || !activated || e.target.closest?.('input, textarea, select')) return;
    const k = KEYMAP[e.code]; if (!k) return;
    keys.add(k); e.preventDefault();
  });
  addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys.delete(k); });
  addEventListener('blur', () => keys.clear());
  $$('[data-move]').forEach((b) => {
    const k = b.dataset.move;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); activate(); keys.add(k); b.setPointerCapture(e.pointerId); });
    const up = () => keys.delete(k);
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  });

  /* ---------------------------------------------------------------- photo mode (path tracer) */
  let pt = null, ptBuilding = null, ptStart = 0;
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  async function ensurePathTracer() {
    if (pt) return pt;
    if (ptBuilding) return ptBuilding;
    ptBuilding = (async () => {
      setProgress(null, 'Preparing photo mode');
      await nextFrame();
      const { WebGLPathTracer } = await import('three-gpu-pathtracer');
      const tracer = new WebGLPathTracer(renderer);
      tracer.renderToCanvas = false;
      tracer.textureSize.set(Q.ptTex, Q.ptTex);
      // 4 diffuse bounces: the 5th added ~1 % light in this room for 15 % more time per sample
      tracer.bounces = Q.bounces; tracer.transmissiveBounces = 4; tracer.filterGlossyFactor = 0.75;
      tracer.minSamples = 1; tracer.renderDelay = 0; tracer.fadeDuration = 0;
      tracer.renderScale = ptScale(); tracer.tiles.set(Q.tiles, Q.tiles);
      pathTracingState(true);
      tracer.setScene(scene, camera);
      pathTracingState(false);
      progressEl.hidden = true;
      pt = tracer;
      return pt;
    })();
    return ptBuilding;
  }
  /**
   * The path tracer copies lights, materials and environment when it is updated, so the scene is put
   * in its path-tracing state (sun + each glazing bay as a sky portal, translucent curtains, no IBL)
   * only for the upload, then returned to the real-time state, which is shown while the shader
   * compiles and while the camera moves.
   */
  function pathTracingState(on) {
    const p = PRESETS[state.preset];
    lights.windows.forEach((l) => { l.visible = p.sky > 0; l.intensity = p.sky; });
    sun.visible = p.sun > 0;
    mat.curtainLinen.transmission = on ? 0.35 : 0;
    mat.curtainLinen.emissiveIntensity = on ? 0 : 0.06 * p.sky;
    scene.environment = on ? ptEnv : (probe ? probe.texture : null);
    scene.environmentIntensity = on ? 0 : 1;
  }
  /** Path-traced resolution: capped in pixels (a Retina laptop would otherwise trace 5+ Mpx). The
   *  denoiser multiplies the lighting back onto full-resolution albedo, so textures stay sharp. */
  function ptScale() {
    const px = Math.max(1, width * height * Q.dpr * Q.dpr);
    return Math.min(Q.ptScale, Math.sqrt(Q.ptPixels / px));
  }
  function setExposure(photo) {
    renderer.toneMappingExposure = PRESETS[state.preset].exposure * Math.pow(2, state.ev + (photo ? PHOTO_EV : 0));
  }
  function syncPathTracer() {
    if (!pt) return;
    pathTracingState(true);
    pt.updateEnvironment(); pt.updateLights(); pt.updateMaterials(); pt.reset();
    pathTracingState(false);
    post.invalidateGuides();
    ptStart = performance.now();
  }
  async function setPhoto(on) {
    if (on && state.mode === 'orbit') return;
    state.photo = on;
    $('[data-iv-photo]').setAttribute('aria-pressed', String(on));
    root.classList.toggle('is-photo', on);
    hud.hidden = !on;
    if (on) { hud.textContent = 'Photo · preparing the path tracer'; await ensurePathTracer(); syncPathTracer(); }
    else applyLighting();
    requestRender();
  }

  /* ---------------------------------------------------------------- panels */
  const panelBox = $('[data-iv-panelbox]');
  let openPanel = null;
  function renderPanel() {
    $$('[data-iv-panel]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ivPanel === openPanel)));
    panelBox.hidden = !openPanel;
    if (openPanel === 'materials') {
      panelBox.innerHTML = '<h4>Materials</h4>' + Object.entries(SLOTS).map(([slot, s]) => `
        <p class="pv-label">${s.label}</p><div class="pv-chips">${s.options.map(([key, label, sw]) =>
          `<button class="pv-chip" type="button" data-iv-mat="${slot}:${key}" aria-pressed="${state.choice[slot] === key}"><i style="background:${sw}"></i>${label}</button>`).join('')}</div>`).join('')
        + '<p class="pv-note">Every surface is a 4K scanned material (KTX2). Photo mode re-renders the change with path tracing.</p>';
    } else if (openPanel === 'lighting') {
      panelBox.innerHTML = `<h4>Lighting</h4>
        <p class="pv-label">Time of day</p><div class="pv-chips">${Object.entries(PRESETS).map(([k, p]) => `<button class="pv-chip" type="button" data-iv-preset="${k}" aria-pressed="${state.preset === k}">${p.label}</button>`).join('')}</div>
        <label class="iv-range"><span>Lamps <output data-iv-out="dimmer">${Math.round(state.dimmer * 100)}%</output></span><input type="range" min="0" max="100" value="${Math.round(state.dimmer * 100)}" data-iv-range="dimmer"></label>
        <label class="iv-range"><span>Colour temperature <output data-iv-out="kelvin">${state.kelvin} K</output></span><input type="range" min="2200" max="4000" step="100" value="${state.kelvin}" data-iv-range="kelvin"></label>
        <label class="iv-range"><span>Exposure <output data-iv-out="ev">${state.ev.toFixed(1)} EV</output></span><input type="range" min="-2" max="2" step="0.1" value="${state.ev}" data-iv-range="ev"></label>
        <p class="pv-note">Lamps, pendants, downlights and the LED strips come on at golden hour and in the evening.</p>`;
    } else if (openPanel === 'help') {
      panelBox.innerHTML = `<h4>How to explore</h4><dl>
        <dt>360°</dt><dd>Drag to look around. Scroll or pinch to zoom. Pick a viewpoint below.</dd>
        <dt>Walkthrough</dt><dd>Drag to look. Walk with W A S D or the arrow keys, the on-screen pad, or click the floor to walk there.</dd>
        <dt>Free camera</dt><dd>Drag to orbit the apartment, scroll to zoom, right-drag to pan.</dd>
        <dt>Photo</dt><dd>Hold the camera still and the view refines to a path-traced photograph (best on a desktop graphics card).</dd></dl>`;
    }
  }
  panelBox.addEventListener('input', (e) => {
    const r = e.target.closest('[data-iv-range]'); if (!r) return;
    const k = r.dataset.ivRange, v = +r.value;
    if (k === 'dimmer') state.dimmer = v / 100;
    if (k === 'kelvin') state.kelvin = v;
    if (k === 'ev') state.ev = v;
    const out = panelBox.querySelector(`[data-iv-out="${k}"]`);
    if (out) out.textContent = k === 'dimmer' ? `${v}%` : k === 'kelvin' ? `${v} K` : `${v.toFixed(1)} EV`;
    if (k === 'ev') requestRender(); // the render loop applies the exposure
    else applyLighting({ rebake: k !== 'kelvin' || PRESETS[state.preset].lamps > 0 });
  });

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t || !root.contains(t)) return;
    if (t.dataset.ivMode) { activate(); await setMode(t.dataset.ivMode); }
    else if (t.dataset.ivView != null) { activate(); await goView(+t.dataset.ivView); }
    else if (t.dataset.ivPanel) { openPanel = openPanel === t.dataset.ivPanel ? null : t.dataset.ivPanel; renderPanel(); }
    else if (t.dataset.ivPreset) { state.preset = t.dataset.ivPreset; renderPanel(); applyLighting(); }
    else if (t.dataset.ivMat) { const [slot, key] = t.dataset.ivMat.split(':'); state.choice[slot] = key; renderPanel(); applyMaterials(); }
    else if (t.hasAttribute('data-iv-photo')) { activate(); await setPhoto(!state.photo); }
    else if (t.hasAttribute('data-iv-reset')) {
      if (state.mode === 'orbit') { camera.position.set(7, 8.5, 9.5); orbit.target.set(0, 0.6, -0.2); orbit.update(); }
      else await goView(state.view);
    }
    else if (t.hasAttribute('data-iv-full')) { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.().catch(() => {}); }
  });
  if (!document.fullscreenEnabled) $('[data-iv-full]')?.setAttribute('hidden', '');

  /* ---------------------------------------------------------------- render loop */
  const post = createPost(renderer, scene, camera, { quality: Q.tier === 'desktop' ? 'high' : 'medium', maxSamples: Q.samples });
  let needsRender = true, visible = true, width = 0, height = 0;
  const requestRender = () => { needsRender = true; };
  let lastMove = 0;
  const PT_SHOW = Q.tier === 'desktop' ? 2 : 1; // samples before the path-traced view replaces the live one
  function onCameraMoved() { lastMove = performance.now(); if (state.photo && pt) { pt.updateCamera(); ptStart = lastMove; } requestRender(); }
  function resize() {
    const w = Math.max(1, root.clientWidth), h = Math.max(1, root.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    canvas.style.width = '100%'; canvas.style.height = '100%';
    camera.aspect = w / h;
    if (state.mode && state.mode !== 'orbit') camera.fov = fovFor(state.mode === 'walk' ? 68 : VIEWS[state.view].fov);
    camera.updateProjectionMatrix();
    post.setSize(w, h, Q.dpr);
    if (pt) { pt.renderScale = ptScale(); pt.updateCamera(); }
    requestRender();
  }
  new ResizeObserver(resize).observe(root);
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) requestRender(); }).observe(root);
  resize();

  // The browser can drop the WebGL context under GPU memory pressure (phones, integrated graphics, a
  // backgrounded tab), which leaves a blank canvas. Say so while it is gone; when three.js gets it back,
  // re-bake the light probe (render-target contents do not survive), drop the path tracer and draw again.
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    showViewerFallback(root, 'lost');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    root.classList.remove('is-fallback');
    delete root.dataset.reason;
    if (!root.classList.contains('is-ready')) return; // still loading: the start sequence bakes and draws
    setStatus('ready');
    if (pt) { try { pt.dispose(); } catch { /* went with the old context */ } pt = null; ptBuilding = null; }
    if (state.photo) setPhoto(false); else bakeProbe();
    requestRender();
  });

  let last = performance.now();
  const fwd = new THREE.Vector3(), side = new THREE.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (contextLost || (!visible && !document.fullscreenElement)) return;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.from.p, tween.to.p, e);
      look.yaw = THREE.MathUtils.lerp(tween.from.yaw, tween.to.yaw, e);
      look.pitch = THREE.MathUtils.lerp(tween.from.pitch, tween.to.pitch, e);
      camera.fov = THREE.MathUtils.lerp(tween.from.fov, tween.to.fov, e); camera.updateProjectionMatrix();
      applyLook(); onCameraMoved();
      if (k >= 1) tween = null;
    }
    if (state.mode === 'walk' && keys.size) {
      const speed = 1.5 * dt, turn = 1.6 * dt;
      if (keys.has('left') && !keys.has('fwd') && !keys.has('back')) look.yaw += turn;
      if (keys.has('right') && !keys.has('fwd') && !keys.has('back')) look.yaw -= turn;
      fwd.set(-Math.sin(look.yaw), 0, -Math.cos(look.yaw));
      side.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
      if (keys.has('fwd')) camera.position.addScaledVector(fwd, speed);
      if (keys.has('back')) camera.position.addScaledVector(fwd, -speed);
      if ((keys.has('fwd') || keys.has('back')) && keys.has('left')) camera.position.addScaledVector(side, -speed * 0.7);
      if ((keys.has('fwd') || keys.has('back')) && keys.has('right')) camera.position.addScaledVector(side, speed * 0.7);
      collide(camera.position); applyLook(); onCameraMoved();
    }
    if (state.mode === 'orbit') orbit.update();
    // Photo: path trace only while the camera is still. While the shader compiles (the first visit can
    // take up to a minute on some Windows drivers; browsers cache it afterwards) or the camera moves,
    // the real-time render is shown.
    const secs = () => Math.round((performance.now() - ptStart) / 1000);
    if (state.photo && pt && !pt.isCompiling && now - lastMove > 160) {
      if (pt.samples < Q.samples) {
        pt.renderSample();
        hud.textContent = `Photo · ${Math.floor(pt.samples)} samples · ${secs()} s`;
        if (pt.samples >= PT_SHOW) { setExposure(true); post.render('photo', pt.target.texture, pt.samples); needsRender = false; return; }
      } else {
        if (needsRender) { setExposure(true); post.render('photo', pt.target.texture, pt.samples); hud.textContent = `Photo · done (${Q.samples} samples)`; }
        needsRender = false;
        return;
      }
    } else if (state.photo) {
      hud.textContent = !pt ? 'Photo · preparing the path tracer'
        : pt.isCompiling ? `Photo · preparing the path tracer · ${secs()} s` : 'Photo · hold still to refine';
    }
    if (needsRender) { setExposure(false); post.render('realtime'); needsRender = false; }
  }

  /* ---------------------------------------------------------------- thumbnails */
  async function makeThumbnails() {
    const w = 264, h = 132;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const out = new THREE.WebGLRenderTarget(w, h);
    const { FullScreenQuad } = await import('three/addons/postprocessing/Pass.js');
    const quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tMap: { value: rt.texture }, uExposure: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // small filmic curve (thumbnails only; the main view uses AgX)
      fragmentShader: `uniform sampler2D tMap; uniform float uExposure; varying vec2 vUv;
        void main(){ vec3 c = texture2D(tMap, vUv).rgb * uExposure * 0.8;
          c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
          gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0); }`,
    }));
    const cam = new THREE.PerspectiveCamera(60, w / h, 0.03, 120);
    const px = new Uint8Array(w * h * 4);
    const bg = scene.background;
    for (let i = 0; i < VIEWS.length; i++) {
      const v = VIEWS[i];
      cam.position.set(...v.pos); cam.lookAt(...v.target); cam.fov = v.fov; cam.updateProjectionMatrix();
      renderer.setRenderTarget(rt); renderer.render(scene, cam);
      quad.material.uniforms.uExposure.value = renderer.toneMappingExposure;
      renderer.setRenderTarget(out); quad.render(renderer);
      renderer.readRenderTargetPixels(out, 0, 0, w, h, px);
      const c = root.querySelector(`[data-iv-view="${i}"] canvas`), ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      ctx.putImageData(img, 0, 0);
    }
    renderer.setRenderTarget(null);
    scene.background = bg;
    rt.dispose(); out.dispose(); quad.dispose();
    status.panoramasLoaded = VIEWS.length;
  }

  /* ---------------------------------------------------------------- start */
  try {
    await Promise.all([modelsReady, plateReady, mats.ready()]);
  } catch (err) {
    showViewerFallback(root, 'load', err?.message || err);
    setStatus('error', String(err?.message || err));
    return null;
  }
  scene.traverse((o) => { if (o.isMesh && o.userData.glass) glassMeshes.push(o); });
  scene.background = plate;
  state.mode = 'pano'; root.dataset.mode = 'pano';
  $$('[data-iv-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ivMode === 'pano')));
  await goView(0, { instant: true });
  applyLighting();
  progressEl.hidden = true;
  root.classList.add('is-ready');
  setStatus('ready');
  requestAnimationFrame(frame);
  makeThumbnails().catch((e) => console.warn('[INFINIVIZ] thumbnails', e));
  // desktop: swap colour maps to 4K once the room is on screen
  if (Q.tier === 'desktop') setTimeout(() => mats.upgrade().then((did) => { if (did) { bakeProbe(); if (state.photo && pt) syncPathTracer(); requestRender(); } }), 1200);

  root.addEventListener('ivz:walk', () => { activate(); setMode('walk'); });
  if (root.dataset.autostart === 'walk') { delete root.dataset.autostart; activate(); setMode('walk'); }

  /* ---------------------------------------------------------------- self-test hooks (tools/test-site.ps1) */
  const api = {
    get status() { return { ...status }; },
    async loadAllPanoramas() { return status.panoramasLoaded === VIEWS.length || (await makeThumbnails().then(() => true)); },
    async testModes() {
      const r = {};
      for (const m of ['walk', 'orbit', 'pano']) {
        try { await setMode(m); post.render('realtime'); const gl = renderer.getContext(); r[m] = gl.getError() === gl.NO_ERROR && state.mode === m; }
        catch (e) { r[m] = false; status.errors.push(String(e)); }
      }
      return r;
    },
    async testCollision() {
      const problems = [];
      await setMode('walk');
      for (const [x0, z0, x1, z1] of obstacles) {
        const p = collide(new THREE.Vector3((x0 + x1) / 2, EYE, (z0 + z1) / 2));
        if (obstacles.some(([a, b, c, d]) => p.x > a && p.x < c && p.z > b && p.z < d)) problems.push(`camera ended inside furniture near ${((x0 + x1) / 2).toFixed(1)}, ${((z0 + z1) / 2).toFixed(1)}`);
      }
      const out = collide(new THREE.Vector3(ROOM.maxX + 3, EYE, 0));
      if (out.x > ROOM.maxX) problems.push('camera can leave the room');
      await setMode('pano'); await goView(state.view, { instant: true });
      return { ok: problems.length === 0, problems };
    },
    setMode, goView, setPhoto, state, renderer, scene, camera, get pt() { return pt; },
  };
  root.__ivz = api;
  return api;
}

/**
 * INFINIVIZ — Tower study (index.html #tower): the scene. A pinned, full-screen 3D tower behind
 * scrolling captions, in one WebGL renderer.
 *
 *   camera.js  the four views and the path between them
 *   model.js   the procedural tower, its garden and the city (or a GLB/GLTF from CONFIG.tower.model)
 *   scroll.js  ScrollTrigger progress, caption transitions, the step indicator
 *   scene.js   renderer, sky, light by scroll (golden hour → blue hour), render loop, fallbacks
 *
 * Low cost: about 25 draw calls, one shadow pass rendered once (nothing moves), no post-processing,
 * and frames are drawn only while something changes and the section is on screen. Without WebGL, or
 * if the GPU drops the context, the poster image shows instead; reduced motion cuts between the views.
 */
import * as THREE from 'three';
import { webglSupport, createRenderer } from '../viewer-fallback.js';
import { H, viewAt } from './camera.js';
import { createMaterials, buildTower, buildSite, boxes, rng, ACCENT } from './model.js';
import { bindScroll } from './scroll.js';

/** Golden hour → blue hour. Colours are sRGB hex. */
const SKY = {
  golden: { top: 0x3b5677, horizon: 0xeebc8c, ground: 0x4a3c30, fog: 0xa98a70, sun: 0xffc99a, sunI: 3.2, hemi: 1.0, env: 1.2, exposure: 1.25, glow: 1 },
  blue: { top: 0x0a1424, horizon: 0x46516f, ground: 0x10121a, fog: 0x1f2638, sun: 0xff9a5c, sunI: 0.12, hemi: 0.3, env: 0.5, exposure: 1.35, glow: 0.35 },
};
const SUN_DIR = new THREE.Vector3(-Math.sin(1.05), Math.tan(THREE.MathUtils.degToRad(19)), Math.cos(1.05)).normalize();

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = THREE.MathUtils.lerp;
const D2R = THREE.MathUtils.degToRad;

function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() }, uSunDir: { value: SUN_DIR.clone() }, uGlow: { value: 1 },
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 uTop, uHorizon, uGround, uSun, uSunDir; uniform float uGlow; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.65, d.y), 0.65));
        c = mix(c, uGround, smoothstep(0.0, -0.06, d.y));
        float s = max(dot(d, uSunDir), 0.0);
        c += uSun * (pow(s, 6.0) * 0.45 + pow(s, 400.0) * 2.0) * uGlow;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
}
function setSky(mat, a, b, t) {
  const c = (k) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t);
  mat.uniforms.uTop.value.copy(c('top')); mat.uniforms.uHorizon.value.copy(c('horizon'));
  mat.uniforms.uGround.value.copy(c('ground')); mat.uniforms.uSun.value.copy(c('sun'));
  mat.uniforms.uGlow.value = lerp(a.glow, b.glow, t);
}

export async function createTower(section, { animate = true, reduceMotion = false, finePointer = false, modelUrl = '' } = {}) {
  const stage = section.querySelector('[data-tower-stage]');
  const loader = section.querySelector('[data-tower-loader]');
  const tag = section.querySelector('[data-tower-tag]');
  const setStatus = (s, detail) => { section.dataset.towerStatus = s; if (detail) section.dataset.towerDetail = String(detail).slice(0, 200); };
  const setProgress = (p, label) => {
    if (!loader) return;
    loader.querySelector('i').style.transform = `scaleX(${p})`;
    loader.querySelector('span').textContent = label || `Loading 3D tower · ${Math.round(p * 100)}%`;
  };
  const fallback = (reason, detail) => {
    section.classList.remove('is-loading');
    section.classList.add('is-fallback');
    setStatus('fallback', `${reason}${detail ? ': ' + detail : ''}`);
    if (detail) console.warn(`[INFINIVIZ] tower fallback: ${reason} - ${detail}`);
    bindScroll(section, { reduceMotion, animate }); // captions and step marks still follow the scroll
    return null;
  };

  if (!webglSupport()) return fallback('no-webgl');
  setStatus('loading');
  section.classList.add('is-loading');
  setProgress(0.25);

  const phone = matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  const Q = phone ? { dpr: Math.min(devicePixelRatio, 1.5), shadow: 1024 } : { dpr: Math.min(devicePixelRatio, 1.75), shadow: 2048 };

  let renderer;
  try { renderer = createRenderer(THREE, { antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { return fallback('renderer', e?.message || e); }
  renderer.setPixelRatio(Q.dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // nothing moves: one shadow pass
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  stage.insertBefore(canvas, stage.querySelector('.tower-scrim'));

  /* ---------------------------------------------------------------- sky, light, reflections */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3200);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), skyMaterial());
  sky.frustumCulled = false; sky.renderOrder = -1;
  scene.add(sky);
  scene.fog = new THREE.Fog(0xffffff, 160, 1300);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.copy(SUN_DIR).multiplyScalar(420);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 20, far: 900 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd0e6, 0x3a2f25, 1);
  scene.add(hemi);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial());
  setSky(envSky.material, SKY.golden, SKY.blue, 0.35);
  envSky.material.uniforms.uGround.value.set(0x7d6c5c); // warm haze below the horizon: what glass reflects from above
  envScene.add(envSky);
  const er = rng(7), envRows = [];
  for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, h = 2 + er() * 9; envRows.push([4 + er() * 5, h, 4 + er() * 5, Math.sin(a) * 34, h / 2 - 1, Math.cos(a) * 34]); }
  envScene.add(boxes(envRows, new THREE.MeshBasicMaterial({ color: 0x2a251f }), { cast: false, receive: false }));
  let envRT = null;
  const bakeEnv = () => { envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0.03, 0.1, 100); scene.environment = envRT.texture; };
  bakeEnv();
  setProgress(0.4);

  /* ---------------------------------------------------------------- model */
  const U = { uLights: { value: 0 }, uWarm: { value: new THREE.Color(0xffc98a) } };
  const mat = createMaterials(U);
  let source = 'procedural', tower = null;
  if (modelUrl) {
    try {
      setProgress(0.45, 'Loading 3D tower · model');
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(new URL(modelUrl, document.baseURI).href, (e) => {
        if (e.lengthComputable) setProgress(0.45 + 0.35 * (e.loaded / e.total));
      });
      tower = gltf.scene;
      const box = new THREE.Box3().setFromObject(tower), size = box.getSize(new THREE.Vector3());
      const k = H / Math.max(size.y, 1e-3);
      tower.scale.setScalar(k);
      tower.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
      tower.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      source = 'model';
    } catch (e) {
      console.warn('[INFINIVIZ] tower model could not be loaded, using the procedural tower', e);
      tower = null;
    }
  }
  if (!tower) tower = buildTower(mat, U);
  scene.add(tower);
  setProgress(0.65);
  scene.add(buildSite(mat, { phone }));
  setProgress(0.8);

  /* ---------------------------------------------------------------- light by scroll */
  const cTmp = new THREE.Color();
  function applyLight(p) {
    const t = smooth(0.35, 1, p), g = SKY.golden, b = SKY.blue;
    setSky(sky.material, g, b, t);
    scene.fog.color.set(g.fog).lerp(cTmp.set(b.fog), t);
    scene.fog.near = lerp(160, 110, t); scene.fog.far = lerp(1300, 950, t);
    sun.color.set(g.sun).lerp(cTmp.set(b.sun), t); sun.intensity = lerp(g.sunI, b.sunI, t);
    hemi.intensity = lerp(g.hemi, b.hemi, t);
    hemi.color.set(0xbcd0e6).lerp(cTmp.set(0x30405e), t);
    scene.environmentIntensity = lerp(g.env, b.env, t);
    renderer.toneMappingExposure = lerp(g.exposure, b.exposure, t);
    const lights = smooth(0.45, 0.95, p);
    U.uLights.value = lights;
    mat.lamp.color.set(0xffd29a).multiplyScalar(0.08 + 0.92 * lights);
    mat.soffit.color.set(0xffd6a0).multiplyScalar(0.04 + 0.96 * lights);
    mat.roadLine.color.set(ACCENT).multiplyScalar(0.28 + 0.72 * smooth(0.2, 0.9, p));
    mat.lantern.emissiveIntensity = 2.6 * lights;
  }

  /* ---------------------------------------------------------------- camera by scroll (+ mouse) */
  const scroll = bindScroll(section, { reduceMotion, animate });
  let cur = scroll.goal, mx = 0, my = 0, tmx = 0, tmy = 0, dirty = true, portrait = 0;
  const v = {};
  function applyCamera(p) {
    viewAt(p, v, { portrait });
    const ang = D2R(v.ang + mx * 2.2);
    camera.position.set(Math.sin(ang) * v.r, v.y - my * 3.5, Math.cos(ang) * v.r);
    camera.lookAt(0, v.ty - my * 1.5, 0);
    if (Math.abs(camera.fov - v.fov) > 1e-3) { camera.fov = v.fov; camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position);
  }
  if (finePointer && !reduceMotion) {
    addEventListener('pointermove', (e) => { tmx = (e.clientX / innerWidth) * 2 - 1; tmy = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  }

  /* ---------------------------------------------------------------- size, visibility, loop */
  function resize() {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    portrait = clamp01((1 - camera.aspect) / 0.55);
    // wide screens: the captions sit on the left, so the tower is framed right of centre
    if (w / h > 1.15) camera.setViewOffset(w, h, -w * 0.13, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  let onScreen = true, ready = false, lost = false, raf = 0, last = performance.now();
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (lost) return;
    const prev = cur, pmx = mx, pmy = my;
    cur = reduceMotion ? scroll.goal : cur + (scroll.goal - cur) * (1 - Math.exp(-dt * 4.5));
    if (Math.abs(scroll.goal - cur) < 1e-5) cur = scroll.goal;
    const km = 1 - Math.exp(-dt * 2.5);
    mx += (tmx - mx) * km; my += (tmy - my) * km;
    if (!dirty && cur === prev && Math.abs(mx - pmx) < 1e-5 && Math.abs(my - pmy) < 1e-5) return;
    dirty = false;
    applyLight(cur);
    applyCamera(cur);
    renderer.render(scene, camera);
  }
  const start = () => { if (!raf && ready) { last = performance.now(); dirty = true; raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; if (onScreen) start(); else stop(); }).observe(section);

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; section.classList.add('is-fallback'); setStatus('fallback', 'context lost'); });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    section.classList.remove('is-fallback');
    setStatus('ready');
    bakeEnv(); // render-target contents do not survive a lost context
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  });

  /* ---------------------------------------------------------------- first frame */
  applyLight(cur);
  applyCamera(cur);
  setProgress(0.9, 'Loading 3D tower · preparing');
  try { await renderer.compileAsync(scene, camera); } catch { /* compiles on first render instead */ }
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  setProgress(1);
  if (tag) tag.textContent = source === 'model' ? 'Tower study · real-time 3D' : 'Tower study · built in code';
  section.classList.remove('is-loading');
  section.classList.add('is-ready');
  setStatus('ready');
  section.dataset.towerSource = source;
  ready = true;
  if (onScreen) start();

  const api = {
    renderer, scene, camera, source,
    get progress() { return cur; },
    /** Jump straight to a progress (tests, posters). */
    renderAt(p) { cur = scroll.goal = p; applyLight(p); applyCamera(p); renderer.render(scene, camera); },
  };
  section.__tower = api;
  return api;
}

/**
 * INFINIVIZ — Tower study (index.html #tower): a pinned, full-screen 3D tower behind scrolling captions.
 *
 * The tower is the GLB/GLTF named in CONFIG.tower.model when one is set; otherwise a procedural
 * placeholder built here: podium, floor slabs, glass curtain wall, bronze fins, a setback and a crown.
 * Page scroll (GSAP ScrollTrigger) moves the camera through one view per caption and takes the light
 * from golden hour to blue hour, when the windows come on. A little mouse parallax on desktop.
 *
 * Low cost: instancing (~25 draw calls), one shadow map rendered once, window lights computed in the
 * shader, no post-processing, and frames are drawn only while something changes and the section is on
 * screen. Without WebGL the poster image stays; with prefers-reduced-motion the camera cuts between the
 * views instead of gliding and the mouse does nothing.
 */
import * as THREE from 'three';
import { webglSupport, createRenderer } from './viewer-fallback.js';

const H = 122; // height (m) the camera path is framed for; a loaded model is scaled to it

/** One view per caption. ang: degrees around the tower (0 = front, +z); r: distance; y: eye height; ty: look-at height. */
const VIEWS = [
  { ang: 24, r: 170, y: 182, ty: 88, fov: 38 },  // aerial: the crown against the sky
  { ang: 78, r: 128, y: 118, ty: 80, fov: 40 },  // round to the side: setback and crown
  { ang: 152, r: 44, y: 7, ty: 62, fov: 52 },    // close and low, looking up the facade
  { ang: 214, r: 190, y: 14, ty: 60, fov: 40 },  // down the avenue at street level, blue hour
];
const AVENUE = 214; // the avenue runs out from the plaza towards the last view

/** Golden hour → blue hour. Colours are sRGB hex. */
const SKY = {
  golden: { top: 0x35557a, horizon: 0xf0c08e, ground: 0x4a3c30, fog: 0xb89274, sun: 0xffc99a, sunI: 3.4, hemi: 1.05, env: 1.25, exposure: 1.3, glow: 1 },
  blue: { top: 0x0a1424, horizon: 0x46516f, ground: 0x10121a, fog: 0x232a3d, sun: 0xff9a5c, sunI: 0.1, hemi: 0.32, env: 0.5, exposure: 1.35, glow: 0.35 },
};
const SUN_DIR = new THREE.Vector3(-Math.sin(1.05), Math.tan(THREE.MathUtils.degToRad(19)), Math.cos(1.05)).normalize();

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = THREE.MathUtils.lerp;
const D2R = THREE.MathUtils.degToRad;

function rng(seed) { // mulberry32: the same city every visit
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Camera view at scroll progress p (0–1): eased between neighbouring views, so it settles at each caption. */
function viewAt(p, out = {}) {
  const n = VIEWS.length - 1, x = clamp01(p) * n, i = Math.min(n - 1, Math.floor(x)), t = smoother(x - i);
  const a = VIEWS[i], b = VIEWS[i + 1];
  for (const k of ['ang', 'r', 'y', 'ty', 'fov']) out[k] = lerp(a[k], b[k], t);
  return out;
}

/**
 * Lit windows computed in the shader: vertical faces are divided into cells (one bay × one floor) and a
 * hash decides which are lit. `uLights` (0–1) switches them on one by one as the light fades.
 */
function windowLights(material, u, { cellW, cellH, y0 = 0, density, gain = 1 }) {
  const f = (n) => n.toFixed(3);
  material.onBeforeCompile = (s) => {
    s.uniforms.uLights = u.uLights;
    s.uniforms.uWarm = u.uWarm;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWinPos;\nvarying vec3 vWinN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 winW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          winW = instanceMatrix * winW;
        #endif
        vWinPos = (modelMatrix * winW).xyz;
        vWinN = normalize(mat3(modelMatrix) * objectNormal);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWinPos; varying vec3 vWinN; uniform float uLights; uniform vec3 uWarm;
        float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vWinN.y) < 0.5 && uLights > 0.0) {
          vec2 t = normalize(vec2(-vWinN.z, vWinN.x));
          vec2 q = vec2(dot(vWinPos.xz, t) / ${f(cellW)}, (vWinPos.y - ${f(y0)}) / ${f(cellH)});
          vec2 cell = floor(q), g = fract(q);
          float h = winHash(cell + floor(vWinN.xz * 3.0 + 7.0));
          float lit = step(1.0 - ${f(density)} * uLights, h) * step(0.0, q.y);
          float pane = step(0.08, g.x) * step(g.x, 0.92) * step(0.14, g.y) * step(g.y, 0.88);
          vec3 tint = mix(uWarm, uWarm * vec3(0.8, 0.95, 1.2), step(0.8, winHash(cell * 1.7)));
          totalEmissiveRadiance += tint * lit * pane * (0.55 + 0.9 * winHash(cell + 3.1)) * uLights * ${f(gain)};
        }`);
  };
  material.customProgramCacheKey = () => `ivz-win-${cellW}-${cellH}-${y0}-${density}-${gain}`;
}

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

/** Instanced boxes from [sx, sy, sz, x, y, z] rows (axis-aligned, so normals stay world-aligned for the window shader). */
function boxes(rows, material, { cast = true, receive = true } = {}) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, material, rows.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  rows.forEach(([sx, sy, sz, x, y, z], i) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))));
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  mesh.computeBoundingSphere();
  return mesh;
}

/* ------------------------------------------------------------------------------------------------ */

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
    section.classList.add('is-fallback');
    setStatus('fallback', `${reason}${detail ? ': ' + detail : ''}`);
    if (detail) console.warn(`[INFINIVIZ] tower fallback: ${reason} - ${detail}`);
    return null;
  };

  if (!webglSupport()) return fallback('no-webgl');
  setStatus('loading');
  section.classList.add('is-loading');
  setProgress(0.3);

  const phone = matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  const Q = phone ? { dpr: Math.min(devicePixelRatio, 1.5), shadow: 1024, blocks: 70 } : { dpr: Math.min(devicePixelRatio, 1.75), shadow: 2048, blocks: 150 };

  let renderer;
  try { renderer = createRenderer(THREE, { antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { return fallback('renderer', e?.message || e); }
  renderer.setPixelRatio(Q.dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // the city never moves: one shadow pass
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  stage.insertBefore(canvas, stage.querySelector('.tower-scrim'));

  /* ---------------------------------------------------------------- scene, sky, light */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3000);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), skyMaterial());
  sky.frustumCulled = false; sky.renderOrder = -1;
  scene.add(sky);
  scene.fog = new THREE.Fog(0xffffff, 90, 900);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.copy(SUN_DIR).multiplyScalar(380);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 800 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd0e6, 0x3a2f25, 0.7);
  scene.add(hemi);

  // reflections: the golden sky plus a ring of dark city silhouettes, prefiltered once
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial());
  setSky(envSky.material, SKY.golden, SKY.blue, 0.3);
  envSky.material.uniforms.uGround.value.set(0x8a7563); // warm haze below the horizon: what glass reflects seen from above
  envScene.add(envSky);
  const envR = rng(7), envRows = [];
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, h = 2 + envR() * 9; envRows.push([4 + envR() * 5, h, 4 + envR() * 5, Math.sin(a) * 34, h / 2 - 1, Math.cos(a) * 34]); }
  envScene.add(boxes(envRows, new THREE.MeshBasicMaterial({ color: 0x2a241e }), { cast: false, receive: false }));
  let envRT = null;
  const bakeEnv = () => { envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0.03, 0.1, 100); scene.environment = envRT.texture; };
  bakeEnv();
  setProgress(0.45);

  /* ---------------------------------------------------------------- materials */
  const U = { uLights: { value: 0 }, uWarm: { value: new THREE.Color(0xffc98a) } };
  const mat = {
    concrete: new THREE.MeshStandardMaterial({ color: 0xcdc5b8, roughness: 0.6 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x8c6d47, metalness: 0.85, roughness: 0.32 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xb4c2cc, metalness: 1, roughness: 0.05 }),
    podiumGlass: new THREE.MeshStandardMaterial({ color: 0x7d8a92, metalness: 1, roughness: 0.1 }),
    city: new THREE.MeshStandardMaterial({ color: 0x57514a, roughness: 0.86, metalness: 0.05 }),
    ground: new THREE.MeshStandardMaterial({ color: 0x2e2a25, roughness: 1 }),
    plaza: new THREE.MeshStandardMaterial({ color: 0x6e675c, roughness: 0.82 }),
    road: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
    canopy: new THREE.MeshStandardMaterial({ color: 0x2f3b27, roughness: 0.95, flatShading: true }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x3a2d22, roughness: 0.9 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffd29a }),
    lantern: new THREE.MeshStandardMaterial({ color: 0x1a1612, emissive: 0xffd7a0, emissiveIntensity: 0 }),
  };
  windowLights(mat.city, U, { cellW: 3.2, cellH: 3.4, density: 0.3, gain: 0.55 });
  windowLights(mat.podiumGlass, U, { cellW: 3, cellH: 4.8, density: 0.9 });

  /* ---------------------------------------------------------------- tower */
  const world = new THREE.Group();
  scene.add(world);
  const PODIUM = { w: 45, d: 36, h: 9.6 };
  let source = 'procedural';
  let model = null;
  if (modelUrl) {
    try {
      setProgress(0.5, 'Loading 3D tower · model');
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(new URL(modelUrl, document.baseURI).href, (e) => {
        if (e.lengthComputable) setProgress(0.5 + 0.35 * (e.loaded / e.total));
      });
      model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      const k = H / Math.max(size.y, 1e-3);
      model.scale.setScalar(k);
      model.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      world.add(model);
      source = 'model';
    } catch (e) {
      console.warn('[INFINIVIZ] tower model could not be loaded, using the procedural tower', e);
      model = null;
    }
  }
  if (!model) buildProcedural(world, mat, U, PODIUM);
  setProgress(0.7);

  /* ---------------------------------------------------------------- ground, avenue, trees, city */
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1500, 48), mat.ground);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  world.add(ground);
  world.add(boxes([[84, 0.3, 84, 0, 0.15, 0]], mat.plaza, { cast: false }));
  const av = D2R(AVENUE), dir = new THREE.Vector2(Math.sin(av), Math.cos(av)), perp = new THREE.Vector2(dir.y, -dir.x);
  const roads = [ // [centre x, centre z, angle, length, width]
    [dir.x * 390, dir.y * 390, av, 700, 16],
    [dir.x * 110, dir.y * 110, av + Math.PI / 2, 900, 14],
  ];
  roads.forEach(([x, z, a, len, w]) => {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, len), mat.road);
    r.position.set(x, 0.16, z); r.rotation.y = a; r.receiveShadow = true;
    world.add(r);
  });
  const nearRoad = (x, z, pad) => roads.some(([cx, cz, a, len, w]) => {
    const ux = Math.sin(a), uz = Math.cos(a), dx = x - cx, dz = z - cz;
    const along = dx * ux + dz * uz, across = -dx * uz + dz * ux;
    return Math.abs(along) < len / 2 + pad && Math.abs(across) < w / 2 + pad;
  });
  // street lamps along both roads
  const poles = [], heads = [];
  roads.forEach(([cx, cz, a, len, w]) => {
    const ux = Math.sin(a), uz = Math.cos(a);
    for (let s = -len / 2; s <= len / 2; s += 17) for (const side of [-1, 1]) {
      const x = cx + ux * s + uz * side * (w / 2 + 1.2), z = cz + uz * s - ux * side * (w / 2 + 1.2);
      if (Math.hypot(x, z) < 46) continue;
      poles.push([0.18, 7, 0.18, x, 3.5, z]); heads.push([0.7, 0.35, 0.7, x, 7.1, z]);
    }
  });
  world.add(boxes(poles, mat.road, { receive: false }));
  const lampHeads = boxes(heads, mat.lamp, { cast: false, receive: false });
  world.add(lampHeads);
  // trees on the plaza (front and sides, clear of the camera path)
  const trees = [];
  for (let x = -33; x <= 33; x += 7.4) trees.push([x, 33]);
  for (let z = -6; z <= 26; z += 8) { trees.push([-33, z]); trees.push([33, z]); }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 3.2, 6), mat.trunk, trees.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 0), mat.canopy, trees.length);
  const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tp = new THREE.Vector3(), ts = new THREE.Vector3();
  const tr = rng(11);
  trees.forEach(([x, z], i) => {
    trunk.setMatrixAt(i, tm.compose(tp.set(x, 1.9, z), tq.identity(), ts.set(1, 1, 1)));
    const k = 0.85 + tr() * 0.4;
    crown.setMatrixAt(i, tm.compose(tp.set(x, 4.6 * k, z), tq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr() * 6), ts.set(k, k * 1.15, k)));
  });
  [trunk, crown].forEach((m) => { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); world.add(m); });
  // the city: seeded blocks, kept off the roads, out of the plaza and clear of the camera's path
  const path = [];
  for (let p = 0; p <= 1.0001; p += 0.004) { const v = viewAt(p); path.push([Math.sin(D2R(v.ang)) * v.r, v.y, Math.cos(D2R(v.ang)) * v.r]); }
  const cityR = rng(2027), blocks = [];
  for (let tries = 0; blocks.length < Q.blocks && tries < Q.blocks * 30; tries++) {
    const a = cityR() * Math.PI * 2, r = 64 + Math.pow(cityR(), 0.8) * 520;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const w = 12 + cityR() * 20, d = 12 + cityR() * 20;
    let h = r < 95 ? 6 + cityR() * 14 : r < 180 ? 8 + Math.pow(cityR(), 1.6) * 26 : 10 + Math.pow(cityR(), 2) * 38;
    if (r > 260 && cityR() < 0.12) h = 45 + cityR() * 35;
    if (nearRoad(x, z, Math.max(w, d) / 2 + 3)) continue;
    if (path.some(([px, py, pz]) => py < h + 6 && Math.abs(px - x) < w / 2 + 8 && Math.abs(pz - z) < d / 2 + 8)) continue;
    if (blocks.some(([bw, , bd, bx, , bz]) => Math.abs(bx - x) < (bw + w) / 2 + 4 && Math.abs(bz - z) < (bd + d) / 2 + 4)) continue;
    blocks.push([w, h, d, x, h / 2, z]);
  }
  world.add(boxes(blocks, mat.city));
  setProgress(0.82);

  /* ---------------------------------------------------------------- light by scroll */
  function applyLight(p) {
    const t = smooth(0.4, 1, p);
    setSky(sky.material, SKY.golden, SKY.blue, t);
    const g = SKY.golden, b = SKY.blue;
    scene.fog.color.set(g.fog).lerp(new THREE.Color(b.fog), t);
    scene.fog.near = lerp(90, 70, t); scene.fog.far = lerp(900, 720, t);
    sun.color.set(g.sun).lerp(new THREE.Color(b.sun), t); sun.intensity = lerp(g.sunI, b.sunI, t);
    hemi.intensity = lerp(g.hemi, b.hemi, t);
    hemi.color.set(0xbcd0e6).lerp(new THREE.Color(0x30405e), t);
    scene.environmentIntensity = lerp(g.env, b.env, t);
    renderer.toneMappingExposure = lerp(g.exposure, b.exposure, t);
    const lights = smooth(0.5, 0.95, p);
    U.uLights.value = lights;
    mat.lamp.color.set(0xffd29a).multiplyScalar(0.08 + 0.92 * lights);
    mat.lantern.emissiveIntensity = 2.4 * lights;
  }

  /* ---------------------------------------------------------------- camera by scroll (+ mouse) */
  let goal = 0, cur = 0, mx = 0, my = 0, tmx = 0, tmy = 0, dirty = true;
  const v = {};
  function applyCamera(p) {
    viewAt(p, v);
    const ang = D2R(v.ang + mx * 2.2);
    camera.position.set(Math.sin(ang) * v.r, v.y - my * 3.5, Math.cos(ang) * v.r);
    camera.lookAt(0, v.ty - my * 1.5, 0);
    if (Math.abs(camera.fov - v.fov) > 1e-3) { camera.fov = v.fov; camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position);
  }
  const ST = window.ScrollTrigger, gsap = window.gsap;
  const steps = VIEWS.length - 1;
  const toGoal = (p) => (reduceMotion ? Math.round(p * steps) / steps : p); // reduced motion: cut between the views
  let st = null, onScroll = null;
  if (ST && gsap) {
    gsap.registerPlugin(ST);
    st = ST.create({ trigger: section, start: 'top top', end: 'bottom bottom', onUpdate: (s) => { goal = toGoal(s.progress); } });
    goal = toGoal(st.progress);
  } else {
    onScroll = () => { const r = section.getBoundingClientRect(); goal = toGoal(clamp01(-r.top / Math.max(1, r.height - innerHeight))); };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
  cur = goal;
  if (finePointer && !reduceMotion) {
    addEventListener('pointermove', (e) => { tmx = (e.clientX / innerWidth) * 2 - 1; tmy = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  }
  // captions drift in and out over the tower
  if (animate && gsap && ST) {
    section.querySelectorAll('[data-tower-cap]').forEach((cap, i, all) => {
      const inner = cap.querySelector('.tower-cap-inner');
      gsap.fromTo(inner, { autoAlpha: 0, y: 48 }, { autoAlpha: 1, y: 0, ease: 'none', scrollTrigger: { trigger: cap, start: 'top 88%', end: 'top 42%', scrub: true } });
      if (i < all.length - 1) gsap.fromTo(inner, { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -40, ease: 'none', immediateRender: false, scrollTrigger: { trigger: cap, start: 'bottom 58%', end: 'bottom 14%', scrub: true } });
    });
  }

  /* ---------------------------------------------------------------- size, visibility, loop */
  function resize() {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // wide screens: the captions sit on the left, so frame the tower right of centre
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
    cur = reduceMotion ? goal : cur + (goal - cur) * (1 - Math.exp(-dt * 4.5));
    if (Math.abs(goal - cur) < 1e-5) cur = goal;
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
    renderAt(p) { cur = goal = p; applyLight(p); applyCamera(p); renderer.render(scene, camera); },
  };
  section.__tower = api;
  return api;
}

/** The placeholder tower: podium, two stacked volumes (a setback at floor 22), bronze fins, a crown. */
function buildProcedural(world, mat, U, P) {
  const FH = 3.3, CROWN = 10;
  const segs = [{ w: 27, d: 21, floors: 21 }, { w: 21, d: 18, floors: 10 }]; // half-widths are multiples of 1.5 m: fins land on window cells
  const slabs = [], fins = [], cols = [], glass = [];

  // podium: two retail floors, a canopy over the entrance, fins every 3 m
  const pg = new THREE.Mesh(new THREE.BoxGeometry(P.w - 1.2, P.h, P.d - 1.2), mat.podiumGlass);
  pg.position.y = P.h / 2; pg.castShadow = pg.receiveShadow = true;
  world.add(pg);
  for (let i = 0; i <= 2; i++) slabs.push([P.w + 0.6, i === 2 ? 0.9 : 0.5, P.d + 0.6, 0, i * 4.8 + (i === 2 ? 0 : 0.25), 0]);
  for (let x = -P.w / 2 + 3; x < P.w / 2 - 1; x += 3) { fins.push([0.16, P.h, 0.5, x, P.h / 2, P.d / 2 + 0.2]); fins.push([0.16, P.h, 0.5, x, P.h / 2, -P.d / 2 - 0.2]); }
  for (let z = -P.d / 2 + 3; z < P.d / 2 - 1; z += 3) { fins.push([0.5, P.h, 0.16, P.w / 2 + 0.2, P.h / 2, z]); fins.push([0.5, P.h, 0.16, -P.w / 2 - 0.2, P.h / 2, z]); }
  slabs.push([15, 0.35, 5.5, 0, 4.4, P.d / 2 + 2.8]); // entrance canopy
  slabs.push([10, 1.2, 6, 0, P.h + 0.6, 0]);          // podium roof terrace planter

  let y = P.h;
  segs.forEach((s, si) => {
    const h = s.floors * FH, top = si === segs.length - 1;
    glass.push([s.w - 0.4, h, s.d - 0.4, 0, y + h / 2, 0]);
    for (let i = 1; i <= s.floors; i++) slabs.push([s.w + 0.6, i === s.floors ? 0.9 : 0.3, s.d + 0.6, 0, y + i * FH, 0]);
    const fh = h + (top ? CROWN : 0), fy = y + fh / 2;
    for (let x = -s.w / 2 + 1.5; x < s.w / 2 - 0.1; x += 1.5) { fins.push([0.14, fh, 0.7, x, fy, s.d / 2 + 0.35]); fins.push([0.14, fh, 0.7, x, fy, -s.d / 2 - 0.35]); }
    for (let z = -s.d / 2 + 1.5; z < s.d / 2 - 0.1; z += 1.5) { fins.push([0.7, fh, 0.14, s.w / 2 + 0.35, fy, z]); fins.push([0.7, fh, 0.14, -s.w / 2 - 0.35, fy, z]); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cols.push([1.1, fh, 1.1, sx * s.w / 2, fy, sz * s.d / 2]);
    if (top) {
      const yt = y + h + CROWN;
      fins.push([s.w + 1.6, 0.6, 0.8, 0, yt, s.d / 2 + 0.35], [s.w + 1.6, 0.6, 0.8, 0, yt, -s.d / 2 - 0.35]);
      fins.push([0.8, 0.6, s.d + 1.6, s.w / 2 + 0.35, yt, 0], [0.8, 0.6, s.d + 1.6, -s.w / 2 - 0.35, yt, 0]);
      slabs.push([s.w * 0.45, 4, s.d * 0.45, 0, y + h + 2, 0]); // rooftop plant room
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(s.w - 1.5, 1.1, s.d - 1.5), mat.lantern);
      lantern.position.y = yt - 1.6;
      world.add(lantern);
    }
    y += h;
  });

  const towerGlass = mat.glass.clone();
  windowLights(towerGlass, U, { cellW: 3, cellH: FH, y0: P.h, density: 0.62 });
  world.add(boxes(glass, towerGlass));
  world.add(boxes(slabs, mat.concrete));
  world.add(boxes(cols, mat.concrete));
  world.add(boxes(fins, mat.bronze));
}

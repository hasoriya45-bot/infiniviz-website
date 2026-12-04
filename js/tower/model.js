/**
 * Tower study model, built in code: a contemporary residential high-rise and its site.
 *
 *   Tower   two-storey glazed podium; 20 floors then a setback and 10 more; stacked recessed loggias
 *           on the main and rear facades (glass balustrades, soffit lights); bronze fins every 1.5 m;
 *           mullions and transoms drawn in the glass shader; slab edges; corner columns; a finned
 *           crown with a lantern and a rooftop plant room.
 *   Site    a stone forecourt with a reflecting pool, lawns, hedges, trees and bollard lights.
 *   City    a road grid traced with thin accent light lines and pale "model" massing, kept off the
 *           camera's path.
 *
 * Cost: everything repeated is instanced boxes (about 25 draw calls for the whole scene). Window
 * lights and mullions are computed in the fragment shader, not modelled.
 */
import * as THREE from 'three';
import { pathSamples } from './camera.js';

export const ACCENT = 0xf2c418;  // INFINIVIZ yellow

export function rng(seed) { // mulberry32: the same city every visit
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Instanced boxes from [sx, sy, sz, x, y, z] rows (axis-aligned, so normals stay world-aligned for the window shader). */
export function boxes(rows, material, { cast = true, receive = true } = {}) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, Math.max(1, rows.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  rows.forEach(([sx, sy, sz, x, y, z], i) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))));
  mesh.count = rows.length;
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Window lights and mullions in the shader. Vertical faces are divided into cells (one bay × one
 * floor); a hash decides which are lit, and `uLights` (0–1) switches them on one by one as the light
 * fades. Optional mullion/transom lines darken the reflection like real frames.
 */
export function windowLights(material, u, { cellW, cellH, y0 = 0, density, gain = 1, mullions = false }) {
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
        if (abs(vWinN.y) < 0.5) {
          vec2 t = normalize(vec2(-vWinN.z, vWinN.x));
          vec2 q = vec2(dot(vWinPos.xz, t) / ${f(cellW)}, (vWinPos.y - ${f(y0)}) / ${f(cellH)});
          vec2 cell = floor(q), g = fract(q);
          ${mullions ? `
          float mx = abs(fract(q.x * 2.0) - 0.5);                 // a mullion every half bay
          float mullion = 1.0 - smoothstep(0.47, 0.49, mx);
          float transom = 1.0 - smoothstep(0.012, 0.03, abs(g.y - 0.72));
          diffuseColor.rgb *= mix(1.0, 0.25, max(1.0 - mullion, transom));` : ''}
          if (uLights > 0.0) {
            float h = winHash(cell + floor(vWinN.xz * 3.0 + 7.0));
            float lit = step(1.0 - ${f(density)} * uLights, h) * step(0.0, q.y);
            float pane = step(0.06, g.x) * step(g.x, 0.94) * step(0.1, g.y) * step(g.y, 0.9);
            vec3 tint = mix(uWarm, uWarm * vec3(0.82, 0.95, 1.2), step(0.82, winHash(cell * 1.7)));
            totalEmissiveRadiance += tint * lit * pane * (0.5 + 0.9 * winHash(cell + 3.1)) * uLights * ${f(gain)};
          }
        }`);
  };
  material.customProgramCacheKey = () => `ivz-win-${cellW}-${cellH}-${y0}-${density}-${gain}-${mullions}`;
}

export function createMaterials(U) {
  const mat = {
    concrete: new THREE.MeshStandardMaterial({ color: 0xd3cdc2, roughness: 0.62 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x7c6143, metalness: 0.85, roughness: 0.34 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9eabb2, metalness: 1, roughness: 0.06 }),
    podiumGlass: new THREE.MeshStandardMaterial({ color: 0x8d989e, metalness: 1, roughness: 0.1 }),
    balustrade: new THREE.MeshStandardMaterial({ color: 0x9fb4bd, metalness: 0.3, roughness: 0.08, transparent: true, opacity: 0.3, depthWrite: false }),
    soffit: new THREE.MeshBasicMaterial({ color: 0xffd6a0 }),
    lantern: new THREE.MeshStandardMaterial({ color: 0x15120e, emissive: 0xffd7a0, emissiveIntensity: 0 }),
    city: new THREE.MeshStandardMaterial({ color: 0xc9c4ba, roughness: 0.9 }),
    ground: new THREE.MeshStandardMaterial({ color: 0x1d1c1a, roughness: 1 }),
    paving: new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.85 }),
    lawn: new THREE.MeshStandardMaterial({ color: 0x33402a, roughness: 0.95 }),
    hedge: new THREE.MeshStandardMaterial({ color: 0x26321f, roughness: 0.95 }),
    water: new THREE.MeshStandardMaterial({ color: 0x1f2a2e, metalness: 1, roughness: 0.04 }),
    road: new THREE.MeshStandardMaterial({ color: 0x131314, roughness: 0.92 }),
    canopy: new THREE.MeshStandardMaterial({ color: 0x2d3a25, roughness: 0.95, flatShading: true }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x3a2d22, roughness: 0.9 }),
    roadLine: new THREE.MeshBasicMaterial({ color: ACCENT }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffd29a }),
  };
  windowLights(mat.city, U, { cellW: 3.2, cellH: 3.4, density: 0.32, gain: 0.5 });
  windowLights(mat.podiumGlass, U, { cellW: 3, cellH: 5, density: 0.92, gain: 1.1, mullions: true });
  return mat;
}

/* ------------------------------------------------------------------------------------------------ */

export const PODIUM = { w: 46, d: 36, h: 10 };
const FH = 3.4, CROWN = 10, LOGGIA = 1.8;
/** Two stacked volumes; loggias are bay ranges (3 m bays, counted from the left) on the main and rear facades. */
const SEGMENTS = [
  { w: 30, d: 22, floors: 20, loggias: [[1, 3], [7, 9]] },
  { w: 24, d: 18, floors: 10, loggias: [[1, 3], [5, 7]] },
];

/** The tower. Returns its root group. */
export function buildTower(mat, U) {
  const group = new THREE.Group();
  const glass = [], concrete = [], bronze = [], rails = [], soffits = [], balustrades = [];

  // podium: two glazed retail floors, fins every 3 m, a canopy over the entrance, a roof garden
  const P = PODIUM;
  const pg = new THREE.Mesh(new THREE.BoxGeometry(P.w - 1.2, P.h, P.d - 1.2), mat.podiumGlass);
  pg.position.y = P.h / 2; pg.castShadow = pg.receiveShadow = true;
  group.add(pg);
  concrete.push([P.w + 0.6, 0.5, P.d + 0.6, 0, 5, 0], [P.w + 0.8, 0.9, P.d + 0.8, 0, P.h, 0]);
  for (let x = -P.w / 2 + 3; x < P.w / 2 - 1; x += 3) bronze.push([0.16, P.h, 0.5, x, P.h / 2, P.d / 2 + 0.2], [0.16, P.h, 0.5, x, P.h / 2, -P.d / 2 - 0.2]);
  for (let z = -P.d / 2 + 3; z < P.d / 2 - 1; z += 3) bronze.push([0.5, P.h, 0.16, P.w / 2 + 0.2, P.h / 2, z], [0.5, P.h, 0.16, -P.w / 2 - 0.2, P.h / 2, z]);
  concrete.push([16, 0.4, 7, 0, 4.6, P.d / 2 + 3.5]);                             // entrance canopy
  for (const x of [-7.6, 7.6]) concrete.push([0.5, 4.4, 0.5, x, 2.2, P.d / 2 + 6.6]); // canopy columns
  const roofGarden = [[P.w - 4, 0.5, (P.d - 22) / 2 - 1.5, 0, P.h + 0.7, (P.d + 22) / 4 + 0.6], [P.w - 4, 0.5, (P.d - 22) / 2 - 1.5, 0, P.h + 0.7, -(P.d + 22) / 4 - 0.6]];

  let y = P.h;
  SEGMENTS.forEach((s, si) => {
    const h = s.floors * FH, top = si === SEGMENTS.length - 1;
    const hw = s.w / 2, hd = s.d / 2, yc = y + h / 2;
    // glazing: a core recessed to the loggia line, then fill boxes out to the face line between loggias
    glass.push([s.w - 0.4, h, s.d - 2 * LOGGIA, 0, yc, 0]);
    const bays = s.w / 3, open = new Set();
    s.loggias.forEach(([a, b]) => { for (let k = a; k < b; k++) open.add(k); });
    let run = null;
    for (let k = 0; k <= bays; k++) {
      if (k < bays && !open.has(k)) { if (run === null) run = k; continue; }
      if (run !== null) {
        const x0 = -hw + run * 3 + 0.2 * (run === 0), x1 = -hw + k * 3 - 0.2 * (k === bays);
        for (const sz of [1, -1]) glass.push([x1 - x0, h, LOGGIA - 0.2, (x0 + x1) / 2, yc, sz * (hd - LOGGIA / 2 - 0.1)]);
        run = null;
      }
    }
    // slabs (also the balcony floors)
    for (let i = 1; i <= s.floors; i++) concrete.push([s.w + 0.6, i === s.floors ? 0.9 : 0.32, s.d + 0.6, 0, y + i * FH, 0]);
    // loggias: side walls, glass balustrades with bronze rails, soffit lights under each slab
    s.loggias.forEach(([a, b]) => {
      const x0 = -hw + a * 3, x1 = -hw + b * 3, lw = x1 - x0, cx = (x0 + x1) / 2;
      for (const sz of [1, -1]) {
        concrete.push([0.3, h, LOGGIA, x0, yc, sz * (hd - LOGGIA / 2)], [0.3, h, LOGGIA, x1, yc, sz * (hd - LOGGIA / 2)]);
        for (let i = 0; i < s.floors; i++) {
          const fy = y + i * FH;
          balustrades.push([lw - 0.3, 1.05, 0.04, cx, fy + 0.16 + 0.53, sz * (hd - 0.12)]);
          rails.push([lw - 0.3, 0.06, 0.1, cx, fy + 0.16 + 1.08, sz * (hd - 0.12)]);
          soffits.push([lw - 0.9, 0.05, 0.3, cx, fy + FH - 0.2, sz * (hd - LOGGIA / 2)]);
        }
      }
    });
    // fins: every 1.5 m on the side faces; on the main and rear faces only between loggias.
    // On the top volume they rise past the roof to form the crown.
    const fh = h + (top ? CROWN : 0), fy = y + fh / 2;
    const inLoggia = (x) => s.loggias.some(([a, b]) => x > -hw + a * 3 - 0.01 && x < -hw + b * 3 + 0.01); // edges have walls
    for (let x = -hw + 1.5; x < hw - 0.1; x += 1.5) {
      for (const sz of [1, -1]) {
        if (!inLoggia(x)) bronze.push([0.12, fh, 0.55, x, fy, sz * (hd + 0.3)]);
        else if (top) bronze.push([0.12, CROWN, 0.55, x, y + h + CROWN / 2, sz * (hd + 0.3)]); // the crown runs all the way round
      }
    }
    for (let z = -hd + 1.5; z < hd - 0.1; z += 1.5) for (const sx of [1, -1]) bronze.push([0.36, fh, 0.12, sx * (hw + 0.2), fy, z]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) concrete.push([0.9, fh, 0.9, sx * hw, fy, sz * hd]);
    if (top) {
      const yt = y + h + CROWN;
      bronze.push([s.w + 1.6, 0.6, 0.8, 0, yt, hd + 0.3], [s.w + 1.6, 0.6, 0.8, 0, yt, -hd - 0.3]);
      bronze.push([0.8, 0.6, s.d + 1.6, hw + 0.3, yt, 0], [0.8, 0.6, s.d + 1.6, -hw - 0.3, yt, 0]);
      concrete.push([s.w * 0.42, 4.2, s.d * 0.42, 0, y + h + 2.1, 0]);   // plant room
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(s.w - 1.6, 1.2, s.d - 1.6), mat.lantern);
      lantern.position.y = yt - 1.8;
      group.add(lantern);
    } else {
      // setback terrace on the lower volume's roof: planters along the edge
      for (const sz of [1, -1]) concrete.push([s.w - 2, 0.9, 1.2, 0, y + h + 0.9, sz * (hd - 1)]);
    }
    y += h;
  });

  const towerGlass = mat.glass.clone();
  windowLights(towerGlass, U, { cellW: 3, cellH: FH, y0: PODIUM.h, density: 0.6, mullions: true });
  group.add(boxes(glass, towerGlass));
  group.add(boxes(concrete, mat.concrete));
  group.add(boxes([...bronze, ...rails], mat.bronze));
  group.add(boxes(roofGarden, mat.lawn, { cast: false }));
  group.add(boxes(balustrades, mat.balustrade, { cast: false, receive: false }));
  group.add(boxes(soffits, mat.soffit, { cast: false, receive: false }));
  return group;
}

/* ------------------------------------------------------------------------------------------------ */

/** Site, roads and city. `light` (0–1) is applied each frame by the scene for lamps and road lines. */
export function buildSite(mat, { phone = false } = {}) {
  const group = new THREE.Group();
  const path = pathSamples();
  const clearOfCamera = (x, z, r, h) => path.every(([px, py, pz]) => py > h + 6 || Math.hypot(px - x, pz - z) > r + 6);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(1600, 48), mat.ground);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  group.add(ground);

  // forecourt: paving, a reflecting pool on the entrance axis, lawns, hedges, bollards
  group.add(boxes([[112, 0.3, 112, 0, 0.15, 12]], mat.paving, { cast: false }));
  group.add(boxes([[9, 0.36, 30, 0, 0.18, 46]], mat.water, { cast: false }));
  const lawns = [[30, 0.42, 34, -30, 0.21, 44], [30, 0.42, 34, 30, 0.21, 44], [24, 0.42, 26, -38, 0.21, -30], [24, 0.42, 26, 38, 0.21, -30]];
  group.add(boxes(lawns, mat.lawn, { cast: false }));
  const hedges = [];
  for (const sx of [-1, 1]) hedges.push([0.9, 1, 34, sx * 15.5, 0.5, 44], [30, 1, 0.9, sx * 30, 0.5, 61.5]);
  group.add(boxes(hedges, mat.hedge));
  const bollards = [];
  for (let z = 33; z <= 59; z += 4.5) for (const sx of [-1, 1]) bollards.push([0.22, 0.9, 0.22, sx * 6.2, 0.45, z]);
  group.add(boxes(bollards, mat.lamp, { cast: false, receive: false }));

  // trees: an alley either side of the pool, groups on the lawns
  const r = rng(11), spots = [];
  for (let z = 32; z <= 60; z += 7) for (const sx of [-1, 1]) spots.push([sx * 11, z]);
  for (let i = 0; i < (phone ? 10 : 22); i++) spots.push([(r() < 0.5 ? -1 : 1) * (20 + r() * 34), -48 + r() * 112]);
  const trees = spots.filter(([x, z]) => Math.abs(x) > 8 && !(Math.abs(x) < 26 && Math.abs(z) < 20) && clearOfCamera(x, z, 4, 10));
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.3, 3.4, 6), mat.trunk, trees.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat.canopy, trees.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  trees.forEach(([x, z], i) => {
    const k = 0.85 + r() * 0.45;
    trunk.setMatrixAt(i, m.compose(p.set(x, 1.7 * k, z), q.identity(), s.set(k, k, k)));
    crown.setMatrixAt(i * 2, m.compose(p.set(x, 4.6 * k, z), q.setFromAxisAngle(up, r() * 6), s.set(2.6 * k, 2.2 * k, 2.6 * k)));
    crown.setMatrixAt(i * 2 + 1, m.compose(p.set(x + 0.4, 6.6 * k, z - 0.3), q.setFromAxisAngle(up, r() * 6), s.set(1.8 * k, 1.7 * k, 1.8 * k)));
  });
  [trunk, crown].forEach((o) => { o.castShadow = true; o.receiveShadow = true; o.computeBoundingSphere(); group.add(o); });

  // road grid: dark carriageways traced by thin accent lines, street lamps near the site
  const SPACING = 120, EXTENT = phone ? 600 : 840, W = 14, roads = [], lines = [], poles = [], heads = [];
  // the four roads framing the site, then the grid continuing outwards every 120 m
  const grid = (lo, hi) => {
    const out = [lo, hi];
    for (let k = 1; k * SPACING < EXTENT; k++) out.push(lo - k * SPACING, hi + k * SPACING);
    return out.filter((v) => Math.abs(v) < EXTENT);
  };
  const xs = grid(-70, 70), zs = grid(-58, 82);
  xs.forEach((c) => { roads.push([W, 0.34, EXTENT * 2, c, 0.17, 0]); for (const e of [-1, 1]) lines.push([0.28, 0.36, EXTENT * 2, c + e * (W / 2 - 0.6), 0.2, 0]); });
  zs.forEach((c) => { roads.push([EXTENT * 2, 0.34, W, 0, 0.17, c]); for (const e of [-1, 1]) lines.push([EXTENT * 2, 0.36, 0.28, 0, 0.2, c + e * (W / 2 - 0.6)]); });
  group.add(boxes(roads, mat.road, { cast: false }));
  group.add(boxes(lines, mat.roadLine, { cast: false, receive: false }));
  const lamp = (x, z) => { if (clearOfCamera(x, z, 1, 8)) { poles.push([0.16, 7, 0.16, x, 3.5, z]); heads.push([0.6, 0.3, 0.6, x, 7.1, z]); } };
  for (let t = -220; t <= 220; t += 22) for (const e of [-1, 1]) {
    for (const c of [-70, 70]) lamp(c + e * (W / 2 + 1.4), t);
    for (const c of [-58, 82]) lamp(t, c + e * (W / 2 + 1.4));
  }
  group.add(boxes(poles, mat.road, { receive: false }));
  group.add(boxes(heads, mat.lamp, { cast: false, receive: false }));

  // city: pale massing in the blocks between roads, lower near the tower, off the camera path
  const cr = rng(2027), blocks = [];
  const target = phone ? 70 : 170;
  const onRoad = (x, z, hw, hd) => xs.some((c) => Math.abs(x - c) < W / 2 + hw + 3) || zs.some((c) => Math.abs(z - c) < W / 2 + hd + 3);
  for (let tries = 0; blocks.length < target && tries < target * 40; tries++) {
    const x = (cr() * 2 - 1) * EXTENT * 0.92, z = (cr() * 2 - 1) * EXTENT * 0.92, d = Math.hypot(x, z);
    if (Math.abs(x) < 66 && Math.abs(z) < 74) continue;                 // the site
    const w = 14 + cr() * 22, dd = 14 + cr() * 22;
    let h = d < 160 ? 8 + cr() * 18 : d < 320 ? 10 + Math.pow(cr(), 1.5) * 34 : 12 + Math.pow(cr(), 2) * 46;
    if (d > 300 && cr() < 0.12) h = 50 + cr() * 40;
    if (onRoad(x, z, w / 2, dd / 2)) continue;
    if (!path.every(([px, py, pz]) => py > h + 8 || Math.abs(px - x) > w / 2 + 10 || Math.abs(pz - z) > dd / 2 + 10)) continue;
    if (blocks.some(([bw, , bd, bx, , bz]) => Math.abs(bx - x) < (bw + w) / 2 + 5 && Math.abs(bz - z) < (bd + dd) / 2 + 5)) continue;
    blocks.push([w, h, dd, x, h / 2, z]);
  }
  group.add(boxes(blocks, mat.city));
  return group;
}

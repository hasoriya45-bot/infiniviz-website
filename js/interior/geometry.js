/**
 * Geometry built in code for the look-dev interior: herringbone parquet, upholstery,
 * cushions, curtains and real-world (metre-based) texture coordinates.
 * All dimensions are in metres.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Small deterministic random generator so the floor looks the same on every load. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Box-projected UVs in metres: each vertex takes the two world axes perpendicular to its
 * dominant normal, so textures keep their real size on every face (set texture.repeat
 * to 1 / real tile size). `rotate` swaps U and V (to turn wood grain).
 */
export function boxUV(geo, { rotate = false, offset = [0, 0] } = {}) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i) * Math.sign(n.getX(i) || 1); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i) * -Math.sign(n.getY(i) || 1); }
    else { u = p.getX(i) * -Math.sign(n.getZ(i) || 1); v = p.getY(i); }
    if (rotate) [u, v] = [v, u];
    uv[i * 2] = u + offset[0]; uv[i * 2 + 1] = v + offset[1];
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * A soft upholstered block: rounded box whose faces bulge outward like a filled cushion.
 * `puff` is the bulge at the centre of the largest face, in metres.
 */
export function cushionBox(w, h, d, { radius = 0.04, puff = 0.015, segments = 6, sag = 0 } = {}) {
  let g = new RoundedBoxGeometry(w, h, d, segments, radius);
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const x = v.x / hx, y = v.y / hy, z = v.z / hz;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    // bulge falls off towards the edges of the face it belongs to
    let f;
    if (ay >= ax && ay >= az) f = (1 - x * x) * (1 - z * z);
    else if (ax >= az) f = (1 - y * y) * (1 - z * z) * 0.6;
    else f = (1 - x * x) * (1 - y * y) * 0.6;
    f = Math.max(0, f);
    v.addScaledVector(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)), puff * f);
    // seat sag: the top dips slightly where people sit
    if (sag && y > 0.5) v.y -= sag * (1 - x * x) * (1 - z * z) * Math.min(1, (y - 0.5) * 2);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return boxUV(g);
}

/** Throw pillow: two puffed surfaces joined at a pinched seam. */
export function pillow(w = 0.5, h = 0.5, t = 0.15, seg = 40) {
  const pos = [], idx = [];
  const sides = [1, -1];
  sides.forEach((side, s) => {
    for (let j = 0; j <= seg; j++) {
      for (let i = 0; i <= seg; i++) {
        const u = i / seg * 2 - 1, v = j / seg * 2 - 1;
        const fx = 1 - Math.pow(Math.abs(u), 2.4), fy = 1 - Math.pow(Math.abs(v), 2.4);
        // corners pull in a little, like a real filled pillow
        const pinch = 1 - 0.06 * Math.pow(Math.abs(u * v), 1.5);
        const z = side * (t / 2) * Math.pow(Math.max(fx * fy, 0), 0.55);
        pos.push(u * w / 2 * pinch, v * h / 2 * pinch, z);
      }
    }
    const o = s * (seg + 1) * (seg + 1);
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = o + j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      if (side > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
    }
  });
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = mergeVertices(g, 1e-6); // weld the seam so it shades smoothly
  g.computeVertexNormals();
  // planar UVs in metres
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = p.getY(i); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Wave-pleat curtain hanging from y=0 down to -height, gathered to `width`. */
export function curtain(width, height, { pleat = 0.11, depth = 0.045, seg = 120 } = {}) {
  const g = new THREE.PlaneGeometry(width, height, seg, 24);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const t = (x + width / 2) / pleat * Math.PI * 2;
    // folds open up slightly towards the hem, with a little irregularity
    const hem = 1 + 0.25 * ((height / 2 - y) / height);
    p.setXYZ(i, x, y - height / 2, Math.sin(t) * depth * hem * (0.9 + 0.1 * Math.sin(t * 0.37)));
    // fabric length runs along the folds (unfolded width), in metres
    uv.setXY(i, (x + width / 2) * 1.6, y);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Herringbone parquet, one plank at a time, clipped to the room rectangle.
 * Each plank gets its own patch of the wood scan (random offset and direction) and a
 * slight tone variation, with a hairline gap so the darker base shows as real joints.
 */
export function herringbone({ minX, maxX, minZ, maxZ, L = 0.49, W = 0.07, gap = 0.0011, seed = 11, tone = 0.07 }) {
  const rand = rng(seed);
  const c = Math.SQRT1_2;
  const toWorld = (u, v) => [(u - v) * c, (u + v) * c];
  const pos = [], nor = [], uvs = [], col = [], idx = [];
  const reach = (Math.abs(minX) + Math.abs(maxX) + Math.abs(minZ) + Math.abs(maxZ));
  const M = Math.ceil(reach / L) + 2, K = Math.ceil(reach * 2 / W) + 4;

  const clip = (poly) => { // Sutherland–Hodgman against the four room edges
    const edges = [[0, 1, minX], [0, -1, -maxX], [2, 1, minZ], [2, -1, -maxZ]];
    let out = poly;
    for (const [axis, sgn, lim] of edges) {
      const inp = out; out = [];
      if (!inp.length) break;
      const val = (pt) => sgn * pt[axis] - lim;
      for (let i = 0; i < inp.length; i++) {
        const a = inp[i], b = inp[(i + 1) % inp.length];
        const da = val(a), db = val(b);
        if (da >= 0) out.push(a);
        if ((da >= 0) !== (db >= 0)) {
          const t = da / (da - db);
          out.push(a.map((x, k) => x + (b[k] - x) * t));
        }
      }
    }
    return out;
  };

  const addPlank = (u0, v0, du, dv, alongU) => {
    const g = gap / 2;
    // corners in pattern space (u, v), shrunk by half the joint gap
    const corners = [[u0 + g, v0 + g], [u0 + du - g, v0 + g], [u0 + du - g, v0 + dv - g], [u0 + g, v0 + dv - g]];
    // quick reject
    const ws = corners.map(([u, v]) => toWorld(u, v));
    if (ws.every(([x]) => x < minX) || ws.every(([x]) => x > maxX) || ws.every(([, z]) => z < minZ) || ws.every(([, z]) => z > maxZ)) return;
    const flip = rand() < 0.5 ? -1 : 1;
    const offU = rand() * 4, offV = rand() * 4;
    // grain runs along the plank's length: texture V follows the long side
    const poly = corners.map(([u, v], i) => {
      const [x, z] = ws[i];
      const s = alongU ? (u - u0) : (v - v0);   // along the length
      const t = alongU ? (v - v0) : (u - u0);   // across the width
      return [x, 0, z, t * flip + offU, s * flip + offV];
    });
    const cl = clip(poly);
    if (cl.length < 3) return;
    const shade = 1 + (rand() - 0.5) * 2 * tone;
    const warm = (rand() - 0.5) * 0.03;
    const base = pos.length / 3;
    for (const q of cl) {
      pos.push(q[0], 0, q[2]); nor.push(0, 1, 0); uvs.push(q[3], q[4]);
      col.push(shade * (1 + warm), shade, shade * (1 - warm), 1); // RGBA: the path tracer multiplies albedo by all four
    }
    for (let i = 1; i < cl.length - 1; i++) idx.push(base, base + i + 1, base + i);
  };

  for (let m = -M; m <= M; m++) {
    for (let k = -K; k <= K; k++) {
      const u = k * W + m * L, v = k * W - m * L;
      addPlank(u, v, L, W, true);        // plank along u
      addPlank(u, v + W, W, L, false);   // plank along v
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

/* ------------------------------------------------------------------ joinery helpers */

/** A crisp box with a tiny rounded edge (real joinery is never perfectly sharp), UVs in metres. */
export function block(w, h, d, { radius = 0.003, rotateUV = false } = {}) {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2.01, h / 2.01, d / 2.01));
  return boxUV(g, { rotate: rotateUV });
}

/**
 * A row of books standing on a shelf. Each book: cover (cloth/paper colour) and a cream
 * page block set back 3 mm from the cover edges, as on a real hardback.
 */
export function bookRow(count, seed = 3) {
  const rand = rng(seed);
  const palette = [0x2f3a35, 0x8a6d4f, 0xd9d2c4, 0x5c4a3c, 0x9b9a92, 0x3b4252, 0xb88a5a, 0x6d2f2a, 0xe8e2d6];
  const books = [];
  let x = 0;
  for (let i = 0; i < count; i++) {
    const t = 0.018 + rand() * 0.03, h = 0.2 + rand() * 0.09, d = 0.14 + rand() * 0.06;
    const lean = i === count - 1 ? 0.18 : 0;
    books.push({ x: x + t / 2, t, h, d, color: palette[Math.floor(rand() * palette.length)], lean });
    x += t + 0.0015;
  }
  return { books, length: x };
}

/** Bar stool: round oak seat, slim powder-coated steel frame with a footrest ring. */
export function stoolParts(seatH = 0.66) {
  const seat = new THREE.CylinderGeometry(0.185, 0.18, 0.035, 48, 1);
  seat.translate(0, seatH - 0.0175, 0);
  // cushion-like dished top edge: soften by bevelling the top ring
  const frame = [];
  const legR = 0.011, spread = 0.2, top = seatH - 0.035;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const bottom = new THREE.Vector3(Math.cos(a) * spread, 0, Math.sin(a) * spread);
    const topP = new THREE.Vector3(Math.cos(a) * 0.12, top, Math.sin(a) * 0.12);
    const len = bottom.distanceTo(topP);
    const leg = new THREE.CylinderGeometry(legR, legR, len, 16);
    const mid = bottom.clone().add(topP).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), topP.clone().sub(bottom).normalize());
    leg.applyQuaternion(q); leg.translate(mid.x, mid.y, mid.z);
    frame.push(leg);
  }
  const ringY = 0.24, ringR = 0.2 - (0.2 - 0.12) * (ringY / top);
  const ring = new THREE.TorusGeometry(ringR, 0.008, 12, 64);
  ring.rotateX(Math.PI / 2); ring.translate(0, ringY, 0);
  frame.push(ring);
  boxUV(seat);
  return { seat, frame };
}

/** Kitchen tap: round base, a tall swan-neck spout and a side lever, as one geometry. */
export function tapGeometry() {
  const parts = [];
  const base = new THREE.CylinderGeometry(0.026, 0.028, 0.06, 32); base.translate(0, 0.03, 0); parts.push(base);
  const riser = new THREE.CylinderGeometry(0.014, 0.014, 0.26, 24); riser.translate(0, 0.19, 0); parts.push(riser);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.32, 0), new THREE.Vector3(0, 0.38, 0.02), new THREE.Vector3(0, 0.39, 0.1),
    new THREE.Vector3(0, 0.36, 0.17), new THREE.Vector3(0, 0.3, 0.2),
  ]);
  parts.push(new THREE.TubeGeometry(curve, 48, 0.012, 16, false));
  const lever = new THREE.CylinderGeometry(0.005, 0.005, 0.09, 12); lever.rotateZ(Math.PI / 2.4); lever.translate(0.05, 0.1, 0); parts.push(lever);
  return parts;
}

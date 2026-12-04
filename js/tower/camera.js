/**
 * Tower study camera: one view per caption, eased between neighbours so the camera settles at each.
 * Angles are degrees around the tower (0 = the main facade, +z); r = distance; y = eye height;
 * ty = look-at height. The tower is about 122 m tall (podium 10 m, 30 floors, 10 m crown).
 */
export const H = 122;

export const VIEWS = [
  { ang: 32, r: 300, y: 268, ty: 46, fov: 32 },   // 1 aerial: the tower in its city
  { ang: -16, r: 215, y: 70, ty: 62, fov: 38 },   // 2 round to the main facade: the whole silhouette
  { ang: 14, r: 52, y: 52, ty: 66, fov: 42 },     // 3 close: loggias, slab edges, fins, mullions
  { ang: 36, r: 124, y: 4, ty: 60, fov: 50 },     // 4 ground level beyond the garden, dusk
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

/** Camera view at scroll progress p (0–1). `portrait` pulls the wide views back so the tower fits a phone. */
export function viewAt(p, out = {}, { portrait = 0 } = {}) {
  const n = VIEWS.length - 1, x = clamp01(p) * n, i = Math.min(n - 1, Math.floor(x)), t = smoother(x - i);
  const a = VIEWS[i], b = VIEWS[i + 1];
  for (const k of ['ang', 'r', 'y', 'ty', 'fov']) out[k] = lerp(a[k], b[k], t);
  if (portrait > 0) { out.r *= 1 + portrait * 0.5; out.y *= 1 + portrait * 0.25; out.fov += portrait * 8; }
  return out;
}

/** World positions along the whole camera path (for keeping the city and trees out of its way). */
export function pathSamples(step = 0.004) {
  const pts = [], v = {};
  for (let p = 0; p <= 1.0001; p += step) {
    viewAt(p, v);
    const a = (v.ang * Math.PI) / 180;
    pts.push([Math.sin(a) * v.r, v.y, Math.cos(a) * v.r]);
    viewAt(p, v, { portrait: 1 });
    const b = (v.ang * Math.PI) / 180;
    pts.push([Math.sin(b) * v.r, v.y, Math.cos(b) * v.r]);
  }
  return pts;
}

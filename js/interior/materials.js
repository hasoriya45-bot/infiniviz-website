/**
 * Physically based materials for the interior, from CC0 scans (Poly Haven, ambientCG)
 * compressed to KTX2 (Basis Universal). Per material: colour (sRGB), OpenGL normal map,
 * ARM map (R = ambient occlusion, G = roughness, B = metalness).
 *   desktop: colour 4K (loaded after a fast 2K first pass), normal + ARM 2K
 *   phones:  colour 2K, normal + ARM 1K
 * Geometry UVs are in metres, so each texture repeats at its real-world size.
 */
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

export const ASSETS = new URL('../../assets/interior/', import.meta.url).href;
const TRANSCODER = new URL('../../vendor/r187/three/examples/jsm/libs/basis/', import.meta.url).href;

/** Real-world size of one texture tile, in metres. */
const SIZE = {
  white_oak_veneer: 0.5, mocha_oak_veneer: 1.0, plastered_wall: 2.0, poly_wool_herringbone: 0.27,
  rough_linen: 0.27, walnut_veneer_02: 1.0, black_oak_veneer: 1.0, marble012: 2.4, travertine004: 1.2,
};

export function createMaterials(renderer, { tier = 'desktop', manager } = {}) {
  const ktx2 = new KTX2Loader(manager).setTranscoderPath(TRANSCODER).detectSupport(renderer);
  const R = tier === 'desktop' ? { diff: '2k', diffFinal: '4k', nor: '2k', arm: '2k' } : { diff: '2k', diffFinal: '2k', nor: '1k', arm: '1k' };
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();          // url -> Promise<Texture>
  const users = new Map();          // `${id}:${map}` -> [{ material, slot }]
  const pending = [];

  const load = (id, map, res) => {
    const url = `${ASSETS}tex/${id}/${id}_${map}_${res}.ktx2`;
    if (!cache.has(url)) {
      cache.set(url, ktx2.loadAsync(url).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(1 / SIZE[id], 1 / SIZE[id]);
        t.anisotropy = aniso;
        t.needsUpdate = true;
        return t;
      }));
    }
    return cache.get(url);
  };
  const bind = (material, slot, id, map, res) => {
    const key = `${id}:${map}`;
    if (!users.has(key)) users.set(key, []);
    users.get(key).push({ material, slot });
    pending.push(load(id, map, res).then((t) => { material[slot] = t; material.needsUpdate = true; }));
  };

  /** Scanned material. `paint` keeps the paint colour as albedo (no scanned colour map). */
  const scanned = (id, params = {}, { paint = false, normalScale = 1, diff = 'diff' } = {}) => {
    const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 0, normalScale: new THREE.Vector2(normalScale, normalScale), ...params });
    m.name = id;
    if (!paint) bind(m, 'map', id, diff, R.diff);
    bind(m, 'normalMap', id, 'nor', R.nor);
    bind(m, 'roughnessMap', id, 'arm', R.arm);
    bind(m, 'aoMap', id, 'arm', R.arm);
    return m;
  };
  const sheen = (c) => ({ sheen: 1, sheenRoughness: 0.8, sheenColor: new THREE.Color(c) });

  const covers = new Map();
  const lib = {
    // floors (herringbone planks carry RGBA vertex tone variation)
    oakFloor: scanned('white_oak_veneer', { vertexColors: true, color: 0xf3e6d6, clearcoat: 0.18, clearcoatRoughness: 0.35 }),
    mochaFloor: scanned('mocha_oak_veneer', { vertexColors: true, color: 0x9c8672, clearcoat: 0.18, clearcoatRoughness: 0.35 }),
    floorJoint: new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.9 }),
    // painted plaster: the scan gives relief, roughness and occlusion; the paint is the colour
    plaster: scanned('plastered_wall', { color: 0xe8e2d9 }, { paint: true, normalScale: 0.7 }),
    plasterGreige: scanned('plastered_wall', { color: 0xc9beb0 }, { paint: true, normalScale: 0.7 }),
    ceiling: scanned('plastered_wall', { color: 0xf1eee9 }, { paint: true, normalScale: 0.3 }),
    skirting: new THREE.MeshPhysicalMaterial({ color: 0xe9e4dc, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
    shadowGap: new THREE.MeshStandardMaterial({ color: 0x1b1916, roughness: 0.9 }),
    // upholstery and textiles
    woolHerringbone: scanned('poly_wool_herringbone', { color: 0xd6d0c7, ...sheen(0xbdb4a8), sheenRoughness: 0.75 }),
    linenOat: scanned('rough_linen', { color: 0xe2d6c2, ...sheen(0xd8ccb8) }, { diff: 'diff' }),
    linenTerracotta: scanned('rough_linen', { color: 0xb8714f, ...sheen(0xd09a7c) }),
    linenSage: scanned('rough_linen', { color: 0x9fa58e, ...sheen(0xb8bda7) }),
    curtainLinen: scanned('rough_linen', { color: 0xf0e9de, ...sheen(0xf4efe7), sheenRoughness: 0.85, side: THREE.DoubleSide, transmission: 0, thickness: 0.001, ior: 1.2, emissive: new THREE.Color(0xf3ede4), emissiveIntensity: 0 }, { normalScale: 0.7 }),
    rugWool: scanned('rough_linen', { color: 0xb3a998, ...sheen(0xc9c0b2), sheenRoughness: 0.9 }, { normalScale: 1.4 }),
    // joinery
    oakBlock: scanned('mocha_oak_veneer', { color: 0x8a6c52, clearcoat: 0.25, clearcoatRoughness: 0.3 }),
    walnut: scanned('walnut_veneer_02', { color: 0xffffff, clearcoat: 0.22, clearcoatRoughness: 0.4 }),
    blackOak: scanned('black_oak_veneer', { color: 0xffffff, clearcoat: 0.2, clearcoatRoughness: 0.45 }),
    plinth: new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.7 }),
    // stone: polished/sealed Carrara, honed travertine
    marble: scanned('marble012', { color: 0xffffff, clearcoat: 0.55, clearcoatRoughness: 0.1 }),
    travertine: scanned('travertine004', { color: 0xffffff, clearcoat: 0.15, clearcoatRoughness: 0.35 }),
    // metal and glass
    steelFrame: new THREE.MeshPhysicalMaterial({ color: 0x1d1c1a, roughness: 0.55, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.5 }),
    steel: new THREE.MeshPhysicalMaterial({ color: 0xcfcfca, roughness: 0.3, metalness: 1 }),
    blackGlass: new THREE.MeshPhysicalMaterial({ color: 0x0b0b0b, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, metalness: 0, transmission: 1, ior: 1.52, thickness: 0, specularIntensity: 1 }),
    downlightTrim: new THREE.MeshStandardMaterial({ color: 0xf2f0ec, roughness: 0.45 }),
    downlightLens: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.3, emissive: new THREE.Color(0xffd2a0), emissiveIntensity: 0 }),
    bookPages: new THREE.MeshStandardMaterial({ color: 0xece5d6, roughness: 0.92 }),
    bookCover(color) {
      if (!covers.has(color)) covers.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.78 }));
      return covers.get(color);
    },
  };
  // linen is scanned blue; its colour map is a neutral grey version, tinted per material
  for (const k of ['linenOat', 'linenTerracotta', 'linenSage', 'curtainLinen', 'rugWool']) lib[k].userData.gray = true;

  return {
    lib,
    ktx2,
    ready: () => Promise.all(pending),
    /** Desktop: swap the 2K colour maps for 4K once the room is on screen. */
    async upgrade() {
      if (R.diffFinal === R.diff) return false;
      const jobs = [];
      for (const [key, list] of users) {
        const [id, map] = key.split(':');
        if (map !== 'diff') continue;
        jobs.push(load(id, 'diff', R.diffFinal).then((t) => {
          for (const { material, slot } of list) { const old = material[slot]; material[slot] = t; material.needsUpdate = true; if (old && old !== t) old.dispose(); }
        }));
      }
      await Promise.all(jobs);
      return true;
    },
  };
}

/** Correlated colour temperature (Kelvin) to an sRGB colour, for lamp light. */
export function kelvin(k) {
  const t = k / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return new THREE.Color().setRGB(Math.min(255, Math.max(0, r)) / 255, Math.min(255, Math.max(0, g)) / 255, Math.min(255, Math.max(0, b)) / 255, THREE.SRGBColorSpace);
}

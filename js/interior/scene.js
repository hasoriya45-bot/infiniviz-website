/**
 * The InfiniViz showcase apartment: an open-plan living, dining and kitchen space,
 * built in code with real dimensions (metres). Soft furnishings and joinery are modelled
 * here; the lounge chair, dining chairs, plants, lamps and ceramics are CC0 scans.
 *
 *            front wall (z = +3) — sideboard · doorway to the hall
 *   living  |            dining            |  kitchen (island, tall units)
 *            back wall (z = −3) — floor-to-ceiling glazing · kitchen run
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { boxUV, herringbone, curtain, cushionBox, pillow, block, bookRow, stoolParts, tapGeometry } from './geometry.js';

export const ROOM = { minX: -4.5, maxX: 4.5, minZ: -3, maxZ: 3, height: 2.9, wall: 0.2 };
export const GLAZING = { minX: -4.1, maxX: 1.7, z: -3.05, bays: [-4.1, -2.94, -1.78, -0.62, 0.54, 1.7] };
export const DOOR = { minX: 2.75, maxX: 3.65, height: 2.35, hallDepth: 1.5 };

/** Viewpoints: 360° positions, walkthrough spawn points and thumbnails. */
export const VIEWS = [
  { id: 'entrance', label: 'Entrance', pos: [3.2, 1.6, 2.55], target: [-1.2, 1.0, -2.1], fov: 62 },
  { id: 'living', label: 'Living room', pos: [-1.3, 1.5, 1.5], target: [-3.9, 0.85, -1.3], fov: 58 },
  { id: 'sofa', label: 'From the sofa', pos: [-3.7, 1.15, -0.2], target: [1.6, 1.0, -1.6], fov: 60 },
  { id: 'dining', label: 'Dining', pos: [1.6, 1.5, 0.7], target: [-0.2, 0.95, -2.3], fov: 58 },
  { id: 'kitchen', label: 'Kitchen', pos: [0.5, 1.5, 1.35], target: [3.3, 1.0, -1.9], fov: 58 },
  { id: 'garden', label: 'Garden view', pos: [0.6, 1.5, 1.6], target: [-1.6, 1.25, -3.0], fov: 60 },
];

export function buildInterior(mat) {
  const root = new THREE.Group(); root.name = 'interior';
  const slots = { floor: [], walls: [], sofa: [], worktop: [], cabinetry: [] };
  const obstacles = []; // XZ boxes the walkthrough cannot enter: [minX, minZ, maxX, maxZ]
  const cutaway = { ceiling: [], walls: [] }; // hidden in the free-camera dollhouse view
  const lights = { windows: [], lamps: [], downlights: [], strips: [] };

  const mesh = (geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, receive = true, slot, name } = {}) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = cast; m.receiveShadow = receive;
    if (slot) { m.userData.slot = slot; slots[slot].push(m); }
    if (name) m.name = name;
    return m;
  };
  /** Axis-aligned box from min/max corners, UVs in metres. */
  const boxMM = (x0, y0, z0, x1, y1, z1, material, opts = {}) => {
    const g = opts.rounded ? new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, opts.rounded) : new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    boxUV(g, { rotate: opts.rotateUV });
    return mesh(g, material, opts);
  };
  const add = (parent, ...objs) => { objs.forEach((o) => parent.add(o)); return objs[0]; };

  const { minX, maxX, minZ, maxZ, height: H, wall: T } = ROOM;
  const top = H + 0.04;

  /* ---------------------------------------------------------------- shell */
  const shell = new THREE.Group(); shell.name = 'shell'; root.add(shell);
  // floor: dark joint base + herringbone oak, including the hall
  add(shell, mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ + DOOR.hallDepth).rotateX(-Math.PI / 2), mat.floorJoint, { y: -0.0015, z: DOOR.hallDepth / 2, cast: false }));
  add(shell, mesh(herringbone({ minX, maxX, minZ, maxZ }), mat.oakFloor, { cast: false, slot: 'floor', name: 'floor' }));
  add(shell, mesh(herringbone({ minX: DOOR.minX, maxX: DOOR.maxX, minZ: maxZ, maxZ: maxZ + T + DOOR.hallDepth, seed: 5 }), mat.oakFloor, { cast: false, slot: 'floor' }));

  const wall = (x0, z0, x1, z1, y0 = 0, y1 = top, facing) => {
    const w = boxMM(x0, y0, z0, x1, y1, z1, mat.plaster, { slot: 'walls' });
    w.userData.facing = facing; // outward normal, for the dollhouse cut-away
    if (facing) cutaway.walls.push(w);
    return add(shell, w);
  };
  wall(minX - T, minZ - T, minX, maxZ + T, 0, top, [-1, 0]);                 // left
  wall(maxX, minZ - T, maxX + T, maxZ + T, 0, top, [1, 0]);                  // right
  wall(minX, minZ - T, GLAZING.minX, minZ, 0, top, [0, -1]);                // back, beside the glazing
  wall(GLAZING.maxX, minZ - T, maxX, minZ, 0, top, [0, -1]);                // back, kitchen
  wall(GLAZING.minX, minZ - T, GLAZING.maxX, minZ, H, top, [0, -1]);        // head above the glazing
  wall(minX, maxZ, DOOR.minX, maxZ + T, 0, top, [0, 1]);                    // front, left of the door
  wall(DOOR.maxX, maxZ, maxX, maxZ + T, 0, top, [0, 1]);                    // front, right of the door
  wall(DOOR.minX, maxZ, DOOR.maxX, maxZ + T, DOOR.height, top, [0, 1]);     // over the door
  // the hall beyond the door: closed, softly lit
  const hall0 = maxZ + T, hall1 = maxZ + T + DOOR.hallDepth;
  wall(DOOR.minX - 0.2, hall0, DOOR.minX, hall1, 0, top, [-1, 0]);
  wall(DOOR.maxX, hall0, DOOR.maxX + 0.2, hall1, 0, top, [1, 0]);
  wall(DOOR.minX - 0.2, hall1, DOOR.maxX + 0.2, hall1 + 0.2, 0, top, [0, 1]);
  // door lining
  for (const x of [DOOR.minX, DOOR.maxX - 0.02]) add(shell, boxMM(x, 0, maxZ, x + 0.02, DOOR.height, maxZ + T, mat.skirting));
  add(shell, boxMM(DOOR.minX, DOOR.height - 0.02, maxZ, DOOR.maxX, DOOR.height, maxZ + T, mat.skirting));

  // ceiling with a 15 mm shadow gap all round
  const ceil = new THREE.Group(); ceil.name = 'ceiling'; shell.add(ceil);
  const gap = 0.015;
  add(ceil, boxMM(minX + gap, H, minZ + gap, maxX - gap, H + 0.03, maxZ - gap, mat.ceiling, { cast: false }));
  add(ceil, boxMM(minX - 0.01, top - 0.01, minZ - 0.01, maxX + 0.01, top, maxZ + 0.01, mat.shadowGap, { cast: false }));
  add(ceil, boxMM(DOOR.minX - 0.2, 2.6, hall0 - 0.01, DOOR.maxX + 0.2, 2.62, hall1, mat.ceiling, { cast: false }));
  cutaway.ceiling.push(ceil);

  // painted skirting on the solid walls
  const sk = 0.07, st = 0.012, skirt = (x0, z0, x1, z1) => add(shell, boxMM(x0, 0, z0, x1, sk, z1, mat.skirting, { rounded: 0.002 }));
  skirt(minX, minZ, minX + st, maxZ); skirt(maxX - st, -0.55, maxX, maxZ);
  skirt(minX, maxZ - st, DOOR.minX, maxZ); skirt(DOOR.maxX, maxZ - st, maxX, maxZ);
  skirt(minX, minZ, GLAZING.minX, minZ + st);

  /* ---------------------------------------------------------------- glazing */
  const glz = new THREE.Group(); glz.name = 'glazing'; shell.add(glz);
  const fw = 0.06, fd = 0.08, gz = GLAZING.z;
  add(glz, boxMM(GLAZING.minX, H - fw, gz - fd / 2, GLAZING.maxX, H, gz + fd / 2, mat.steelFrame));
  add(glz, boxMM(GLAZING.minX, 0, gz - fd / 2, GLAZING.maxX, 0.03, gz + fd / 2, mat.steelFrame));
  const b = GLAZING.bays;
  for (let i = 0; i < b.length; i++) {
    const w = i === 0 || i === b.length - 1 ? fw : 0.045, x = i === 0 ? b[i] + w / 2 : i === b.length - 1 ? b[i] - w / 2 : b[i];
    add(glz, boxMM(x - w / 2, 0, gz - fd / 2, x + w / 2, H, gz + fd / 2, mat.steelFrame));
  }
  for (let i = 0; i < b.length - 1; i++) {
    const a = b[i] + (i === 0 ? fw : 0.0225), c = b[i + 1] - (i === b.length - 2 ? fw : 0.0225);
    const pane = add(glz, boxMM(a, 0.03, gz - 0.006, c, H - fw, gz + 0.006, mat.glass, { cast: false, receive: false, name: 'glass' }));
    pane.userData.glass = true;
    // sky light through this bay (real time: soft fill; photo mode: the sky "portal")
    const l = new THREE.RectAreaLight(0xdfe9ff, 1, c - a, H - 0.1);
    l.position.set((a + c) / 2, H / 2, minZ - 0.01);
    l.lookAt(l.position.x, H / 2, 2);
    lights.windows.push(l); root.add(l);
  }
  // linen curtains gathered at both ends of the glazing
  for (const [x, w] of [[GLAZING.minX + 0.2, 0.7], [GLAZING.maxX - 0.25, 0.7]]) {
    add(shell, mesh(curtain(w, H - 0.02), mat.curtainLinen, { x, y: H - 0.01, z: minZ + 0.17, name: 'curtain' }));
  }

  /* ---------------------------------------------------------------- living */
  const living = new THREE.Group(); living.name = 'living'; root.add(living);
  const sofa = buildSofa(mat, mesh, slots);
  sofa.rotation.y = Math.PI / 2; sofa.position.set(minX + 0.55, 0, -0.75);
  living.add(sofa);
  obstacles.push([minX, -0.75 - 1.25, minX + 1.08, -0.75 + 1.25]);
  const table = coffeeTable(mat, mesh);
  table.rotation.y = Math.PI / 2; table.position.set(-2.85, 0, -0.75);
  living.add(table);
  obstacles.push([-2.85 - 0.33, -0.75 - 0.58, -2.85 + 0.33, -0.75 + 0.58]);
  const rugGeo = new RoundedBoxGeometry(2.7, 0.014, 2.0, 2, 0.006); boxUV(rugGeo);
  add(living, mesh(rugGeo, mat.rugWool, { x: -3.15, y: 0.007, z: -0.75, ry: Math.PI / 2, cast: false }));

  // walnut sideboard on the front wall, with books, ceramics and a framed photograph
  const sb = { x0: -3.9, x1: -1.7, z0: maxZ - 0.43, z1: maxZ - 0.01, h: 0.56 };
  add(living, boxMM(sb.x0 + 0.04, 0, sb.z0 + 0.06, sb.x1 - 0.04, 0.08, sb.z1, mat.plinth, { cast: false }));
  add(living, boxMM(sb.x0, 0.08, sb.z0 + 0.012, sb.x1, sb.h - 0.03, sb.z1, mat.walnut, { slot: 'cabinetry', rounded: 0.002 }));
  add(living, boxMM(sb.x0, sb.h - 0.03, sb.z0, sb.x1, sb.h, sb.z1, mat.walnut, { slot: 'cabinetry', rounded: 0.003 }));
  const drawers = 4, dw = (sb.x1 - sb.x0) / drawers;
  for (let i = 0; i < drawers; i++) {
    add(living, boxMM(sb.x0 + i * dw + 0.0015, 0.085, sb.z0, sb.x0 + (i + 1) * dw - 0.0015, sb.h - 0.035, sb.z0 + 0.019, mat.walnut, { slot: 'cabinetry', rounded: 0.0015, rotateUV: true }));
  }
  addBooks(living, mat, -3.65, sb.h, sb.z0 + 0.22, 9, 3, true);
  obstacles.push([sb.x0, sb.z0, sb.x1, maxZ]);

  /* ---------------------------------------------------------------- dining */
  const dining = new THREE.Group(); dining.name = 'dining'; root.add(dining);
  const dt = { x: 0.2, z: -1.55, L: 2.2, D: 0.95, H: 0.75 };
  add(dining, mesh(block(dt.L, 0.04, dt.D, { radius: 0.004 }), mat.oakBlock, { x: dt.x, y: dt.H - 0.02, z: dt.z }));
  for (const s of [-1, 1]) add(dining, mesh(block(0.06, dt.H - 0.04, dt.D - 0.2), mat.oakBlock, { x: dt.x + s * (dt.L / 2 - 0.28), y: (dt.H - 0.04) / 2, z: dt.z }));
  add(dining, mesh(block(dt.L - 0.62, 0.05, 0.06), mat.oakBlock, { x: dt.x, y: 0.2, z: dt.z }));
  obstacles.push([dt.x - dt.L / 2 - 0.15, dt.z - dt.D / 2 - 0.55, dt.x + dt.L / 2 + 0.15, dt.z + dt.D / 2 + 0.55]);

  /* ---------------------------------------------------------------- kitchen */
  const kitchen = new THREE.Group(); kitchen.name = 'kitchen'; root.add(kitchen);
  const run = { x0: 1.95, x1: 3.88, z0: minZ, z1: minZ + 0.62, top: 0.9 };
  // base run: recessed plinth, carcass, handleless fronts with 3 mm gaps and a top grip channel
  add(kitchen, boxMM(run.x0, 0, run.z0, run.x1, 0.1, run.z1 - 0.06, mat.plinth, { cast: false }));
  add(kitchen, boxMM(run.x0, 0.1, run.z0, run.x1, run.top - 0.03, run.z1 - 0.02, mat.plinth));
  const doors = 3, ddw = (run.x1 - run.x0) / doors;
  for (let i = 0; i < doors; i++) {
    add(kitchen, boxMM(run.x0 + i * ddw + 0.0015, 0.1, run.z1 - 0.02, run.x0 + (i + 1) * ddw - 0.0015, run.top - 0.065, run.z1, mat.walnut, { slot: 'cabinetry', rounded: 0.0015, rotateUV: true }));
  }
  // worktop with an undermount sink: four pieces around the cut-out + a steel basin below
  const sink = { x0: 2.25, x1: 2.85, z0: run.z0 + 0.12, z1: run.z0 + 0.52 };
  const wt = (x0, z0, x1, z1) => add(kitchen, boxMM(x0, run.top - 0.03, z0, x1, run.top, z1, mat.marble, { slot: 'worktop', rounded: 0.002 }));
  wt(run.x0, run.z0, sink.x0, run.z1); wt(sink.x1, run.z0, run.x1, run.z1);
  wt(sink.x0, run.z0, sink.x1, sink.z0); wt(sink.x0, sink.z1, sink.x1, run.z1);
  const by = run.top - 0.03, bd = 0.2, bt = 0.006;
  add(kitchen, boxMM(sink.x0, by - bd, sink.z0, sink.x1, by - bd + bt, sink.z1, mat.steel));
  add(kitchen, boxMM(sink.x0, by - bd, sink.z0, sink.x0 + bt, by, sink.z1, mat.steel));
  add(kitchen, boxMM(sink.x1 - bt, by - bd, sink.z0, sink.x1, by, sink.z1, mat.steel));
  add(kitchen, boxMM(sink.x0, by - bd, sink.z0, sink.x1, by, sink.z0 + bt, mat.steel));
  add(kitchen, boxMM(sink.x0, by - bd, sink.z1 - bt, sink.x1, by, sink.z1, mat.steel));
  const tap = new THREE.Group();
  for (const g of tapGeometry()) tap.add(mesh(g, mat.steel));
  tap.position.set((sink.x0 + sink.x1) / 2, run.top, run.z0 + 0.07);
  kitchen.add(tap);
  // induction hob, flush black glass
  add(kitchen, boxMM(3.05, run.top, run.z0 + 0.06, 3.65, run.top + 0.004, run.z0 + 0.56, mat.blackGlass, { cast: false }));
  // marble splashback and an open walnut shelf with an LED strip beneath
  add(kitchen, boxMM(run.x0, run.top, run.z0, run.x1, 1.5, run.z0 + 0.015, mat.marble, { slot: 'worktop' }));
  const shelf = { x0: 2.05, x1: 3.75, y: 1.64, z1: run.z0 + 0.27 };
  add(kitchen, boxMM(shelf.x0, shelf.y - 0.04, run.z0, shelf.x1, shelf.y, shelf.z1, mat.walnut, { slot: 'cabinetry', rounded: 0.002 }));
  const strip = new THREE.RectAreaLight(0xffd9a8, 0, shelf.x1 - shelf.x0 - 0.1, 0.02);
  strip.position.set((shelf.x0 + shelf.x1) / 2, shelf.y - 0.041, run.z0 + 0.2);
  strip.rotation.x = -Math.PI / 2;
  lights.strips.push(strip); root.add(strip);
  obstacles.push([run.x0, run.z0, maxX, run.z1]);

  // tall units on the right wall: four doors to 2.4 m, an oven, steel bar handles, filler to the ceiling
  const tall = { x0: maxX - 0.62, x1: maxX, z0: minZ, z1: minZ + 2.4, h: 2.4 };
  add(kitchen, boxMM(tall.x0 + 0.06, 0, tall.z0, tall.x1, 0.1, tall.z1, mat.plinth, { cast: false }));
  add(kitchen, boxMM(tall.x0 + 0.02, 0.1, tall.z0, tall.x1, tall.h, tall.z1, mat.plinth));
  const tw = (tall.z1 - tall.z0) / 4;
  for (let i = 0; i < 4; i++) {
    const z0 = tall.z0 + i * tw + 0.0015, z1 = tall.z0 + (i + 1) * tw - 0.0015;
    if (i === 1) { // oven column: door below, oven, door above
      add(kitchen, boxMM(tall.x0, 0.1, z0, tall.x0 + 0.02, 0.85, z1, mat.walnut, { slot: 'cabinetry', rounded: 0.0015 }));
      add(kitchen, boxMM(tall.x0, 0.855, z0, tall.x0 + 0.02, 1.45, z1, mat.blackGlass));
      add(kitchen, mesh(new THREE.CylinderGeometry(0.008, 0.008, tw - 0.12, 16), mat.steel, { x: tall.x0 - 0.025, y: 1.4, z: (z0 + z1) / 2, rx: Math.PI / 2 }));
      add(kitchen, boxMM(tall.x0, 1.455, z0, tall.x0 + 0.02, tall.h, z1, mat.walnut, { slot: 'cabinetry', rounded: 0.0015 }));
    } else {
      add(kitchen, boxMM(tall.x0, 0.1, z0, tall.x0 + 0.02, tall.h, z1, mat.walnut, { slot: 'cabinetry', rounded: 0.0015 }));
      const hz = i % 2 === 0 ? z1 - 0.05 : z0 + 0.05;
      add(kitchen, mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.42, 16), mat.steel, { x: tall.x0 - 0.022, y: 1.05, z: hz }));
    }
  }
  add(kitchen, boxMM(tall.x0 + 0.02, tall.h, tall.z0, tall.x1, H, tall.z1, mat.plaster, { slot: 'walls' }));
  obstacles.push([tall.x0, tall.z0, maxX, tall.z1]);

  // island: walnut base, marble top with waterfall ends, seating overhang to the south
  const isl = { x0: 1.95, x1: 3.55, z0: -1.25, z1: -0.35, h: 0.92, t: 0.04 };
  add(kitchen, boxMM(isl.x0 + 0.06, 0, isl.z0 + 0.06, isl.x1 - 0.06, 0.1, isl.z1 - 0.3, mat.plinth, { cast: false }));
  add(kitchen, boxMM(isl.x0 + isl.t, 0.1, isl.z0 + 0.02, isl.x1 - isl.t, isl.h - isl.t, isl.z1 - 0.25, mat.plinth));
  const idw = (isl.x1 - isl.x0 - 2 * isl.t) / 3;
  for (let i = 0; i < 3; i++) {
    add(kitchen, boxMM(isl.x0 + isl.t + i * idw + 0.0015, 0.1, isl.z0, isl.x0 + isl.t + (i + 1) * idw - 0.0015, isl.h - isl.t - 0.035, isl.z0 + 0.02, mat.walnut, { slot: 'cabinetry', rounded: 0.0015, rotateUV: true }));
  }
  add(kitchen, boxMM(isl.x0, isl.h - isl.t, isl.z0, isl.x1, isl.h, isl.z1, mat.marble, { slot: 'worktop', rounded: 0.003 }));
  for (const x of [isl.x0, isl.x1 - isl.t]) add(kitchen, boxMM(x, 0, isl.z0, x + isl.t, isl.h - isl.t, isl.z1, mat.marble, { slot: 'worktop', rounded: 0.003 }));
  // bar stools along the overhang
  const { seat, frame } = stoolParts(0.66);
  for (const x of [2.3, 2.75, 3.2]) {
    const st = new THREE.Group();
    st.add(mesh(seat, mat.oakBlock));
    for (const f of frame) st.add(mesh(f, mat.steelFrame));
    st.position.set(x, 0, -0.08); st.rotation.y = (x - 2.75) * 0.3;
    kitchen.add(st);
  }
  obstacles.push([isl.x0 - 0.05, isl.z0 - 0.05, isl.x1 + 0.05, 0.16]);

  // recessed downlights over the kitchen
  for (const [x, z] of [[2.45, -2.55], [3.35, -2.55], [2.35, -0.8], [3.15, -0.8]]) {
    add(root, mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 32), mat.downlightTrim, { x, y: H - 0.004, z, cast: false }));
    const lens = add(root, mesh(new THREE.CircleGeometry(0.03, 32).rotateX(Math.PI / 2), mat.downlightLens, { x, y: H - 0.0095, z, cast: false }));
    lens.userData.lens = true;
    const s = new THREE.SpotLight(0xffd2a0, 0, 0, 0.62, 0.7, 2);
    s.position.set(x, H - 0.02, z); s.target.position.set(x, 0, z);
    lights.downlights.push(s); root.add(s, s.target);
  }

  /* ---------------------------------------------------------------- lamps */
  // LED wall-washer in the ceiling recess along the sofa wall
  const washer = new THREE.RectAreaLight(0xffd9a8, 0, 0.03, maxZ - minZ - 0.6);
  washer.position.set(minX + 0.06, H - 0.01, 0); washer.rotation.x = -Math.PI / 2;
  lights.strips.push(washer); root.add(washer);

  return { root, slots, obstacles, cutaway, lights, placements: PLACEMENTS };
}

/** Where the scanned CC0 models go: [id, x, y, z, rotationY, options]. */
const PLACEMENTS = [
  ['mid_century_lounge_chair', -1.95, 0, -2.05, Math.atan2(-2.85 - -1.95, -0.75 - -2.05), { obstacle: 0.45 }],
  ['potted_plant_02', -4.0, 0, -2.5, 0.6, { height: 1.3, obstacle: 0.35 }],
  ['potted_plant_04', 2.12, 0.9, -2.72, 0.4, { height: 0.42 }],
  ['modern_ceiling_lamp_01', -2.85, 'ceiling', -0.75, 0, { drop: 1.05, light: 'pendant' }],
  ['modern_ceiling_lamp_01', -0.35, 'ceiling', -1.55, 0, { drop: 1.15, light: 'pendant' }],
  ['modern_ceiling_lamp_01', 0.75, 'ceiling', -1.55, 0, { drop: 1.15, light: 'pendant' }],
  ['ceramic_vase_01', -2.85, 0.36, -0.95, 0],
  ['wooden_bowl_01', 0.2, 0.75, -1.55, 0.3],
  ['ceramic_vase_02', -2.45, 0.56, 2.78, 0],
  ['ceramic_vase_04', -2.2, 0.56, 2.8, 0.5],
  ['standing_picture_frame_01', -3.05, 0.56, 2.86, 0.06, { lean: true }],
  ['ceramic_vase_01', 2.55, 1.64, -2.88, 0],
  ['ceramic_vase_04', 3.3, 1.64, -2.87, 0.2],
  // six dining chairs around the table
  ...[-0.55, 0.2, 0.95].flatMap((x, i) => [
    ['dining_chair_02', x, 0, -1.55 - 0.66, (i - 1) * 0.04, { }],
    ['dining_chair_02', x + 0.03, 0, -1.55 + 0.68, Math.PI + (i - 1) * 0.05, { }],
  ]),
];

/** Low modern sofa, 2.40 x 0.98 m, seat height 44 cm, built facing +z. */
function buildSofa(mat, mesh, slots) {
  const g = new THREE.Group(); g.name = 'sofa';
  const W = 2.4, D = 0.98, armW = 0.2, plinthH = 0.07, baseH = 0.22, seatTop = plinthH + baseH;
  const up = (geo, opts) => mesh(geo, mat.woolHerringbone, { ...opts, slot: 'sofa' });
  g.add(mesh(new THREE.BoxGeometry(W - 0.16, plinthH, D - 0.16), mat.plinth, { y: plinthH / 2 }));
  g.add(up(cushionBox(W, baseH, D, { radius: 0.035, puff: 0.004 }), { y: plinthH + baseH / 2 }));
  for (const s of [-1, 1]) g.add(up(cushionBox(armW, 0.62 - plinthH, D, { radius: 0.055, puff: 0.007 }), { x: s * (W / 2 - armW / 2), y: plinthH + (0.62 - plinthH) / 2 }));
  const innerW = W - 2 * armW;
  g.add(up(cushionBox(innerW + 0.02, 0.4, 0.2, { radius: 0.05, puff: 0.006 }), { y: seatTop + 0.2, z: -D / 2 + 0.1 }));
  const cw = innerW / 2 - 0.006, seatD = D - 0.2;
  for (const s of [-1, 1]) {
    g.add(up(cushionBox(cw, 0.15, seatD, { radius: 0.05, puff: 0.018, sag: 0.008 }), { x: s * (cw / 2 + 0.003), y: seatTop + 0.075, z: -D / 2 + 0.2 + seatD / 2 }));
    g.add(up(cushionBox(cw, 0.46, 0.2, { radius: 0.075, puff: 0.03 }), { x: s * (cw / 2 + 0.003), y: seatTop + 0.37, z: -D / 2 + 0.3, rx: -0.17 }));
  }
  g.add(mesh(pillow(0.52, 0.52, 0.16), mat.linenTerracotta, { x: -W / 2 + armW + 0.3, y: seatTop + 0.4, z: -0.05, rx: -0.38, rz: 0.06, ry: 0.1 }));
  g.add(mesh(pillow(0.46, 0.46, 0.15), mat.linenOat, { x: -W / 2 + armW + 0.62, y: seatTop + 0.38, z: -0.02, rx: -0.33, rz: -0.05 }));
  g.add(mesh(pillow(0.5, 0.5, 0.16), mat.linenSage, { x: W / 2 - armW - 0.32, y: seatTop + 0.39, z: -0.04, rx: -0.36, rz: -0.07, ry: -0.12 }));
  return g;
}

/** Solid oak coffee table, 1.10 x 0.60 x 0.36 m, slab ends. Built along x. */
function coffeeTable(mat, mesh) {
  const g = new THREE.Group(); g.name = 'coffee-table';
  const L = 1.1, D = 0.6, H = 0.36, t = 0.045;
  g.add(mesh(block(L, t, D, { radius: 0.006 }), mat.oakBlock, { y: H - t / 2 }));
  for (const s of [-1, 1]) g.add(mesh(block(0.055, H - t, D - 0.06, { radius: 0.006 }), mat.oakBlock, { x: s * (L / 2 - 0.1), y: (H - t) / 2 }));
  return g;
}

/** A row of hardbacks standing on the sideboard, plus a small stack lying flat. */
function addBooks(parent, mat, x0, y, z, count, seed, withStack) {
  const { books } = bookRow(count, seed);
  for (const bk of books) {
    const cover = new THREE.Mesh(block(bk.t, bk.h, bk.d, { radius: 0.0015 }), mat.bookCover(bk.color));
    const pages = new THREE.Mesh(new THREE.BoxGeometry(bk.t - 0.004, bk.h - 0.006, bk.d - 0.003), mat.bookPages);
    pages.position.z = 0.002;
    const g = new THREE.Group(); g.add(cover, pages);
    g.position.set(x0 + bk.x, y + bk.h / 2, z - bk.d / 2 + 0.04);
    g.rotation.z = -bk.lean;
    if (bk.lean) g.position.x += bk.h * Math.sin(bk.lean) / 2;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    parent.add(g);
  }
  if (withStack) {
    let sy = y;
    [[0.26, 0.035, 0.2, 0xd9d2c4], [0.24, 0.03, 0.18, 0x2f3a35], [0.22, 0.028, 0.16, 0xb88a5a]].forEach(([w, h, d, c], i) => {
      const m = new THREE.Mesh(block(w, h, d, { radius: 0.0015 }), mat.bookCover(c));
      m.position.set(-2.7, sy + h / 2, z - 0.02 + i * 0.005); m.rotation.y = 0.12 - i * 0.08;
      m.castShadow = m.receiveShadow = true;
      parent.add(m); sy += h;
    });
  }
}

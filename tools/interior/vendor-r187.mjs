// Copies the parts of three@0.187.0, three-mesh-bvh@0.10.0 and three-gpu-pathtracer@0.0.28 that the
// Section 04 interior uses into <repo>/vendor/r187/, following relative imports (no CDN at runtime).
// Usage (re-run only when upgrading):
//   mkdir npm-dl && cd npm-dl && npm pack three@0.187.0 three-gpu-pathtracer@0.0.28 three-mesh-bvh@0.10.0
//   for each .tgz: mkdir <name-without-.tgz> && tar -xzf <file> -C <name-without-.tgz>
//   node tools/interior/vendor-r187.mjs <npm-dl dir> <repo dir>
import fs from 'node:fs';
import path from 'node:path';

const [, , npmDir, repo] = process.argv;
const out = path.join(repo, 'vendor', 'r187');
const copy = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

function copyWithDeps(srcRoot, dstRoot, entries, skip = () => false) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const rel = path.normalize(queue.shift());
    if (seen.has(rel) || skip(rel)) continue;
    seen.add(rel);
    const src = path.join(srcRoot, rel);
    if (!fs.existsSync(src)) { console.warn('  missing', rel); continue; }
    copy(src, path.join(dstRoot, rel));
    const code = fs.readFileSync(src, 'utf8');
    for (const m of code.matchAll(/(?:import|export)[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      queue.push(path.join(path.dirname(rel), m[1] || m[2]));
    }
  }
  return seen.size;
}

// three: core build + selected addons
const three = path.join(npmDir, 'three-0.187.0', 'package');
for (const f of ['build/three.core.js', 'build/three.module.js', 'LICENSE']) copy(path.join(three, f), path.join(out, 'three', f));
const addons = [
  'loaders/GLTFLoader.js', 'loaders/HDRLoader.js',
  'controls/OrbitControls.js',
  'geometries/RoundedBoxGeometry.js',
  'lights/RectAreaLightUniformsLib.js',
  'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/OutputPass.js',
  'postprocessing/GTAOPass.js', 'postprocessing/SMAAPass.js', 'postprocessing/UnrealBloomPass.js',
  'postprocessing/ShaderPass.js', 'postprocessing/Pass.js',
  'utils/BufferGeometryUtils.js',
  'loaders/KTX2Loader.js',
];
const n = copyWithDeps(path.join(three, 'examples', 'jsm'), path.join(out, 'three', 'examples', 'jsm'), addons);
console.log('three addons copied:', n);
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copy(path.join(three, 'examples/jsm/libs/basis', f), path.join(out, 'three/examples/jsm/libs/basis', f));

// three-mesh-bvh: single ES module build
const bvh = path.join(npmDir, 'three-mesh-bvh-0.10.0', 'package');
copy(path.join(bvh, 'build', 'index.module.js'), path.join(out, 'three-mesh-bvh', 'index.module.js'));
copy(path.join(bvh, 'LICENSE'), path.join(out, 'three-mesh-bvh', 'LICENSE'));

// three-gpu-pathtracer: WebGL source only (skip the WebGPU build and the xatlas UV unwrapper)
const pt = path.join(npmDir, 'three-gpu-pathtracer-0.0.28', 'package');
const m = copyWithDeps(path.join(pt, 'src'), path.join(out, 'three-gpu-pathtracer', 'src'), ['index.js'],
  (rel) => rel.startsWith('webgpu') || rel.includes('UVUnwrapper'));
copy(path.join(pt, 'LICENSE'), path.join(out, 'three-gpu-pathtracer', 'LICENSE'));
console.log('pathtracer modules copied:', m);

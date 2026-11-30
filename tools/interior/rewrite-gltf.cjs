/**
 * Rewrites a Poly Haven glTF so its images point at KTX2 files (KHR_texture_basisu).
 * Usage: node rewrite-gltf.cjs <in.gltf> <out.gltf> <roles.json>
 * Writes roles.json: { "<image uri>": "base" | "mr" | "nor" } so the caller can encode each image correctly,
 * then (second call with --apply) swaps the URIs to "textures/<name>.ktx2".
 */
const fs = require('fs');
const path = require('path');

const [, , inFile, outFile, rolesFile, flag] = process.argv;
const j = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const roleOfTexture = new Map();
for (const m of j.materials || []) {
  const pbr = m.pbrMetallicRoughness || {};
  if (pbr.baseColorTexture) roleOfTexture.set(pbr.baseColorTexture.index, 'base');
  if (pbr.metallicRoughnessTexture) roleOfTexture.set(pbr.metallicRoughnessTexture.index, 'mr');
  if (m.normalTexture) roleOfTexture.set(m.normalTexture.index, 'nor');
  if (m.occlusionTexture && !roleOfTexture.has(m.occlusionTexture.index)) roleOfTexture.set(m.occlusionTexture.index, 'mr');
  if (m.emissiveTexture) roleOfTexture.set(m.emissiveTexture.index, 'base');
}
const roles = {};
(j.textures || []).forEach((t, i) => { const img = j.images[t.source]; if (img && !roles[img.uri]) roles[img.uri] = roleOfTexture.get(i) || 'base'; });

if (flag !== '--apply') { fs.writeFileSync(rolesFile, JSON.stringify(roles, null, 1)); process.exit(0); }

for (const img of j.images) {
  img.uri = 'textures/' + path.basename(img.uri).replace(/_(\d+)k\.(jpg|png)$/i, '').replace(/\.(jpg|png)$/i, '') + '.ktx2';
  img.mimeType = 'image/ktx2';
}
for (const t of j.textures || []) {
  t.extensions = { ...(t.extensions || {}), KHR_texture_basisu: { source: t.source } };
  delete t.source;
}
j.extensionsUsed = [...new Set([...(j.extensionsUsed || []), 'KHR_texture_basisu'])];
j.extensionsRequired = [...new Set([...(j.extensionsRequired || []), 'KHR_texture_basisu'])];
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(j));

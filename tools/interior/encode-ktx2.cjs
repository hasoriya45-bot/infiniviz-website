/**
 * Encodes JPG/PNG textures to KTX2 (Basis Universal) for the Section 04 interior.
 * Uses the official Basis Universal WebAssembly encoder (BinomialLLC), run in Node —
 * nothing to install. Formats are the ones every three.js KTX2Loader can transcode:
 *   uastc : UASTC LDR 4x4 + RDO + Zstandard  (colour and normal maps, highest quality)
 *   etc1s : ETC1S                              (AO/roughness/metal maps, smallest)
 *
 * Usage:
 *   node tools/interior/encode-ktx2.cjs <encoderDir> <jobs.json>
 * jobs.json: [{ "src": "in.jpg", "out": "out.ktx2", "mode": "uastc"|"etc1s", "srgb": true, "normal": false }]
 */
const fs = require('fs');
const path = require('path');

const [, , encoderDir, jobsFile] = process.argv;

/** Pixel size from a JPEG (SOF marker) or PNG (IHDR) header. */
function imageSize(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + len;
  }
  throw new Error('unknown image size');
}
/**
 * Prefer the official 64-bit build (basis_encoder_threads_wasm64): the 32-bit build refuses
 * images above 12.58 Mpx, so it cannot encode 4096 x 4096. The 64-bit build is compiled for
 * browser threads; in Node we answer its worker start-up handshake with stand-in workers and
 * switch threading off per encoder, so it runs single-threaded and needs no installation.
 */
function loadEncoder() {
  const w64 = path.resolve(encoderDir, 'basis_encoder_threads_wasm64.js');
  if (fs.existsSync(w64)) {
    globalThis.Worker = class {
      constructor() { this.onmessage = null; }
      postMessage(m) { if (m && m.cmd === 1) setTimeout(() => this.onmessage && this.onmessage({ data: { cmd: 3 } }), 0); } // load -> loaded
      terminate() {} addEventListener() {} removeEventListener() {} unref() {} ref() {}
    };
    const bytes = fs.readFileSync(path.resolve(encoderDir, 'basis_encoder_threads_wasm64.wasm'));
    return { wasm64: true, ready: require(w64)({ instantiateWasm(info, receive) { WebAssembly.instantiate(bytes, info).then((r) => receive(r.instance, r.module)); return {}; } }) };
  }
  return { wasm64: false, ready: require(path.resolve(encoderDir, 'basis_encoder.js'))({ locateFile: (f) => path.resolve(encoderDir, f) }) };
}
const encoder = loadEncoder();

encoder.ready.then((Module) => {
  Module.initializeBasis();
  const jobs = [].concat(JSON.parse(fs.readFileSync(jobsFile, 'utf8').replace(/^﻿/, ''))); // Windows PowerShell writes a BOM
  // embind enums must be passed to these setters as plain numbers
  const num = (e) => (e && typeof e === 'object' ? e.value : e);
  const T = Module.basis_tex_format, I = Module.ldr_image_type;
  const uastcFormat = num(T.cUASTC_LDR_4x4 ?? T.cUASTC4x4), etc1sFormat = num(T.cETC1S);
  for (const job of jobs) {
    if (fs.existsSync(job.out) && fs.statSync(job.out).mtimeMs > fs.statSync(job.src).mtimeMs) { console.log('  skip', path.basename(job.out)); continue; }
    const buf = fs.readFileSync(job.src);
    const bytes = new Uint8Array(buf);
    const [w, h] = imageSize(buf);
    const type = num(/\.png$/i.test(job.src) ? I.cPNGImage : I.cJPGImage);
    const enc = new Module.BasisEncoder();
    if (encoder.wasm64 && enc.controlThreading) enc.controlThreading(false, 0);
    enc.setCreateKTX2File(true);
    if (!enc.setSliceSourceImage(0, bytes, w, h, type)) { console.error('  could not read', job.src); process.exitCode = 1; enc.delete(); continue; }
    enc.setPerceptual(!!job.srgb);
    enc.setKTX2AndBasisSRGBTransferFunc(!!job.srgb);
    enc.setMipSRGB(!!job.srgb);
    enc.setMipGen(true);
    enc.setMipRenormalize(!!job.normal);
    enc.setMipWrapping(true);
    if (job.mode === 'uastc') {
      enc.setFormatMode(uastcFormat);
      enc.setKTX2UASTCSupercompression(true);
      enc.setRDOUASTC(true);
      enc.setRDOUASTCQualityScalar(job.normal ? 0.5 : 1.0);
      enc.setPackUASTCFlags(2); // higher quality pack level
    } else {
      enc.setFormatMode(etc1sFormat);
      enc.setQualityLevel(job.quality ?? 200);
      enc.setETC1SCompressionLevel(2);
    }
    const out = new Uint8Array(64 * 1024 * 1024);
    const t0 = Date.now();
    const n = enc.encode(out);
    enc.delete();
    if (!n) { console.error('  FAILED', job.src); process.exitCode = 1; continue; }
    fs.mkdirSync(path.dirname(job.out), { recursive: true });
    fs.writeFileSync(job.out, out.subarray(0, n));
    console.log(`  ${path.basename(job.out)}  ${(n / 1048576).toFixed(2)} MB  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  process.exit(process.exitCode || 0); // the 64-bit build's thread pool would keep Node alive
});

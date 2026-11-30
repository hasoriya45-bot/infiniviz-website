/**
 * Photographic finishing, shared by real-time and path-traced modes:
 * ambient occlusion (real-time only) -> highlight bloom -> AgX tone mapping + sRGB
 * -> gentle grade (soft contrast, vignette, fine grain) -> SMAA anti-aliasing.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Firefly removal: a pixel far brighter than all eight neighbours is a stray light path
 * (e.g. a caustic through glass) and is replaced by their average. Reads the path
 * tracer's HDR buffer and writes a cleaned copy into the chain.
 */
class FireflyPass extends Pass {
  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: { tSource: { value: null }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tSource; uniform vec2 uTexel; varying vec2 vUv;
        float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        void main() {
          vec3 c = texture2D(tSource, vUv).rgb;
          vec3 sum = vec3(0.0); float mx = 0.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            if (x == 0 && y == 0) continue;
            vec3 s = texture2D(tSource, vUv + vec2(float(x), float(y)) * uTexel).rgb;
            sum += s; mx = max(mx, lum(s));
          }
          if (lum(c) > 1.8 * mx + 0.04) c = sum / 8.0;
          if (any(isnan(c))) c = vec3(0.0);
          gl_FragColor = vec4(min(c, vec3(12.0)), 1.0);
        }`,
      toneMapped: false, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }
  setSource(texture) {
    this.material.uniforms.tSource.value = texture;
    const img = texture.image;
    if (img?.width) this.material.uniforms.uTexel.value.set(1 / img.width, 1 / img.height);
  }
  render(renderer, writeBuffer) {
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

/**
 * Guided denoiser for the path-traced image (edge-avoiding à-trous wavelet filter, as in SVGF).
 * Guides are rendered from the same camera with the rasteriser: surface albedo (with the full 4K
 * textures) and depth. The path-traced colour is divided by albedo, so only the lighting is filtered,
 * then multiplied back, so wood grain, fabric and stone stay sharp. Depth gives the surface plane, so
 * the filter never crosses a geometric edge; a luminance term (looser at low sample counts) keeps
 * shadow edges. Three passes with 1, 2 and 4 px steps. Glass and the view outside are left untouched.
 */
const AtrousShader = {
  uniforms: {
    tColor: { value: null }, tOrig: { value: null }, tAlbedo: { value: null }, tDepth: { value: null },
    uTexel: { value: new THREE.Vector2() }, uStep: { value: 1 }, uPhase: { value: 0 },
    uSigmaL: { value: 0.3 }, uStrength: { value: 1 }, uProjInv: { value: new THREE.Matrix4() },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tColor, tOrig, tAlbedo, tDepth;
    uniform vec2 uTexel; uniform float uStep, uSigmaL, uStrength; uniform int uPhase; uniform mat4 uProjInv;
    varying vec2 vUv;
    vec3 viewPos(vec2 uv) {
      vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    float perc(vec3 c) { return log(1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
    vec3 fetch(vec2 uv, vec4 a) {
      vec3 c = texture2D(tColor, uv).rgb;
      return (uPhase == 0 && a.a > 0.5) ? c / max(a.rgb, vec3(0.04)) : c;   // demodulate albedo
    }
    // Glass: the view outside is sharp but each sample either passes through or reflects the room,
    // leaving dark specks. A 3x3 median (by luminance) removes them without blurring the garden.
    vec3 glassMedian(vec3 c0) {
      vec3 c[9]; float l[9]; int n = 0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * uTexel;
        if (texture2D(tAlbedo, uv).a > 0.5) continue;
        c[n] = texture2D(tColor, uv).rgb; l[n] = dot(c[n], vec3(0.2126, 0.7152, 0.0722)); n++;
      }
      if (n < 5) return c0;
      int best = 0; int bestDist = 99;
      for (int i = 0; i < 9; i++) {
        if (i >= n) break;
        int below = 0;
        for (int j = 0; j < 9; j++) { if (j >= n) break; if (l[j] < l[i] || (l[j] == l[i] && j < i)) below++; }
        int dist = abs(below - n / 2);
        if (dist < bestDist) { bestDist = dist; best = i; }
      }
      return c[best];
    }
    void main() {
      vec4 a0 = texture2D(tAlbedo, vUv);
      vec3 c0 = fetch(vUv, a0);
      if (a0.a < 0.5) {
        vec3 g = uPhase == 0 ? glassMedian(c0) : c0;
        gl_FragColor = vec4(uPhase == 2 ? mix(texture2D(tOrig, vUv).rgb, g, uStrength) : g, 1.0);
        return;
      }
      vec3 P0 = viewPos(vUv);
      vec3 dx1 = viewPos(vUv + vec2(uTexel.x, 0.0)) - P0, dx2 = P0 - viewPos(vUv - vec2(uTexel.x, 0.0));
      vec3 dy1 = viewPos(vUv + vec2(0.0, uTexel.y)) - P0, dy2 = P0 - viewPos(vUv - vec2(0.0, uTexel.y));
      vec3 N0 = normalize(cross(abs(dx1.z) < abs(dx2.z) ? dx1 : dx2, abs(dy1.z) < abs(dy2.z) ? dy1 : dy2));
      float tol = 0.004 + 0.012 * -P0.z * uStep;            // plane tolerance grows with distance and step
      // reference brightness: mean of the on-plane 3x3 neighbourhood, so a lone bright or dark sample
      // is pulled to its surroundings instead of only accepting neighbours that match it
      float lsum = 0.0, lw = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * uTexel;
        vec4 a = texture2D(tAlbedo, uv);
        if (a.a < 0.5) continue;
        float d = dot(N0, viewPos(uv) - P0) / (0.004 + 0.012 * -P0.z);
        float w = exp(-d * d);
        lsum += perc(fetch(uv, a)) * w; lw += w;
      }
      float l0 = lw > 0.0 ? lsum / lw : perc(c0);
      float k[3]; k[0] = 0.375; k[1] = 0.25; k[2] = 0.0625;  // B3 spline
      vec3 sum = vec3(0.0); float wsum = 0.0;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * uStep * uTexel;
        vec4 a = texture2D(tAlbedo, uv);
        if (a.a < 0.5) continue;
        vec3 c = fetch(uv, a);
        float d = dot(N0, viewPos(uv) - P0) / tol;
        float w = k[x < 0 ? -x : x] * k[y < 0 ? -y : y] * exp(-d * d) * exp(-abs(perc(c) - l0) / uSigmaL);
        sum += c * w; wsum += w;
      }
      vec3 r = wsum > 1e-6 ? sum / wsum : c0;
      if (uPhase == 2) r = mix(texture2D(tOrig, vUv).rgb, r * a0.rgb, uStrength);   // remodulate
      gl_FragColor = vec4(r, 1.0);
    }`,
  toneMapped: false, depthTest: false, depthWrite: false,
};

class GuidedDenoisePass extends Pass {
  constructor(scene, camera, w, h, maxSamples) {
    super();
    this.scene = scene; this.camera = camera; this.maxSamples = maxSamples;
    this.material = new THREE.ShaderMaterial(AtrousShader);
    this.material.uniforms = THREE.UniformsUtils.clone(AtrousShader.uniforms);
    this.quad = new FullScreenQuad(this.material);
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.ping = new THREE.WebGLRenderTarget(w, h, opts);
    this.pong = new THREE.WebGLRenderTarget(w, h, opts);
    this.guide = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h) });
    this.guideMats = new WeakMap();
    this.guideKey = '';
    this.samples = 1;
    this.material.uniforms.uTexel.value.set(1 / w, 1 / h);
  }
  setSize(w, h) {
    for (const t of [this.ping, this.pong, this.guide]) t.setSize(w, h);
    this.material.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.guideKey = '';
  }
  invalidate() { this.guideKey = ''; }
  guideMaterial(m) {
    let g = this.guideMats.get(m);
    if (!g) {
      const skip = m.transmission > 0.5 || (m.transparent && m.opacity < 0.6);   // glass: leave as traced
      g = skip
        ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.NoBlending, side: m.side })
        : new THREE.MeshBasicMaterial({ color: m.color || 0xffffff, map: m.map || null, vertexColors: m.vertexColors,
            alphaTest: m.alphaTest || (m.map && m.transparent ? 0.5 : 0), side: m.side, toneMapped: false });
      this.guideMats.set(m, g);
    }
    if (g.opacity > 0 && g.map !== (m.map || null)) { g.map = m.map || null; g.needsUpdate = true; } // 2K -> 4K upgrade
    return g;
  }
  renderGuides(renderer) {
    const { scene, camera } = this;
    const key = camera.matrixWorld.elements.join() + camera.projectionMatrix.elements.join();
    if (key === this.guideKey) return;
    this.guideKey = key;
    const swapped = [];
    scene.traverse((o) => {
      if (o.isMesh && o.material && !Array.isArray(o.material)) { swapped.push([o, o.material]); o.material = this.guideMaterial(o.material); }
    });
    const bg = scene.background, auto = renderer.shadowMap.autoUpdate, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    scene.background = null; renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.guide); renderer.clear(); renderer.render(scene, camera);
    renderer.setClearColor(cc, ca); renderer.shadowMap.autoUpdate = auto; scene.background = bg;
    for (const [o, m] of swapped) o.material = m;
    this.material.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.renderGuides(renderer);
    const u = this.material.uniforms, s = Math.max(1, this.samples);
    u.tAlbedo.value = this.guide.texture; u.tDepth.value = this.guide.depthTexture; u.tOrig.value = readBuffer.texture;
    u.uSigmaL.value = 1.2 / Math.sqrt(s);                                      // noise falls as 1/√samples
    u.uStrength.value = 1 - 0.75 * THREE.MathUtils.smoothstep(s, 64, this.maxSamples); // light touch when converged
    const steps = [[readBuffer, this.ping, 1, 0], [this.ping, this.pong, 2, 1], [this.pong, writeBuffer, 4, 2]];
    for (const [src, dst, step, phase] of steps) {
      u.tColor.value = src.texture; u.uStep.value = step; u.uPhase.value = phase;
      renderer.setRenderTarget(phase === 2 && this.renderToScreen ? null : dst);
      this.quad.render(renderer);
    }
  }
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uSeed: { value: 0 },
    uVignette: { value: 0.22 },
    uGrain: { value: 0.018 },
    uContrast: { value: 0.1 },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uSeed, uVignette, uGrain, uContrast;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = clamp(c.rgb, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);         // soft S-curve
      vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      col *= mix(1.0 - uVignette, 1.0, smoothstep(1.05, 0.3, length(d))); // lens falloff
      float g = (hash(vUv * uRes) + hash(vUv * uRes + 17.0) - 1.0) * uGrain;
      col += g * (1.0 - col);                                            // grain, stronger in shadows
      gl_FragColor = vec4(col, c.a);
    }`,
};

function finishing(composer, w, h, { bloom = true } = {}) {
  const passes = {};
  if (bloom) { passes.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.08, 0.4, 1.4); composer.addPass(passes.bloom); }
  composer.addPass(new OutputPass());
  passes.grade = new ShaderPass(GradeShader); composer.addPass(passes.grade);
  passes.smaa = new SMAAPass(); composer.addPass(passes.smaa);
  return passes;
}

export function createPost(renderer, scene, camera, { quality = 'high', maxSamples = 1024 } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  // 4x MSAA on the real-time render keeps hairline joints and edges clean
  const rt = (samples = 0) => new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples });

  // Real-time chain
  const live = new EffectComposer(renderer, rt(quality === 'high' ? 4 : 2));
  live.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, size.x, size.y);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 1;
  gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: quality === 'high' ? 16 : 8, distanceFallOff: 1, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  live.addPass(gtao);
  const livePasses = finishing(live, size.x, size.y, { bloom: true });

  // Path-traced chain: HDR accumulation buffer in, same finishing out
  const photo = new EffectComposer(renderer, rt());
  const firefly = new FireflyPass();
  photo.addPass(firefly);
  const denoise = new GuidedDenoisePass(scene, camera, size.x, size.y, maxSamples);
  photo.addPass(denoise);
  const photoPasses = finishing(photo, size.x, size.y, { bloom: true });

  const grades = [livePasses.grade, photoPasses.grade];
  return {
    gtao,
    render(mode, ptTexture, samples = 1000) {
      for (const g of grades) { g.uniforms.uSeed.value = (g.uniforms.uSeed.value + 0.618) % 10; }
      if (mode === 'photo' && ptTexture) { firefly.setSource(ptTexture); denoise.samples = samples; photo.render(); }
      else live.render();
    },
    /** call after materials change so the denoiser's albedo guide is re-rendered */
    invalidateGuides() { denoise.invalidate(); },
    setSize(w, h, dpr) {
      for (const c of [live, photo]) { c.setPixelRatio(dpr); c.setSize(w, h); }
      gtao.setSize(w * dpr, h * dpr);
      denoise.setSize(Math.round(w * dpr), Math.round(h * dpr));
      for (const g of grades) g.uniforms.uRes.value.set(w * dpr, h * dpr);
    },
    setBloom(v) { livePasses.bloom.strength = v; photoPasses.bloom.strength = v; },
  };
}

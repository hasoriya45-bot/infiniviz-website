# INFINIVIZ: tools

Run these from the repository folder in PowerShell. This PC blocks `.ps1` scripts by default, so use the
`.cmd` launchers: they run the matching `.ps1` with a one-off `-ExecutionPolicy Bypass` and change no system setting.

```powershell
.\tools\test-site.cmd                                   # every check, then headless browser tests
.\tools\publish.cmd                                     # tests + dry run (shows what would be published)
.\tools\publish.cmd -Publish -Message "Describe the change"   # commit, push, wait for Pages, check the live files
```

| Script | What it does | Stops if… |
|---|---|---|
| `test-site.ps1` | Checks every local link and asset (including every KTX2 texture, glTF model and backplate the Section 04 interior uses), then loads the site in headless Microsoft Edge at desktop and phone size with the built-in self-test: no JS errors, all sections, 12 projects, no sideways scrolling, the 3D interior starts, every viewpoint renders, every mode works, and the walkthrough never enters walls or furniture. The self-test runs in real time through Edge's DevTools protocol (up to `-LimitSec 480` per size; about 1–2 minutes with software rendering). Screenshots, including the rendered interior at both sizes, go to `..\infiniviz-test-results\`. | Any check fails |
| `publish.ps1` | Runs `test-site.ps1`. Without `-Publish` it only shows what would change. With `-Publish`: commit → push → wait for GitHub Pages → check the live files. | Any test fails (nothing is committed) |
| `diagnose-viewer.ps1` | Reproduces Section 04 start-up problems in headless Edge (normal, CDN blocked, no WebGL, WebGL1 only). | — |
| `vendor-sync.ps1` | Re-copies GSAP and Lenis into `vendor/` (only when upgrading). | — |
| `stamp-version.ps1` | Writes a new cache-busting version (`?v=…`) into every page: the stylesheet, `js/main.js`, and an import-map entry for every module in `js/`. GitHub Pages lets browsers reuse files for 10 minutes; without this, a returning visitor could get new HTML with old CSS/JS right after a deploy. `publish.ps1 -Publish` runs it for you; run `.\tools\stamp-version.cmd` yourself if you push another way. | — |

## Section 04: the InfiniViz Residence (built in code)
The interior is built entirely in code with Three.js r187 (`js/interior/`). No Blender, no pre-rendered images.

```
js/interior/scene.js       the apartment: room shell, glazing, kitchen, joinery, sofa, lights, viewpoints, model placements
js/interior/geometry.js    herringbone parquet, upholstery, cushions, curtains, books, stools, tap
js/interior/materials.js   PBR materials from CC0 scans, KTX2 by device (desktop 4K colour, phones 2K)
js/interior/post.js        GTAO, bloom, AgX, grade, SMAA; firefly filter + denoiser for Photo mode
js/interior/viewer.js      360°, walkthrough, free camera, Photo (path traced), materials and lighting panels, self-test API
interior.html              the same viewer full screen
assets/interior/           web assets: tex/<material>/*.ktx2, models/<id>/<id>.gltf (KTX2 textures), sky/garden_{8k,4k}.jpg
vendor/r187/               Three.js r187, three-mesh-bvh 0.10.0, three-gpu-pathtracer 0.0.28 (no CDN at runtime)
```

### Rebuilding the web assets
Source files live outside the website in `..\infiniviz-assets\` (CC0 downloads from Poly Haven and ambientCG,
and Binomial's Basis Universal encoder). To rebuild `assets\interior\` after changing a texture or model:

```powershell
.\tools\interior\build-assets.ps1     # resize, pack ARM maps, encode KTX2, rewrite glTFs, backplate; skips up-to-date files
```

* Room materials: colour 4K + 2K (ETC1S), normal 2K + 1K (UASTC + RDO + Zstandard), ARM 2K + 1K (ETC1S).
* Models: glTF with `KHR_texture_basisu` (colour 2K, normal and ARM 1K).
* `encode-ktx2.cjs` runs Binomial's official WebAssembly encoder in Node, nothing to install. The 64-bit build
  (`..\infiniviz-assets\tools\basis64`) is needed for 4096 × 4096; the 32-bit build stops at 12.6 Mpx.
* `vendor-r187.mjs` re-copies the Three.js r187 files into `vendor/r187/` (instructions in the file).

### Adding a scanned model
Download the CC0 glTF (4K) into `..\infiniviz-assets\polyhaven\models-4k\<id>\`, add `<id>` to the model list in
`build-assets.ps1`, run it, then add a line to `PLACEMENTS` in `js/interior/scene.js` (position, rotation, options).

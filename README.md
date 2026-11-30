# infiniviz-website
INFINIVIZ architectural visualisation portfolio and client website.

Static site with no build step. It runs on GitHub Pages as-is.

## Run locally (Windows, nothing to install)
Double-click `start.cmd`, or run:

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Open
```

Then open http://localhost:8080/infiniviz-website/

## Structure
| Path | What it is |
| --- | --- |
| `index.html` | Home: hero, prologue, work, 3D interior (Section 04), process, services, contact, location |
| `interior.html` | The Section 04 interior full screen |
| `project.html?p=<slug>` | Project detail page (rendered from `js/projects.js`) |
| `css/styles.css` | Design system and all styles |
| `js/config.js` | **Contact details, WhatsApp, socials, form endpoint** |
| `js/projects.js` | **Project list**: add or edit work here |
| `js/main.js` | Navigation, smooth scroll, animations, gallery, form |
| `js/interior/` | Section 04: the InfiniViz Residence, a photoreal interior built in code with Three.js r187 (see `tools/README.md`) |
| `assets/interior/` | Its KTX2 textures, glTF models and garden backplate |
| `js/point-field.js` | Gold point-field background (from the original site) |
| `assets/img/` | Optimised JPEGs (800 px and full size) used by the site |
| `assets/*.png` | Original renders and logos (kept unchanged) |

## Adding a project
1. Export `assets/img/<name>-800.jpg` (800 px wide) and `assets/img/<name>-1600.jpg` (up to 1600 px wide).
2. Add an entry to `PROJECTS` in `js/projects.js` (copy an existing one).
3. Add its URL to `sitemap.xml`.

## Libraries (all in `vendor/`, no CDN at runtime)
Three.js r187 · three-mesh-bvh 0.10.0 · three-gpu-pathtracer 0.0.28 · GSAP 3.12.5 + ScrollTrigger · Lenis 1.1.13 · Google Fonts (Cormorant Garamond, Manrope)

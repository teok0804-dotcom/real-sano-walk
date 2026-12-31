# Official Free Skills Report — Google & OpenAI

**Agent:** `h01-skills-google-oai` (Agent #01/36)  
**Target Directory:** `/home/antigravity/sano-walk/.agents/skills/`  
**Cost & License Policy:** 100% free / open-source skills only — **zero paid API keys, zero SaaS tokens, zero proprietary lock-in.**

---

## 1. Installed Skills Inventory (19 Skills, 67 Markdown Files)

All 19 skills passed strict automated checks:
- Valid YAML frontmatter (`name` and non-empty `description`) verified via `yaml.safe_load`: **19 / 19 PASS (0 errors)**
- Automated scan for required paid API key variables (`STITCH_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MAPBOX_ACCESS_TOKEN`, `GOOGLE_MAPS_API_KEY`, `PAID_PLAN`, `requires a paid`): **0 matches across all 67 markdown files**

### Google Official Repositories

| Skill Folder | YAML `name` | Source Repo | License | Bundled Refs | Notes |
| --- | --- | --- | --- | --- | --- |
| `three-live-authoring` | `three-live-authoring` | `google/three-live` | Apache-2.0 | 3 | Procedural Three.js authoring, debugging/CSP, recipes, spatial traits |
| `three-live-architecture` | `three-live-architecture` | `google/three-live` | Apache-2.0 | 3 | Architectural 3D methodology, offline CAD pipeline, baked custom PBR (`DataTexture` packing) |
| `modern-web-guidance` | `modern-web-guidance` | `GoogleChrome/modern-web-guidance` | Apache-2.0 | 8 | Curated guides: `large-scene-rendering`, `performance`, `break-up-long-tasks`, `schedule-tasks-by-priority`, `apply-webgl-shaders`, `interactive-content-in-3d-scenes`, `expose-canvas-content-to-browser-features`, `motion` |
| `chrome-devtools` | `chrome-devtools` | `ChromeDevTools/chrome-devtools-mcp` | BSD-3-Clause | 0 | Browser debugging, network inspection, perf traces |
| `chrome-devtools-cli` | `chrome-devtools-cli` | `ChromeDevTools/chrome-devtools-mcp` | BSD-3-Clause | 4 | CLI automation, debugging/network, emulation/PWA, perf/memory |
| `memory-leak-debugging` | `memory-leak-debugging` | `ChromeDevTools/chrome-devtools-mcp` | BSD-3-Clause | 1 | Heap snapshot diffs, retaining paths, common JS/DOM leak patterns |
| `debug-optimize-lcp` | `debug-optimize-lcp` | `ChromeDevTools/chrome-devtools-mcp` | BSD-3-Clause | 4 | Core Web Vitals & LCP load-time optimization |
| `taste-design` | `taste-design` | `google-labs-code/stitch-skills` | Apache-2.0 | 1 | Anti-generic design system rules (`DESIGN.md`); notes Stitch MCP as optional only, zero API key required |
| `extract-design-md` | `stitch::extract-design-md` | `google-labs-code/stitch-skills` | Apache-2.0 | 5 | Local CSS/token extraction into `DESIGN.md` across frameworks |
| `enhance-prompt` | `enhance-prompt` | `google-labs-code/stitch-skills` | Apache-2.0 | 1 | Local UI/UX prompt & design keyword vocabulary |

### OpenAI Official Repository (`openai/plugins`)

> **Licensing note:** The `openai/plugins` repository root does not carry a standalone `LICENSE` file in the fetched tree; these skills are publicly published Codex plugin markdown guides with zero API key requirements and zero runtime SaaS dependencies.

| Skill Folder | YAML `name` | Plugin Path | Bundled Refs |
| --- | --- | --- | --- |
| `three-webgl-game` | `three-webgl-game` | `plugins/game-studio/skills/three-webgl-game` | 0 |
| `web-3d-asset-pipeline` | `web-3d-asset-pipeline` | `plugins/game-studio/skills/web-3d-asset-pipeline` | 0 |
| `game-ui-frontend` | `game-ui-frontend` | `plugins/game-studio/skills/game-ui-frontend` | 0 |
| `game-playtest` | `game-playtest` | `plugins/game-studio/skills/game-playtest` | 0 |
| `web-game-foundations` | `web-game-foundations` | `plugins/game-studio/skills/web-game-foundations` | 0 |
| `geospatial-and-cartographic-visualization` | `geospatial-and-cartographic-visualization` | `plugins/build-web-data-visualization/skills/geospatial-and-cartographic-visualization` | 9 |
| `threejs-data-visualization` | `threejs-data-visualization` | `plugins/build-web-data-visualization/skills/threejs-data-visualization` | 8 |
| `frontend-testing-debugging` | `frontend-testing-debugging` | `plugins/build-web-apps/skills/frontend-testing-debugging` | 0 |
| `audit` | `audit` | `plugins/product-design/skills/audit` | 1 |

### Explicitly Skipped from `google-labs-code/stitch-skills`

Skipped to keep the workspace strictly lean, framework-matched, and free of external MCP/cloud-upload coupling:
- `upload-to-stitch`, `manage-design-system`, `generate-design`, `code-to-design`, `design-md`, `stitch-loop`, `extract-static-html` (coupled to Stitch MCP/cloud upload workflows)
- `react-vite-dashboard`, `shadcn-ui`, `react-native`, `remotion` (React/RN/Remotion stack — not applicable to vanilla Three.js/Vite)

---

## 2. Actionable Engineering Rules for Three.js WebGL Cities (`sano-walk`)

Distilled from `three-webgl-game`, `web-game-foundations`, `threejs-data-visualization`, `three-live-architecture`, and `modern-web-guidance`:

1. **Decouple simulation state from Three.js objects.** Keep navigation, NPC/pedestrian state, timers, collision queries, and city data outside meshes/materials. Treat the Three.js scene graph, cameras, and post-processing as a pure render adapter.
2. **One renderer & one clock model.** Own the primary WebGL canvas with a single `WebGLRenderer`, a single consistent clock (never mix elapsed and delta calls in a way that drains `delta`), and a clear render-ready signal after the first nonblank frame. Hide any loading shell or fallback immediately once frame 1 renders.
3. **Slash draw calls via `BufferGeometry`, instancing, and shader-driven animation.**
   - Avoid per-building / per-prop draw calls when instancing, merging, or tile/chunk batching applies.
   - Keep static and dynamic vertex attributes separate so updates do not re-upload static geometry.
   - Drive ambient animation (sway, glow, water, traffic pulse) via uniforms, attribute interpolation, or small dynamic buffers — never by rebuilding geometry each frame.
   - When evaluating WebGPU later, remember `GPURenderBundle` and compute/indirect culling eliminate per-frame JS draw-call overhead for thousands of distinct objects, while keeping WebGL2 fallback paths cleanly measured.
4. **Budget for mobile GPUs & thermal limits.** Cap `devicePixelRatio`, use frustum culling and distance-based LOD/aggregation, pause offscreen loops via `IntersectionObserver`/visibility hooks, and avoid redundant rendering when nothing moved.
5. **Handle WebGL context loss gracefully.** Always listen for `webglcontextlost` / `webglcontextrestored` and provide a recoverable fallback or clean re-init path.
6. **Keep UI in DOM, not WebGL, and protect the playfield.** Follow `game-ui-frontend`: keep the center and lower-middle viewport clear during normal play, limit persistent HUD chrome to minimal corner clusters, put secondary panels behind collapsible drawers, and use CSS variables for theming.

---

## 3. Actionable Rules for Geospatial & Cartographic Accuracy

Distilled from `geospatial-and-cartographic-visualization` (`source-method-and-coordinate-ledger.md`) and `threejs-data-visualization` (`scene-readiness-and-interaction-qa.md`):

1. **Maintain an explicit Source Ledger.** For every city data layer (footprints, roads, terrain/DEM, POIs, imagery), record source URL, license, attribution, fields/units, CRS, coverage gaps, precision, CORS/cache limits, offline fallback fixture, and whether the layer is measured, inferred, estimated, or decorative.
2. **Maintain a single Coordinate Ledger & transform owner.** Document input CRS/units, projection/origin transform, longitude wrap policy, and vertical elevation datum. **Share the exact same projection/transform function** across meshes, signage/shop placements, labels, raycast/hit testing, camera focus targets, and fallback views.
3. **Spot-check real landmarks.** Never trust visual plausibility alone — verify known real-world landmarks (e.g., stations, intersections, rivers, bridges) against reference coordinates to catch swapped axes, datum shifts, or terrain-vs-building height offsets.
4. **Tier labels by scale & suppress overlaps.** Separate major districts, streets, and shop/POI labels by zoom/distance tier; apply priority and collision suppression rather than rendering all labels simultaneously. Keep screen-space hit-picking clean (do not let decorative halos/glows intercept pointer hits meant for real geometry).
5. **Avoid common coordinate bugs.** Never mix a terrain/imagery origin with marker coordinates from another convention; never normalize cyclic yaw/heading the long way around when animating camera focus.

---

## 4. Actionable Rules for Memory-Leak Prevention & Asset Pipeline

Distilled from `memory-leak-debugging` (`common-leaks.md`), `threejs-data-visualization` (`gpu-scaling-and-interaction.md`), `web-3d-asset-pipeline`, and `three-live-architecture` (`custom-pbr.md`):

1. **Explicitly dispose GPU resources on teardown/chunk unload.** Call `.dispose()` on every `BufferGeometry`, `Material`, `Texture`, `RenderTarget`, and buffer when removing scene chunks or unmounting views.
2. **Eliminate classic JS/DOM retaining-path leaks.**
   - Pair every global `window`/`document` listener (`resize`, `keydown`, `pointermove`, `webglcontextlost`) with `removeEventListener`.
   - Nullify references to detached DOM nodes after removal (and inspect intentional caches before modifying).
   - Avoid accidental globals; use strict ES modules and bounded LRU caches / `WeakMap` / `WeakSet` instead of unbounded `Map`/`Array` registries.
   - Do not capture large scene arrays or raw GeoJSON payloads inside long-lived closures.
3. **Diagnose with heap snapshots before guessing.** Capture baseline and post-navigation/post-reload heap snapshots (Chrome DevTools MCP / CLI) and inspect retaining paths & dominator chains for monotonically growing counts of `Float32Array`, textures, or detached nodes.
4. **Standardize the GLB/glTF 2.0 shipping pipeline.**
   - Ship GLB/glTF 2.0 (never runtime FBX/OBJ); normalize transforms, units, pivots, and orientation before export.
   - Optimize with `glTF Transform` (prune, deduplicate, simplify); choose `Meshopt` (or `Draco` when decode cost fits) for geometry and `KTX2`/`BasisU` or `WebP`/`AVIF` for textures.
   - Bake procedural PBR finishes into GLB textures when startup latency matters on lower-power laptops. For glTF `metallicRoughnessTexture` packing in `THREE.DataTexture`: set **`R = 255, G = roughnessByte, B = 255, A = 255`** so `metallicFactor * B` preserves authored `metalness` cleanly.

---

## 5. Actionable Rules for Playtesting & Visual QA

Distilled from `game-playtest`, `frontend-testing-debugging`, `audit`, and `threejs-data-visualization`:

1. **Screenshots are mandatory for WebGL.** DOM assertions and type checks pass even on blank canvases, stalled render loops, or broken overlays. Always capture live canvas pixels / screenshots across representative states and inspect them directly.
2. **Follow the 5-step playtest loop:**
   1. Boot the app and confirm the first playable/actionable frame renders cleanly (low-chrome, nonblank canvas).
   2. Exercise primary movement/navigation verbs (pointer drag, wheel/pinch zoom, keyboard walk, camera reset, mobile dual-thumb touch).
   3. Capture screenshots from representative viewpoints (street level, landmark angles, resized mobile/desktop viewports).
   4. Audit the DOM/HUD layer separately from the WebGL render layer for obstruction, contrast over motion, and collapsed secondary panels.
   5. Report defects in severity order with exact reproduction steps.
3. **Check 3D-specific failure modes:** first-load chrome weight, camera reset determinism, pointer-lock/drag-look transitions around overlays, silhouette & depth readability, resize/DPR adaptation, context-loss recovery, streaming stalls, collision proxy alignment, and frame-time cliffs (use SpectorJS / Chrome DevTools perf trace rather than guessing from code).
4. **Evidence-first product audit (`audit`).** Capture screenshots before critiquing UX/accessibility; keep findings anchored directly to visible evidence.

---

## 6. Verification & Cleanup Status

- Temporary clone directory `/tmp/skills_g_oai`: removed after verification.
- Workspace scope respected: modified ONLY `/home/antigravity/sano-walk/.agents/skills/<skill-name>/` (19 skill directories) and this report (`/home/antigravity/sano-walk/scripts/dev_env/skills_google_openai_report.md`).
- Zero changes made to `package.json`, `package-lock.json`, `src/`, or `public/data/`. Zero `npm install` commands executed.

# AGENTS.md — Real Sano Walk Engineering & Visual-Audit Rules

Binding conventions for every developer and autonomous agent editing `/home/antigravity/sano-walk` (栃木県佐野市 3D街歩きブラウザゲーム, vanilla Three.js + Vite).

---

## 1. Zero-Cost & Open-Source Policy (`絶対に無料なものだけ使用`)

- Use **100% free, permissive open-source** libraries, skills, and public data only (`MIT`, `ISC`, `BSD-*`, `Apache-2.0`, `0BSD`, `CC0-1.0`).
- **Forbidden**: paid API keys, cloud browser SaaS, commercial telemetry SaaS, proprietary tokens (`MAPBOX_ACCESS_TOKEN`, `CESIUM_ION_TOKEN`, `ELEVENLABS_API_KEY`, `SENTRY_DSN`, `BROWSERBASE_*`, `CHECKLY_*`, `FIGMA_TOKEN`, `FASTLY_*`, `VERCEL_TOKEN`).
- Public data sources permitted: Japanese Government **GSI** (`gsi.go.jp`: optimal vector tiles, `dem5a_png`/`dem_png`, `msearch.gsi.go.jp`, ortho18 cached locally) and **OpenStreetMap** (`© OpenStreetMap contributors`).
- Hosting target: static bundle built with `base: './'` so it runs identically at `/` and `/real-sano-walk/` (GitHub Pages Actions & Vercel Hobby).

---

## 2. Geospatial & Coordinate Precision (JGD2011 / GSI Meter-Exact)

- Local right-handed Three.js meter frame (`scripts/build_sano_data.py`, `public/data/meta.json`):
  - Origin (**Sano Station South Exit Plaza**): `ORIGIN_LAT = 36.31620`, `ORIGIN_LON = 139.57895`
  - Axes: **`+X` = East**, **`+Z` = South**, **`-Z` = North**, **`+Y` = Up**
  - Scale: `METERS_PER_LAT = 110963.6`, `METERS_PER_LON = cos(radians(ORIGIN_LAT)) * 111319.49`
  - Chunks: `200m × 200m`, covering `6,501` `BldA` footprints, `1,142` roads, `110` POIs, `64` chunks (`chunks_core.json` + `chunks_rest.json`).
- **Cross-check sub-meter accuracy** against JGD2011 Plane Rectangular CS IX (`EPSG:6677`) via `proj4` and `scripts/geo/sano_spatial_engine.mjs`.
- **Shop & hero-building placement**:
  - Anchor every building, hero facade, and POI to its matched GSI footprint & DEM height (`terrain.json`).
  - Flag and fix any POI/hero > `18m` from its matched footprint, overlapping duplicate polygons, or facing away from its nearest street edge (`frontEdge` / yaw).
  - Never bury ground walkways, plazas, or `参道` paths beneath DEM slopes — use terrain-conforming ribbons/decals with explicit ground skirts and non-overlapping `yBias` layering.
- **Signage credit rule** (`README.md`): general shop signboards (`佐野らーめん`, `いもフライ`, etc.) use fictional names unless representing verified civic/historical landmarks.

---

## 3. 3D Rendering, Geometry & Draw-Call Budgets

Keep real-time mobile WebGL fast and artifact-free (`three` `0.172.x`, Vite ES2020):

| Subsystem (`src/world/`) | Draw-Call Budget | Notes |
| --- | --- | --- |
| `stationPlaza.js` (`StationPlaza`) | **`< 25`** | Measured baseline: `21` draw calls, `~46k` tris |
| `landmarks.js` (`SanoLandmarks`) | **`< 85`** | Measured baseline: `73` draw calls, `~85.5k` tris |
| `propsAndLife.js` (`StreetPropsAndLife`) | **`< 85`** | Measured baseline: `57–58` draw calls; batch trees/foliage via `InstancedMesh` |

**Mandatory Geometry & Material Rules:**
- **Outward winding (`flipped: 0`)**: Every single-sided mesh, `LatheGeometry`, coping, roof, and procedural chunk must have outward-facing triangle winding (`signedVol > 0` for closed shells, `normal.y > 0` for upward planes). Verify with automated winding audits before finishing.
- **Zero bad math**: `0` `NaN` / non-finite vertices, normals, or UVs across every generated geometry.
- **World-space tiled UVs**: Never stretch ceramic tile, kawara roof, or brick textures over tall/wide masses — tile at consistent physical meters (e.g., `makeWorldTiledBox`).
- **3-tier PBR batching**: Separate matte dielectric, anodized aluminum (`0.20 <= metalness < 0.55`), and true brushed metal so canopies/roofs never crush into dark charcoal.
- **Anti-z-fighting & shadow acne**: Keep distinct layer offsets (`yBias` / proud mullions vs blinds) and set `noShadowCast` on thin ground plaques or curved granite coping rims where appropriate.
- **GTAO pass hygiene** (`src/world/postProcess.js`): Hide sky dome, mountain backdrops, alpha-tested leaf cards, translucent beams, and decals during depth/normal passes to prevent solid-card AO halos.
- **Chunk streaming & memory**: Dispose geometries/materials/textures cleanly when unloading chunks; parallelize critical fetches (`meta.json`, `terrain.json`, `chunks_core.json`) with WebGL initialization and defer `chunks_rest.json` until after first frame.
- **Zero runtime CDN dependency**: Pre-baked `public/data/*.json`, `public/models/*.glb`, and `public/textures/mapsynth/*.webp` stay committed; keep `base: './'` intact.

---

## 4. Mobile Dual-Thumb UI & Zero-Popup Contract

Matches `src/ui/hud.js` & `src/ui/minimap.js`:

- **Bottom-Left (`左下`)**: Dedicated **exclusively** to the Analog Walking Lever (`歩くレバー`). Keep unobstructed for single-thumb walking.
- **Bottom-Right (`右下`)**: All action & menu controls (`目線`, `走る`, `ポーズ`, `ジャンプ`, `行き先`, `昼/夕/夜`, `音`, `設定`).
- **Top-Left (`左上`)**: Clean architectural street/rail minimap (tap toggles compact zoom).
- **Zero shop-info popup cards**: Never add floating POI/shop-info popup cards, modal tooltips, or cluttering banners over the 3D viewport during walking.
- **Pointer-isolated multi-touch**: Walk lever (`leverPointerId`) and camera look drag (`lookPointerId`) must never fight each other; use `passive: true` where possible and zero layout thrashing (`CLS = 0`).
- **Desktop support**: Drag to look, `WASD` walk, `Shift` sprint, `Space` jump, `V` toggle 1st/3rd-person camera.

---

## 5. Mandatory Verification & Side-by-Side Photo Playtest Protocol

Every change to `src/`, `scripts/geo/`, or `public/data/` must pass the applicable checks before reporting `[done]`:

1. **Syntax & Build Gate**
   - `node --check <edited.js>`
   - `npx vite build` -> **0 errors**, clean chunk splitting (no oversized warning regressions)
2. **Unit & Geospatial Checks** (when tooling is present)
   - `npx vitest run` (coordinate accuracy, R-tree spatial queries, chunk schema, winding checks)
   - `node scripts/geo/sano_spatial_engine.mjs --audit` (when editing locations, footprints, or corridors)
3. **Headless Node 3D Geometry Smoke Test** (for any `src/world/` edit)
   - Assert subsystem draw calls within budget, `0` non-finite verts/normals/UVs, `flipped: 0` winding on edited single-sided meshes, and clean day/night `update()` transition.
4. **Browser Playtest & Side-by-Side Real-Photo Verification** (for any visual/UI/landmark edit)
   - Serve production `dist/` locally (never rely on remote SaaS browsers).
   - Inspect via headless Chromium / Playwright / `chrome-devtools` using `window.__SANO_WALK__` (`getRenderStats()`, camera pose positioning, day/evening/night switches).
   - Confirm **0 console errors**, **0 WebGL errors**, **0 HTTP 404s**, and expected `drawCalls` / `triangles` / `loadedChunks`.
   - For landmarks, station plaza, and street corridors: capture screenshots from matched poses and perform **side-by-side comparison against real reference photos** (checking proportions, roof curvature, signage legibility, tile scale, lighting, sidewalk tactile rules, tree/shrub silhouettes, and z-fighting).
   - Verify mobile portrait viewport (`390×844` or similar) keeps the dual-thumb HUD clear with zero overlapping buttons and zero shop-info popup cards.

---

## 6. Local Agent Skills Reference (`.agents/skills/`)

All installed skills are **100% free & open-source** (zero paid API keys). Key categories:

- **3D / WebGL / glTF / Lighting** (`three-live-authoring`, `three-live-architecture`, `three-webgl-game`, `web-3d-asset-pipeline`, `reduce-draw-calls`, `inspect-glb`, `bake-lighting`, `light-scene`, `calibrate-model`, `override-shader-chunks`, `assemble-scene`, `configure-animation`, `load-assets`, `cesiumjs-custom-shader`, `cesiumjs-materials-shaders`, `cesiumjs-models-particles`, `cesiumjs-3d-tiles`, `cesiumjs-camera`, `cesiumjs-terrain-environment`, `cesiumjs-spatial-math`)
- **Geospatial & Cartography** (`geospatial-and-cartographic-visualization`, `threejs-data-visualization`, `mapbox-geospatial-operations`, `mapbox-web-performance-patterns`, `mapbox-style-quality`) — strictly **token-free** GSI/OSM/Turf/MapLibre rules
- **Performance & Memory** (`web-perf`, `vercel-optimize`, `debug-optimize-lcp`, `memory-leak-debugging`, `modern-web-guidance`)
- **Browser QA & Playtesting** (`playwright-cli`, `webapp-testing`, `agent-browser`, `verify-pixels`, `inspect-runtime`, `chrome-devtools`, `chrome-devtools-cli`, `frontend-testing-debugging`, `game-playtest`)
- **UI Design & Audit** (`frontend-design`, `frontend-design-review`, `web-design-guidelines`, `game-ui-frontend`, `audit`, `taste-design`, `extract-design-md`, `enhance-prompt`)
- **Meta / Tooling** (`skill-creator`, `find-skills`, `web-game-foundations`)

Reports & license audits:
- `scripts/dev_env/skills_google_openai_report.md` (Google & OpenAI skills)
- `scripts/dev_env/skills_web_geo_qa_report.md` (Anthropic, Vercel, Cloudflare, Mapbox, Cesium, PlayCanvas & Microsoft skills + excluded paid SaaS log)
- `scripts/dev_env/oss_license_audit.json` (npm dependency SPDX license audit)

---

## 7. Multi-Agent File Ownership Hygiene

- Edit **only** the files assigned to your slice. Never overwrite another agent's file or run `npm install` outside the designated toolchain owner.
- Clean up temporary `/tmp/*` staging folders when done.
- Report concrete metrics (`drawCalls`, `triangles`, `flipped`, `nans`, build status, screenshot verification paths) — never vague claims like "looks good".

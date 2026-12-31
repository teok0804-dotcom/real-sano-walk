# Official Free Skills Report — Web, Geospatial, 3D & QA

**Agent:** `h02-skills-web-geo-qa` (Agent #02/36)  
**Target Directory:** `/home/antigravity/sano-walk/.agents/skills/`  
**Project Policy:** **`絶対に無料なものだけ使用`** — 100% free, open-source skills only (**zero paid API keys, zero paid cloud browsers, zero proprietary SaaS tokens**).  
**Companion Report:** `scripts/dev_env/skills_google_openai_report.md` (19 Google/OpenAI skills by `h01-skills-google-oai`, **zero folder/name overlap**; **50 total installed skills**).

---

## 1. Installed Skills Inventory (31 Skills, 81 Files)

Automated validation summary:
- **YAML frontmatter** (`name` matches folder name + non-empty `description`): **31 / 31 PASS (`errors=0`)**
- **Paid-token scan** (`MAPBOX_TOKEN`, `MAPBOX_ACCESS_TOKEN`, `CESIUM_ION`, `ELEVENLABS_API`, `SENTRY_DSN`, `BROWSERBASE_API`, `CHECKLY_API`, `FIGMA_TOKEN`, `FASTLY_API`): **0 un-excluded active references** (only explicit negative/exclusion banners where upstream examples were adapted).
- **Staging cleanup**: `/tmp/skills_web_geo` deleted after verification.

### Anthropic (`anthropics/skills`) — Apache-2.0
| Skill Folder | Files | Focus | Adaptation |
| --- | ---: | --- | --- |
| `frontend-design` | 2 | Intentional visual design, typography, non-generic aesthetic direction | Verbatim (`SKILL.md` + `LICENSE.txt`) |
| `webapp-testing` | 6 | Local Playwright web app verification, screenshots, console logs, `with_server.py` | Verbatim (`SKILL.md`, `LICENSE.txt`, scripts, examples) |
| `skill-creator` | 6 | Authoring, validating, and evaluating custom `SKILL.md` files | Verbatim markdown/docs (`eval-viewer/` & `assets/` omitted) |

### Vercel (`vercel-labs/agent-skills`, `vercel-labs/agent-browser`, `vercel-labs/skills`)
| Skill Folder | Source Repo | License | Files | Focus & Adaptation |
| --- | --- | --- | ---: | --- |
| `web-design-guidelines` | `vercel-labs/agent-skills` | No root LICENSE (public GH repo) | 2 | Accessibility, UX, and Web Interface Guidelines checklist (`references/command.md` bundled offline) |
| `vercel-optimize` | `vercel-labs/agent-skills` | No root LICENSE (public GH repo) | 2 | **Adapted free static/CWV edition**: kept `core-web-vitals-client-bottlenecks.md`; **removed** `vercel login`, `vercel link`, billing queries, and **Observability Plus** SaaS requirements |
| `agent-browser` | `vercel-labs/agent-browser` | Apache-2.0 | 1 | **Adapted free local-only**: local headless Chromium automation only; commented out/excluded paid `vercel-sandbox` and AWS Bedrock `agentcore` cloud browser skills |
| `find-skills` | `vercel-labs/skills` | MIT | 1 | Discovering free open-source agent skills |

### Cloudflare (`cloudflare/skills`) — Apache-2.0
| Skill Folder | Files | Focus | Adaptation |
| --- | ---: | --- | --- |
| `web-perf` | 2 | Core Web Vitals, Lighthouse diagnostics, loading & interaction audits | Verbatim |

### Mapbox (`mapbox/mapbox-agent-skills`) — MIT (**Strictly Token-Free**)
| Skill Folder | Files | Focus | Adaptation |
| --- | ---: | --- | --- |
| `mapbox-web-performance-patterns` | 7 | Parallel data loading, bundle size, rendering & memory management | Removed `accessToken: MAPBOX_TOKEN` snippets; added zero-token banner for free GSI/OSM/MapLibre |
| `mapbox-geospatial-operations` | 1 | Geospatial tool selection (`@turf/turf`, spatial indexing, accuracy vs speed) | Added zero-token banner (`proj4`, `rbush`, `polygon-clipping`, `@mapbox/tilebelt`, GSI) |
| `mapbox-style-quality` | 5 | Cartographic validation, contrast, visual hierarchy, CI quality checks | Added zero-token banner (no Mapbox token required) |

### Cesium (`cesiumgs/cesiumjs-skills`) — Apache-2.0 (**0 Cesium Ion Tokens**)
| Skill Folder | Files | Focus | Ion Refs |
| --- | ---: | --- | ---: |
| `cesiumjs-spatial-math` | 1 | 3D coordinate frames, transforms, rotations, bounding volumes | 0 |
| `cesiumjs-terrain-environment` | 1 | DEM terrain meshes, ground clamping, atmosphere/fog/sun | 0 |
| `cesiumjs-custom-shader` | 3 | Custom GLSL vertex/fragment shaders for 3D tiles/models | 0 |
| `cesiumjs-materials-shaders` | 1 | Procedural PBR materials, uniforms, normal/roughness layering | 0 |
| `cesiumjs-3d-tiles` | 1 | Hierarchical 3D streaming, LOD culling, chunk budgets | 0 |
| `cesiumjs-models-particles` | 2 | glTF/GLB instancing, animation, particle effects | 0 |
| `cesiumjs-camera` | 1 | Smooth camera framing, pitch/yaw limits, collision-aware orbits | 0 |

### PlayCanvas (`playcanvas/skills`) — MIT
| Skill Folder | Files | Focus |
| --- | ---: | --- |
| `reduce-draw-calls` | 1 | Measure-first draw-call reduction (culling, static batching, instancing) |
| `inspect-glb` | 1 | Validating glTF/GLB nodes, textures, materials, bounds |
| `bake-lighting` | 1 | Static lightmap/AO baking workflow hygiene |
| `light-scene` | 1 | Directional sun, hemisphere/ambient balance, shadow fitting |
| `calibrate-model` | 4 | Scale, pivot, ground contact, orientation calibration |
| `verify-pixels` | 1 | Deterministic capture, byte-exact vs side-by-side photo/pose verification |
| `inspect-runtime` | 1 | Runtime scene graph/stats inspection without shipping harness code |
| `override-shader-chunks` | 1 | Minimal safe custom shader overrides compatible with instancing |
| `assemble-scene` | 4 | Composing props, terrain, landmarks cleanly |
| `configure-animation` | 4 | Skeletal/clip playback and blending |
| `load-assets` | 1 | Parallel non-blocking asset loading & error handling |

### Microsoft (`microsoft/playwright-cli` Apache-2.0 & `microsoft/skills` MIT)
| Skill Folder | Source Repo | License | Files | Focus |
| --- | --- | --- | ---: | --- |
| `playwright-cli` | `microsoft/playwright-cli` | Apache-2.0 | 11 | Full CLI automation + bundled refs (tracing, screenshots, storage, mocking, sessions) |
| `frontend-design-review` | `microsoft/skills` | MIT | 5 | Structured UI/UX, accessibility, responsive & visual craft review |

---

## 2. Excluded Paid-API, SaaS & Off-Stack Skills (`絶対に無料なものだけ使用`)

The following external/upstream skills and integrations were **explicitly excluded** to guarantee zero cost, zero paid API keys, and zero SaaS lock-in:

| Excluded Skill / Service | Category | Reason for Exclusion | Free Open-Source Replacement Used |
| --- | --- | --- | --- |
| **ElevenLabs** (`elevenlabs/*` API) | Paid Voice/Audio API | Requires paid API key & per-character billing | `zzfx` / `howler` + procedural Web Audio synthesis |
| **Browserbase** | Paid Cloud Browser SaaS | Requires paid cloud browser session minutes & API key | Local headless Chromium + `playwright-cli` + `webapp-testing` |
| **Checkly** | Paid Synthetic Monitoring SaaS | Requires Checkly account & paid check runs | Local Vitest + Playwright + GitHub Actions CI |
| **Sentry** | Paid Error/Perf Monitoring SaaS | Requires `SENTRY_DSN` SaaS project & quota | Local console/WebGL assertions + `window.__SANO_WALK__` + `chrome-devtools` |
| **Figma Token MCP** | Paid/Auth Token SaaS MCP | Requires Figma API token & seat licensing | Local CSS/HTML audit (`web-design-guidelines`, `frontend-design-review`, `extract-design-md`) |
| **Fastly CDN** | Paid Edge/CDN SaaS | Commercial CDN billing / API tokens | GitHub Pages free static hosting (`base: './'`) / Vercel Hobby free tier |
| **CodeRabbit** | Paid AI PR Review SaaS | Commercial subscription for PR reviews | `@biomejs/biome` + `vitest` + local agent audit skills |
| **Vercel Observability Plus / `deploy-to-vercel` / `vercel-cli-with-tokens`** | Paid Hosting Telemetry / Lock-in | Requires `vercel login`, linked paid account, or Observability Plus | Adapted free static/CWV `vercel-optimize` + GitHub Actions Pages deploy |
| **Vercel Sandbox / AWS Bedrock AgentCore** (`agent-browser` cloud extras) | Paid Cloud MicroVM/Browser | Requires paid AWS/Vercel compute credentials | Local Chromium only (`agent-browser` adapted) |
| **Mapbox Access Token / Vector Tile API** | Metered Tile API | Requires `MAPBOX_ACCESS_TOKEN` billing account | Free GSI (`gsi.go.jp`) vector/DEM/ortho18 tiles + OpenStreetMap + `@turf/turf` / `proj4` / `rbush` |
| **Cesium Ion** (`cesiumjs-viewer-setup`, `cesiumjs-imagery` Ion calls) | Metered 3D Asset/Terrain Cloud | Requires `Cesium.Ion.defaultAccessToken` quota | Local `public/data/terrain.json` (GSI DEM) + pre-baked JSON/GLB chunks |
| **Cloudflare Workers / Wrangler / Turnstile / Durable Objects** | Cloud Platform Lock-in | Backend/edge platform skills not needed for static Vite 3D app | Only `web-perf` installed |
| **Microsoft Azure SDK / AKS / Sysinternals `debugview`** | Cloud SaaS / Windows-only | Paid Azure services or native Windows `.exe` tool | Only `playwright-cli` & `frontend-design-review` installed |
| **React / Next.js / React Native skills** (`vercel-labs/agent-skills`) | Wrong Framework | `real-sano-walk` is vanilla Three.js + Vite (no React) | Kept only framework-agnostic web/design/perf skills |
| **Overlap with `h01` (`modern-web-guidance` in `agent-browser`)** | Duplicate | Already installed by `h01-skills-google-oai` from `GoogleChrome/modern-web-guidance` | Kept `h01`'s copy |

---

## 3. High-Impact Rules Extracted for `real-sano-walk`

1. **Eliminate Data Waterfalls (`mapbox-web-performance-patterns`, `web-perf`)**: Kick off `meta.json`, `terrain.json`, and `chunks_core.json` fetches immediately alongside renderer creation; defer `chunks_rest.json` until after first paint.
2. **Draw-Call Discipline (`reduce-draw-calls`, `cesiumjs-3d-tiles`)**: Measure `renderer.info.render.calls` and halve DPR to separate CPU draw-call limits from GPU fill-rate limits. Prefer static batching & chunked `InstancedMesh` before adding shaders.
3. **Deterministic Visual Verification (`verify-pixels`, `webapp-testing`, `playwright-cli`)**: Lock camera pose, time-of-day, and canvas viewport; verify zero console/404 errors and perform **side-by-side comparison** against real Sano reference photos whenever geometry, textures, or lighting change. Never say "looks the same" without evidence.
4. **Geospatial Honesty (`mapbox-geospatial-operations`, `cesiumjs-spatial-math`)**: Use planar meter projection (`EPSG:6677` cross-check) + R-tree (`rbush`) + `@turf/turf` for street-facing orientation, polygon overlap checks, and terrain clamping rather than hand-eyeballing coordinates.
5. **Mobile UI Craft (`frontend-design`, `frontend-design-review`, `web-design-guidelines`)**: Preserve clean dual-thumb separation (left walk lever, right actions/menu), fixed zero-CLS HUD geometry, crisp legibility, and zero floating shop-info popup cards over the 3D streetscape.

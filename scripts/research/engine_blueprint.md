# Sano Walk — GTA IV Photorealism & City Promotion Architecture Blueprint

> **Audit Scope**: Read-only technical audit of `/home/antigravity/sano-walk` (`three@0.172.0`, `vite@6.0.0`).  
> **Data Snapshot**: `6,523` buildings (`9` core chunks / `335 KB`, `55` rest chunks / `1.4 MB`), `1,148` roads, `160` signboards, `27` intersections, `64` chunks (`200m × 200m`), bounds `x: [-820.7, 470.9]`, `z: [-510.4, 821.1]`.

---

## 1. Available Three.js `0.172.0` Modules (`node_modules/three/examples/jsm/`)

| Category | Module | Status | Constructor / Notes |
| --- | --- | --- | --- |
| Post-processing | `postprocessing/EffectComposer.js` | **OK** | Uses `HalfFloatType` ping-pong targets; `addPass()` immediately calls `pass.setSize(w * pr, h * pr)` |
| Post-processing | `postprocessing/RenderPass.js` | **OK** | Standard base scene pass |
| Post-processing | `postprocessing/GTAOPass.js` | **OK** | `constructor(scene, camera, width, height, parameters, aoParameters, pdParameters)` — exposes `GTAOPass.OUTPUT.{Off,Diffuse,AO,Denoise,Depth,Normal,Default}`, `blendIntensity`, `updateGtaoMaterial()`, `updatePdMaterial()`, `gtaoMap` |
| Post-processing | `postprocessing/SAOPass.js` | **OK** | Backup only (heavier/blurrier than GTAO) |
| Post-processing | `postprocessing/SSAOPass.js` | **OK** | Backup only |
| Post-processing | `postprocessing/UnrealBloomPass.js` | **OK** | `constructor(resolution, strength, radius, threshold)` |
| Post-processing | `postprocessing/SMAAPass.js` | **OK** | `constructor(width, height)` — use this (preferable to FXAA) |
| Post-processing | `postprocessing/OutputPass.js` | **OK** | `constructor()` — reads `renderer.outputColorSpace` & `renderer.toneMapping` + `toneMappingExposure` |
| Post-processing | `postprocessing/ShaderPass.js` | **OK** | For custom GTA IV Color Grading / Vignette / Micro-grain pass |
| Post-processing | `postprocessing/LUTPass.js` | **OK** | Optional 3D LUT |
| Post-processing | `postprocessing/FilmPass.js` | **OK** | Optional |
| Post-processing | `postprocessing/FXAAPass.js` | **MISSING** | Not present in `three@0.172.0`; use `SMAAPass` |
| Shaders | `shaders/ColorCorrectionShader.js` | **OK** | Optional; custom GTA IV grade `ShaderPass` is leaner & adds saturation/contrast/split-tone |
| Shadows / Sky | `csm/CSM.js` | **OK** | `constructor(data)` — optional desktop upgrade; tight single-frustum `2048×2048 ±48m` follow shadow recommended for WebGL stability & perf |
| Sky / Env | `objects/Sky.js` | **OK** | Available (optional; existing procedural sky dome is already fast & dusk/night-capable) |
| Sky / Env | `environments/RoomEnvironment.js` | **OK** | Available; keep/upgrade equirectangular urban PMREM via core `THREE.PMREMGenerator` |
| Utils | `utils/BufferGeometryUtils.js` | **OK** | `mergeGeometries` already used in `propsAndLife.js` |
| Utils | `utils/SkeletonUtils.js` | **OK** | Already used for GNM pedestrians |

---

## 2. Root-Cause Audit: Why the Current City Looks Low-Poly / Toy-Like

### A. Building Heights, Roofs & Signage ([build_sano_data.py](file:///home/antigravity/sano-walk/scripts/build_sano_data.py), [cityManager.js](file:///home/antigravity/sano-walk/src/world/cityManager.js))
1. **Height over-inflation along `駅前通り` (`build_sano_data.py:787–791`)**:  
   Any building with GSI `vt_code == 3102` (reinforced concrete, **including 1–2F banks, clinics, shops, and small offices**) is forced to `base_lv = 3 + int(h_seed * 3.2) + (1 if area > 350 else 0)` and `height = base_lv * 3.55` → **10.65m to 24.85m**.  
   *Measured in `x: [-60, 40], z: [0, 320]` (78 non-hero buildings)*: `19` commercial, `avg = 8.26m`, `p50 = 7.00m`, **`p90 = 17.75m`, `max = 21.30m`**, **`13` buildings ≥ 14m**, `22` ≥ 10m — making Ekimae-dori look like a mid-rise box canyon instead of low-rise Sano City.
2. **27% of pitched/temple roofs silently flattened (`cityManager.js:510`)**:  
   `if ((roofType === 'pitched' || roofType === 'temple') && pts.length <= 8 && maxR < 16.0)` silently drops **`1,238 / 4,585` (27.0%)** `pitched`/`temple` buildings into flat slabs with zero eaves (`1,231` fail `pts.length <= 8` alone!).
3. **No gabled (`切妻`) / hipped (`寄棟`) ridge roofs, eaves (`軒`), or rooftop mechanicals**:  
   Roofs that *do* pitch are single-vertex centroid pyramids (`apexY = topY + apexH`) flush with wall edges (zero overhang/soffit shadow), so Japanese houses look like paper tents. Flat roofs lack HVAC chillers, elevator penthouses (`塔屋`), water tanks, AC condensers, skylights, antennas, or safety railings.
4. **Canopy/shed over-sizing (`build_sano_data.py:792–795`)**:  
   `1,265` `vt_code == 3111` buildings (carports, awnings, bike sheds) are all extruded to **`5.0m`** tall flat concrete boxes instead of `2.4–2.9m` open/lightweight canopies.
5. **Hero exclusion over-grabbing (`build_sano_data.py:770–774`, `cityManager.js:430`)**:  
   `12` separate buildings within `48m` of Sano Station are tagged `hero: "sano_station"` and skipped by `cityManager.js` (some up to `x: +44.29, z: -74.45` and `z: -97.88`), leaving visible empty ground holes around the station.
6. **Global 160-sign cap starves hero streets (`build_sano_data.py:641, 854`)**:  
   `dedup_buildings` is sorted by `-area`, and signboard creation stops globally at `len(signboard_anchors) < 160`. Result across the **entire city**: only **`5` signs on `駅前通り`**, **`6` on `例幣使街道`**, **`3` near `佐野厄除け大師`**, while `146` signs land on giant random buildings in the outskirts.
7. **Generic palette & zero real POIs**:  
   `cityManager.js:16–33` assigns wall/roof colors from small random palettes (`seed`), ignoring actual ortho roof hues. All `sign` textures are fictionalized entries from a single `4×4` atlas (`materials.js:195–341`). Only `43 / 6,523` buildings carry OSM names.

### B. Lighting, Shadows & Post-Processing ([cityManager.js](file:///home/antigravity/sano-walk/src/world/cityManager.js), [landmarks.js](file:///home/antigravity/sano-walk/src/world/landmarks.js), [atmosphere.js](file:///home/antigravity/sano-walk/src/world/atmosphere.js), [terrain.js](file:///home/antigravity/sano-walk/src/world/terrain.js), [main.js](file:///home/antigravity/sano-walk/src/main.js))
1. **No building or landmark cast shadows!**  
   `cityManager.js:348` sets `bMesh.castShadow = false;`. **`landmarks.js` has zero `castShadow` or `receiveShadow` flags** across Sano Station, City Hall, Yakuyoke Daishi, and the JR train. Streets and sidewalks look flat and ungrounded.
2. **Shadow frustum too tight (`atmosphere.js:361–368`)**:  
   `1024×1024` over `d = 24m` (±24m) clips building shadows right next to the player.
3. **No `EffectComposer` pipeline (`main.js:220`)**:  
   Direct `renderer.render(scene, camera)` with zero real-time AO (`GTAOPass`), zero subtle bloom for neon/headlights/signboards, zero anti-aliasing on mobile (`antialias: !isMobile` at `main.js:25`), and zero GTA IV color grading.
4. **Double tone-mapping hazard (`terrain.js:336–337`)**:  
   `buildMountainBackdrop()` manually runs `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` inside its `ShaderMaterial`. When migrating to `EffectComposer` + `OutputPass`, **those two lines must be removed** (or gated off) so mountains stay in linear HDR and are tone-mapped once by `OutputPass`.

### C. Flat Roads, Missing Curbs & Sterile Foliage ([cityManager.js](file:///home/antigravity/sano-walk/src/world/cityManager.js), [propsAndLife.js](file:///home/antigravity/sano-walk/src/world/propsAndLife.js))
1. **Flat 2D paper-thin roads & sidewalks (`cityManager.js:688–781`)**:  
   Sidewalks are flat horizontal quads floating `+0.09m` above road ribbons with **no vertical curb face, no L-gutter, no beveled coping, and no tactile yellow braille blocks (`点字ブロック`)**. Only `190 / 1,148` roads (`width >= 9.2m`) get sidewalks, and **all roads share one generic dashed-white canvas strip texture** regardless of lane count, intersections, stop lines (`停止線`), yellow no-passing lines, or parking lots (`駐車場` polygons do not exist).
2. **Icosahedron blob trees (`propsAndLife.js:656`)**:  
   Canopies are `7` opaque `IcosahedronGeometry(lb.r, 1)` blobs merged with `withUV: false` — faceted polygonal balls with no alpha silhouette, no leaf texture, no translucency, and no wind sway. Tree pits (`propsAndLife.js:727`) are solid flat grey `BoxGeometry(1.52, 0.14, 1.52)` blocks instead of recessed cast-iron grates/soil.

### D. Camera Framing ([characterController.js](file:///home/antigravity/sano-walk/src/player/characterController.js))
1. **Centered low-back blocking view (`characterController.js:239–265`)**:  
   `lookHeight = 1.38`, `cameraPitch = 0.14` (looking downward), `baseDist = 3.45` (`4.15` portrait), zero lateral shoulder offset → the protagonist stands dead center blocking storefronts & crosswalks, emphasizing ground flatness instead of horizon/architecture. No 1st-person Street-View inspection camera (`目線`).

---

## 3. Data Schema Additions (`chunks_core.json`, `chunks_rest.json`, `sano_pois.json`)

Keep existing fields (`id, cx, cz, y, h, style, roof, ao, sun, seed, pts, hero, name`) backward-compatible so rendering never crashes during phased rollouts.

### 3.1 Building Schema Additions (`chunks_*.json -> buildings[]`)
```jsonc
{
  "id": 1042,
  "cx": -22.4, "cz": 148.2, "y": -0.32, "h": 7.2,
  "levels": 2,                   // NEW: explicit integer floor count (replaces raw height guesses)
  "style": "shophouse",          // existing + refined classification
  "roof": "gabled",              // UPDATED: "flat" | "gabled" | "hipped" | "temple" | "canopy" | "shed"
  "roofYaw": 1.572,              // NEW: oriented ridge axis (rad, from min-area bounding box longest edge)
  "roofH": 2.15,                 // NEW: ridge rise above wall topY (meters)
  "eave": 0.45,                  // NEW: horizontal roof overhang (meters; 0.35–0.75 pitched, 0.8–1.2 temple)
  "roofHex": "#3d4249",          // NEW: ortho-sampled (GSI seamlessphoto z18) median roof color
  "wallHex": "#d8d1c5",          // NEW: verified POI wall color or style-harmonized fallback
  "roofVar": 0.14,               // NEW: ortho luminance std-dev (disambiguates pitched ridge shadow vs flat membrane)
  "rtProps": [                   // NEW: deterministic rooftop detail flags (flat roofs)
    { "t": "hvac", "ox": -1.4, "oz": 0.8, "w": 1.6, "d": 1.2, "h": 0.9 },
    { "t": "penthouse", "ox": 2.1, "oz": -1.8, "w": 2.8, "d": 2.4, "h": 2.6 },
    { "t": "tank", "ox": -3.2, "oz": -2.0, "r": 0.75, "h": 1.6 }
  ],
  "ao": 0.68, "sun": 0.74, "seed": 0.4123,
  "pts": [[...], ...]
}
```

**Height Calibration Rules (`build_sano_data.py`)**:
- Priority: verified POI JSON (`pois_*.json`) > OSM `height` > OSM `building:levels` > **calibrated `vt_code` defaults**:
  - `vt_code == 3111` (`canopy` / `shed`): `levels = 1`, `h = 2.4–2.9m`, `roof = "canopy"`.
  - `vt_code == 3102` along `駅前通り` / `例幣使街道` (when no OSM/POI levels & `area < 280`): cap default to **`2–3F` (`6.8–10.5m`)** rather than `3–7F`! Reserve `4–7F` (`14–25m`) only for `area >= 350` OR confirmed hotel/bank/civic/hospital POIs.
  - `vt_code == 3101` residential/shophouse: `1–2F` (`3.8–6.9m`), pitched (`gabled` / `hipped`) using `roofVar` from `ortho18` tiles.
- Hero station exclusion: restrict `hero: "sano_station"` to buildings overlapping the station footprint box (`|x - (-2)| < 18 && z in [-74, -14]`) so adjacent real commercial buildings remain rendered.

### 3.2 Road & Parking Additions (`chunks_*.json -> roads[], parking[], markings[]`)
```jsonc
// roads[] additions
{
  "width": 12.6, "cat": "都道府県道", "name": "駅前通り",
  "lanes": 2,                    // NEW: 1 (narrow), 2 (standard), 4 (arterial)
  "centerLine": "dashed",        // NEW: "none" | "dashed" | "yellow_solid"
  "hasSidewalk": true,           // NEW: explicit flag (sidewalk width per side)
  "swWidth": 2.2,                // NEW: per-side sidewalk width in meters
  "pts": [[...], ...]
}

// NEW chunk array: parking[] (from OSM amenity=parking ways/polygons)
{
  "id": 910, "name": "佐野厄除け大師 無料大駐車場",
  "surface": "asphalt",          // "asphalt" | "gravel" | "concrete"
  "y": -0.45,
  "yaw": 0.12,                   // dominant bay orientation
  "stalls": true,                // draw instanced white parking stall lines + wheel stops
  "pts": [[...], ...]
}
```

### 3.3 Real Shop POIs & Storefront Attachments (`public/data/sano_pois.json` + chunk `signs[]`)
Remove the global `160` cap and prioritize **proximity to hero corridors (`駅前通り`, `例幣使街道`, `大師通り`, `城山公園`)** + verified POI records from `scripts/research/pois_*.json`.

```jsonc
// public/data/sano_pois.json
{
  "version": 2,
  "pois": [
    {
      "id": "poi_daishi_bussankan",
      "name": "佐野市観光物産会館",
      "category": "tourism_shop",    // "ramen" | "imofry" | "sweets" | "temple" | "park" | "retail" | "bank" | "hotel" | "civic"
      "x": -610.2, "y": -0.5, "z": 482.1,
      "bldgId": 4120,
      "nx": 0.71, "nz": 0.70,        // outward wall normal facing street
      "wallSpan": 12.4,
      "levels": 2,
      "roof_shape": "hipped", "roof_hex": "#3a3f46", "wall_hex": "#dfd8cb",
      "sign_style": "fascia_sleeve", // "fascia" | "fascia_sleeve" | "noren_nobori" | "monument"
      "sign_bg_hex": "#1d3257", "sign_fg_hex": "#fff8e8",
      "sign_text": "佐野市観光物産会館",
      "sign_sub": "特産品・いもフライ・おみやげ",
      "promo_desc": "佐野厄除け大師正面。佐野ラーメン土産やさのまるグッズが揃う観光拠点。",
      "attach": {
        "fascia": { "w": 6.8, "h": 1.05, "yOff": 3.45 },
        "sleeve": { "w": 0.85, "h": 3.1, "yOff": 5.2, "proj": 0.95 }, // projecting 袖看板
        "noren":  { "w": 2.4, "h": 0.75, "color": "#8c211d", "count": 4 },
        "nobori": { "count": 2, "color": "#c95b16", "text": "佐野名物" }
      }
    }
  ]
}
```
> Runtime storefront renderer generates a **dynamic crisp CanvasTexture atlas per loaded chunk (or shared 2048×2048 POI texture atlas)** with real shop names, high-DPI Japanese typography (`Noto Sans JP`), fascia housing boxes (`0.18m` extruded depth), steel mounting brackets for vertical `袖看板`, animated cloth-sway `暖簾` / `のぼり` flags, and warm interior spill at dusk/night.

---

## 4. Detailed Subsystem Specifications

### 4.1 Pitched `瓦屋根` (Gabled / Hipped) & Rooftop Props (`cityManager.js`)
- **Remove** the `pts.length <= 8 && maxR < 16.0` silent fallback to flat roofs!
- **Oriented Bounding Box (OBB) ridge solver**: For every `gabled` / `hipped` / `temple` footprint:
  1. Compute OBB major axis (`roofYaw`), half-length `hL`, half-width `hW` (from building `pts` — or consume precomputed `roofYaw` from JSON).
  2. For compact rectilinear/L-shaped footprints (`<= 12` verts), generate true **gabled (`切妻`)** or **hipped (`寄棟`)** roof geometry with:
     - **Eave overhang (`0.38–0.65m`, `0.95m` for `temple`)** extruded outward from walls + **darkened soffit underside triangles** (creates strong GTA IV overhang shadow line under the roof edge).
     - **Ridge beam cap (`棟瓦`)** box along the crest (`0.26m × 0.24m`).
     - **World-aligned `vWallUv.y < -0.01` UVs** so `materials.js` kawara tile rib & row-step shading follows the slope downhill properly (plus add normal-mapped kawara tile relief in `materials.js`).
  3. For complex polygons (`> 12` verts), fall back to a **parapet-framed flat roof** (or multi-section hipped cap), **plus instanced rooftop mechanicals** (`hvac`, `penthouse`, `water_tank`, `vent_pipe`) across flat roofs ≥ `45m²`.
- **Enable real-time shadows**:
  - `bMesh.castShadow = true; bMesh.receiveShadow = true;` on active chunk buildings (use `THREE.FrontSide` with `shadow.normalBias = 0.035` and `shadow.bias = -0.0004` to avoid self-shadow acne on flat roofs).
  - Add `castShadow = true; receiveShadow = true;` to major solid meshes in `landmarks.js` (excluding sky/emissive strips/glass balustrades).
- **Vertex color**: Multiply `b.roofHex` and `b.wallHex` directly instead of picking random palettes (fallback to district palette only if hex missing).

### 4.2 Raised 14cm 3D Curbs, L-Gutters, Tactile Braille Blocks & Asphalt Parking Lots (`cityManager.js` + `materials.js`)
Replace flat 2D road/sidewalk quads in `_buildMergedRoadsGeometry()`:
1. **Road crown & carriageway**:
   - Subdivided ribbon following DEM terrain (`yBias = 0.02 + widthTier * 0.004`).
   - Split road shader by `lanes` / `centerLine`: use vertex attribute `aRoadMeta (laneCount, centerType, roadWidth, distAlong)` instead of one stretched `roadTex` for every width! This yields:
     - `1-lane` alleys (`< 5.5m`): unmarked weathered asphalt + crisp narrow white edge lines (`路側帯`).
     - `2-lane` streets (`5.5–11.5m`): authentic dashed white or solid orange-yellow center line + tire tracks + subtle oil strip.
     - `4-lane` arterials (`>= 11.5m`): solid/dashed multi-lane markings + crisp shoulder gutters.
2. **Raised 14cm 3D Sidewalk Curbs (`縁石`) + L-Gutter (`L型側溝`)**:
   - Road sits at `yRoad`.
   - Adjacent **concrete L-gutter apron** (`0.42m` wide, slightly lighter `#84888e` concrete with drainage grate textures every `12m`).
   - **Vertical 14cm curb face** (`yRoad -> yRoad + 0.14m`, outward normal facing carriageway, dark grime AO baked at bottom `0–4cm`).
   - **Top granite curb coping** (`0.18m` wide beveled strip at `yRoad + 0.14m`, `#b3b5b8`).
   - **Main granite paver sidewalk** (`swWidth - 0.18m`, at `yRoad + 0.14m`).
3. **Tactile Yellow Braille Blocks (`点字ブロック` / `視覚障害者誘導用ブロック`)**:
   - Dedicated `0.30m`-wide strip `0.75m` inset from curb edge on all `hasSidewalk` roads & crosswalk approaches (`yRoad + 0.146m`, `#e2b622` matte-textured bump canvas with linear bar rows + blister-dot pads at crosswalk corners). Render in 1 merged mesh per chunk.
4. **Crosswalk Stop Lines (`停止線`) & Real Asphalt Parking Lots (`parking[]`)**:
   - Add crisp `0.45m` white `停止線` bars `2.2m` behind each crosswalk approach in `propsAndLife.js`.
   - Render `parking[]` polygons in `cityManager.js` with triangulated `ShapeUtils` dark-asphalt geometry (`y + 0.025m`), instanced white stall stripes (`2.5m × 5.0m`), concrete wheel stops (`車止め`), and occasional parked kei/sedan cars (`propsAndLife.js`).

### 4.3 Multi-Card Alpha-Tested Botanical Foliage & Sidewalk Tree Grates (`propsAndLife.js`)
Replace the `7`-lobe `IcosahedronGeometry` mesh (`propsAndLife.js:656`):
1. **Procedural High-Res Leaf Cluster Atlas (`512×512` CanvasTexture, sRGB)**:
   - Draw `2–4` botanical species cards: `Zelkova (ケヤキ)` serrated leaf sprays, `Sakura (桜)` spring/green leaf twigs, and `Cedar/Pine (杉)` conifer needles (for Shiroyama Park & Daishi).
   - Crisp alpha channel (`alphaTest: 0.42`, `side: THREE.DoubleSide`, `depthWrite: true`).
2. **Multi-Card Crossed Crown Geometry**:
   - Build `16–24` curved, slightly cupped crossed leaf cards arranged organically around the 3 forked trunk branches (each card tilted outward from crown center with **bent spherical vertex normals** pointing away from `(0, 4.6, 0)` so sunlight wraps softly across the whole canopy instead of hard flat-card seams!).
   - Vertex color gradient: dark olive interior AO (`0.45`) near branch core → sunlit outer crown tips (`1.12`).
3. **Wind Sway Shader (`onBeforeCompile`)**:
   - Hook `sharedUniforms.uTime` and displace leaf card vertices gently along XZ scaled by height above fork (`smoothstep(2.8, 6.2, transformed.y)`) and world instance position phase.
   - **Tag foliage leaf meshes `userData.skipGtao = true`!** (See Section 4.4 — critical so `GTAOPass` doesn't render solid squares into the normal/depth buffer.)
4. **Trunk & Sidewalk Tree Grates (`グレーチング`)**:
   - Keep `barkDiff` + `barkNor` normal-mapped trunk; refine to `10`-sided flared root collar + `5` asymmetric secondary branches.
   - Replace solid `BoxGeometry(1.52, 0.14, 1.52)` tree pit block with a **recessed dark mulch soil bed** (`1.28m`) framed by a **4-piece granite curb border** and a **slotted cast-iron tree grate** (`CanvasTexture` + alpha/normal relief).
   - For accurate tree cutout shadows, assign `customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.42 })` to `crownInst`!

### 4.4 Post-Processing Pipeline: `EffectComposer` + Half-Res `GTAOPass` + `UnrealBloomPass` + `SMAAPass` + GTA IV Grade ([main.js](file:///home/antigravity/sano-walk/src/main.js), [atmosphere.js](file:///home/antigravity/sano-walk/src/world/atmosphere.js))

Create `src/world/postProcess.js` encapsulating the full pipeline:

```
RenderPass(scene, camera)
  └─▶ GTAOPass (half-res on 'medium'/'high', disabled on 'low')
        └─▶ UnrealBloomPass (strength 0.16 day / 0.34 night, threshold 0.96, radius 0.38)
              └─▶ ShaderPass(GTA4ColorGradeShader)  // subtle desat, warm-highlight/cool-shadow split tone, vignette
                    └─▶ OutputPass()               // single ACESFilmic tone mapping + sRGB encode
                          └─▶ SMAAPass(w * pr, h * pr)  // NOTE: SMAAPass runs cleanly AFTER OutputPass in sRGB!
```
*(Correction check: verify `SMAAPass` edge detection works best on tone-mapped sRGB LDR, so `OutputPass` -> `SMAAPass` gives crispest anti-aliasing with zero HDR halo ringing.)*

**Exact `three@0.172.0` Implementation Guardrails**:
1. **Half-Res `GTAOPass` Lock** (prevent `EffectComposer.addPass` / `setSize` from inflating AO back to full-res):
   ```js
   const origSetSize = gtaoPass.setSize.bind(gtaoPass);
   gtaoPass.setSize = (w, h) => origSetSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
   gtaoPass.output = GTAOPass.OUTPUT.Default;
   gtaoPass.blendIntensity = 0.58; // crisp crevice grounding without muddy black alleys
   gtaoPass.updateGtaoMaterial({ radius: 0.95, distanceExponent: 1.8, thickness: 1.25, distanceFallOff: 0.9, scale: 1.0, samples: 12 });
   gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 12 });
   ```
2. **Prevent Solid-Card AO Halos (`overrideVisibility` patch)**:
   Wrap `gtaoPass.overrideVisibility` so any mesh/instancedMesh with `object.userData.skipGtao === true` (sky dome, mountain rings, crosswalk planes, alpha-tested foliage cards, headlight beams, translucent glass balustrades) is hidden during the normal/depth G-buffer pass and restored immediately after.
3. **Remove Duplicate Tone Mapping in `terrain.js:336–337`**:
   Remove `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` from `buildMountainBackdrop()` so `OutputPass` handles tone mapping uniformly (otherwise mountains wash out and clip).
4. **Tight Follow Directional Shadow Frustum (`atmosphere.js:359–371`)**:
   - Upgrade `shadow.mapSize` to `2048×2048` on desktop/high (`1024×1024` on medium-mobile, disabled on `low`).
   - Widen frustum from `d = 24` to **`d = 48`** (±48m = `96m × 96m` shadow box; texel size on 2048 = `4.69 cm/texel`).
   - Snap `dirLight.target.position` to shadow texel grid (`Math.round(p / texelSize) * texelSize`) to eliminate shadow-edge shimmer during walking!
   - Widen `camera.near = 4`, `camera.far = 185`, `sunOffset` length scaled to `~95m` so taller buildings (`28.5m` City Hall) never clip the shadow camera.
5. **Tighter Camera Near/Far (`main.js:35`)**:
   Adjust `new THREE.PerspectiveCamera(56, aspect, 0.35, 3000)` to improve depth buffer precision for GTAO.
6. **GTA IV Color Grading (`GTA4ColorGradeShader`)**:
   - Slight filmic desaturation (`saturation: 0.88` day / `0.94` dusk / `0.92` night).
   - Contrast boost (`1.06`) with toe lift (`0.012`).
   - Subtle split-tone: warm golden-ochre highlights (`#fff2dc`) vs cool slate-teal shadows (`#d7e0ea`) — iconic Liberty City overcast/late-afternoon clarity.
   - Subtle edge vignette (`0.14`) and optional micro-grain (`0.015`).
7. **Quality Tier Matrix (`main.js:125–143`)**:
   - **`low`** (mobile fallback): Direct `renderer.render(scene, camera)` (bypass `EffectComposer`), crisp baked building AO + soft blob contact AO under player/cars/trees, shadows off, `pr <= 0.85`, `viewRadius = 1`.
   - **`medium`** (auto/default): `EffectComposer` + **half-res fast GTAO** (`samples: 8`, desktop/capable GPU) OR baked+contact AO if mobile low-end, `UnrealBloomPass` subtle, `SMAAPass` on desktop, shadows `1024–2048`, `viewRadius = 2`.
   - **`high`**: `EffectComposer` + **half-res `GTAOPass`** (`samples: 12`, `pdSamples: 16`) + `UnrealBloomPass` + `GTA4Grade` + `OutputPass` + `SMAAPass`, shadows `2048×2048 ±48m`, `viewRadius = 3`.

### 4.5 Camera Upgrade: GTA IV Horizon-Level 3rd-Person + 1-Tap `目線` Street-View Mode ([characterController.js](file:///home/antigravity/sano-walk/src/player/characterController.js), [hud.js](file:///home/antigravity/sano-walk/src/ui/hud.js), [index.html](file:///home/antigravity/sano-walk/index.html))
1. **GTA IV Horizon-Level 3rd-Person Default**:
   - `lookHeight`: raise from `1.38m` → **`1.65m`** (eye-level horizon!).
   - `cameraPitch`: lower from `0.14` (looking down at asphalt) → **`0.045` rad** (~2.6°, showcasing building facades, eaves, `袖看板`, and Tochigi mountain skyline!).
   - **Over-the-shoulder right offset**: apply `+0.48m` along camera right vector (`rightX, rightZ`) to both `camPos` and `_camTarget` (scaled smoothly by `1.0` in 3rd-person, `0.0` in 1st-person & pose mode) so the protagonist frames cleanly in the lower-left rule-of-thirds and **never blocks center storefronts or crosswalks**.
   - `baseDist`: `3.85m` desktop / `4.35m` portrait (slightly pulled back for cinematic street scale).
   - Add wall-collision ray/pull-in test along `(target -> desiredCamPos)` in addition to endpoint `resolveCollision` so the camera glides smoothly forward when walking beside a tight alley wall instead of snapping sideways.
2. **1-Tap `目線` (1st-Person Street-View Camera)**:
   - Add `cameraMode`: `'third' | 'first' | 'pose'` and `toggleFirstPersonView()` on `CharacterController`.
   - In `'first'` mode:
     - Camera sits at `(position.x, position.y + 1.65 + bobY, position.z)` (`bobY` subtle ±2.5cm walk stride bob).
     - `this.rig.root.visible = false` (hide player mesh from own view).
     - Look direction faces `(-sin(cameraYaw), sin(cameraPitch), -cos(cameraYaw))`, pitch range expanded to `[-0.65, +0.92]` so players can inspect tall `山門`, signage, and pitched roofs up close!
     - `WASD` / Lever moves relative to exact look yaw without auto-follow tug.
   - Add compact button `#btn-view` (`目線`) in bottom-right action cluster (`index.html:69–79`), wired in `hud.js` alongside `#btn-pose` with toast feedback (`目線カメラ（1人称）` / `通常カメラ（3人称）`).

---

## 5. Exact Module Interface Summary (Parallel Execution Contract)

| Owner | Files | Key Inputs / Exports |
| --- | --- | --- |
| **Data Pipeline** | `scripts/build_sano_data.py` | Reads `scripts/.cache/ortho18/*.jpg`, `osm_sano_full.json`, `scripts/research/pois_*.json`; emits updated `chunks_core.json`, `chunks_rest.json`, `sano_pois.json`, `meta.json`, `minimap.json` with calibrated heights, `roof`/`roofYaw`/`roofH`/`eave`/`roofHex`/`wallHex`/`rtProps`, `lanes`/`centerLine`/`parking[]`, and corridor-prioritized real shop POIs. |
| **Post-Process & Atmo** | `src/world/postProcess.js` (new), `src/world/atmosphere.js`, `src/world/terrain.js`, `src/main.js` | `createPostProcessPipeline(renderer, scene, camera, quality)` → `{ composer, setQuality(q), setSize(w, h, pr), update(nightMix), render() }`; `atmosphere.js` snaps `2048×2048 ±48m` follow shadow; `terrain.js` removes manual `<tonemapping_fragment>` & `<colorspace_fragment>`. |
| **City Geometry & Roads** | `src/world/cityManager.js`, `src/world/materials.js` | True gabled/hipped roofs w/ eaves + soffits + ridge caps, rooftop HVAC/penthouse/tank props, `bMesh.castShadow = true`, 14cm 3D curbs + L-gutters + tactile yellow braille blocks + multi-lane road markings + parking lots, dynamic `sano_pois.json` fascia + `袖看板` + noren/nobori renderer. |
| **Props & Botanical Life** | `src/world/propsAndLife.js` | Alpha-tested (`0.42`) crossed leaf-card trees w/ bent normals, wind sway, `customDepthMaterial`, `userData.skipGtao = true`, slotted iron tree grates, crosswalk stop lines (`停止線`), parked cars in `parking[]`. |
| **Camera & HUD** | `src/player/characterController.js`, `src/ui/hud.js`, `index.html`, `src/style.css` | Horizon-level GTA IV 3rd-person camera (`1.65m` lookAt, `+0.48m` shoulder offset) + `toggleFirstPersonView()` 1-tap `目線` button `#btn-view` + optional POI hover/proximity name toast. |
| **Landmarks** | `src/world/landmarks.js` | Enable `castShadow` / `receiveShadow` on architectural solids; align hero station / Daishi / City Hall / Shiroyama colors & signage with verified `pois_*.json`. |

# Real Sano Walk — 12-Archetype Vernacular Architecture 3D Geometry & Shader Overhaul Spec

**Author:** `survey-residential-types` (Lead Japanese Vernacular Architecture Engineer)  
**Target Files (Implementation Handoff — READ-ONLY during survey):**
- `src/world/cityManager.js` (`_buildMergedBuildingsGeometry`, `_buildChunkMeshes`, lines 728–1419)
- `src/world/materials.js` (`buildingMaterial.onBeforeCompile`, lines 1383–1758)
- `scripts/build_sano_data.py` (`classify` / enrichment loop, lines 683–720, 1840–2100)
- `scripts/research/photo_spec_*.json` (optional per-building/per-POI manual override files)

**Performance Invariant:** Strictly **`1` merged `bMesh` draw call per chunk** (zero extra `THREE.Mesh` instances, zero extra textures, zero extra chunk JSON fetches). All 12 archetypes share `this.materials.buildingMaterial`, differentiated via **one new float vertex attribute `aArchId` (`0.0..11.0`, +4 bytes/vert)** and an expanded **`aSurfType` (`0.0..10.0`)** role enum on the existing float attribute.

---

## 1. Root-Cause Diagnosis of Current Generic Look

Inspecting `src/world/materials.js` (lines 1511–1697), `src/world/cityManager.js` (lines 838–1383), and `scripts/build_sano_data.py` (lines 1860–2090) against the live **6,523-building** dataset (`chunks_core.json` + `chunks_rest.json`) reveals five exact bugs:

1. **Daytime glowing yellow shop rectangles everywhere:** `materials.js:1551` sets `isFirstFloorShop = (floorIdx < 0.5) && (styleId > 0.5) && (bHeight > 4.2)` on **every wall face of all 4 sides** (including alley backs!), and `materials.js:1598` adds `procGlow += shopLit * shopGroundMask * (0.14 + 0.88 * uNightMix)` — forcing a **14% self-lit yellow glow in broad daylight**.
2. **Side-street houses misclassified as `shophouse`:** `build_sano_data.py:2008` tags any building with `min_road_d < 15.0 and area > 75 and cz > -80` as `shophouse` (486 buildings!), wrapping pure residential homes with shopfronts.
3. **One uniform window grid on all 4,532 houses:** `materials.js:1546,1614–1616` renders the identical `colW = 2.85`, `winMarginX = 0.23`, `winBottom = 0.30`, `winTop = 0.77` grid on every floor and every facade, overlaid with precast office-slab joints (`panelJointX`, `corniceHighlight`, `slabShadow` at lines 1520–1528).
4. **Zero street-facing awareness:** `build_sano_data.py` computes `near_qx, near_qz` (`min_road_d`) for every building, but never exports `streetEdgeIdx` to chunk JSON — so there is no way to place balconies, `玄関庇`, `玄関ドア`, `看板建築` parapets, or 1F shopfronts exclusively on the road-facing facade.
5. **Missing 3D vernacular silhouettes:** Residential houses have zero cantilevered balconies (`ベランダ`), zero entrance canopies (`玄関庇`), zero storm-shutter boxes (`雨戸袋`), zero concrete block walls (`ブロック塀`), zero window rain hoods (`霧除け庇`), and zero raised flat `看板建築` front parapets.

### Current Dataset Baseline (`chunks_core.json` + `chunks_rest.json`, N = 6,523)

| Field | Current Distribution |
|---|---|
| `style` | `residential`: 4,532 (69.5%), `canopy`: 1,265 (19.4%), `shophouse`: 486 (7.5%), `commercial`: 108 (1.7%), `office`: 104 (1.6%), `temple`: 12, `station`: 7, `cultural_retail`: 6, `hotel`: 2, `civic_modern`: 1 |
| `roof` | `gabled`: 2,549, `hipped`: 2,280, `canopy`: 1,264, `flat`: 270, `shed`: 150, `temple`: 10 |
| `levels` | `1F`: 2,375, `2F`: 3,932, `3F`: 164, `4F`: 27, `5F`: 15, `6F`: 8, `7F`: 2 |
| `area` (m²) | p10: `12.5`, p25: `26.4`, p50: `71.5`, p75: `112.1`, p90: `162.7`, p95: `222.2`, p99: `550.4` |
| `roofVar` | p10: `0.093`, p25: `0.162`, p50: `0.232`, p75: `0.295`, p90: `0.344`, p95: `0.374` |
| Residential `ortho18` roof color signals (N = 4,532) | Blue glazed `青瓦` (`b - r > 0.055 && lum < 0.55`): **517**, Terracotta/brown (`r - b > 0.055 && lum < 0.55`): **455**, Dark `いぶし瓦`/slate (`lum < 0.34`): **552**, Bright metal/light slate (`lum > 0.56`): **336** |

---

## 2. Photo Survey Evidence Log (21 Real Sano Street Photos Inspected)

All photos inspected directly from `/home/antigravity/sano-walk/scripts/.cache/townphoto/`:

| Page / District | Photos Viewed | Key Real Vernacular Features Observed |
|---|---|---|
| **sano1** (佐野市駅・七軒町) | `t05110.jpg` | Foreground rusted ribbed `トタン` `看板建築` (小手森書店) w/ white canvas awning over wood glass door; adjacent white vertical ribbed metal 2F over cream mortar 1F; distant beige `寄棟` hipped house w/ pale blue/white `ブロック塀` + dark corrugated metal garage/shed. |
| **sano2** (大祝町通り～金屋仲町) | `t05202.jpg`, `t05210.jpg` | Dark timber `町家` w/ deep tiled `下屋庇` & vertical `格子戸`; blue-green corrugated shop eaves; iconic grey ribbed `トタン` `看板建築` w/ stained parapet top, brown mosaic tile 1F wainscot, striped awning & 2F iron flowerbox rail; distance modern 2-tone cream/charcoal siding houses & tan `ブロック塀` + brown polycarbonate carport. |
| **sano4** (天明町・中橋付近) | `t05402.jpg`, `t05412.jpg` | White-plastered temple `築地塀` w/ grey `いぶし瓦` cap & soaring swept `入母屋` roof; **十三屋** corner 2F dark-timber house w/ louvered `雨戸袋` & wraparound cream 1F fascia awning; foreground brown vertical `角波板` gable shed; distant white 3–4F RC box. |
| **sano6** (大正通り・二条通り) | `t05602.jpg`, `t05611.jpg` | Dusty-pink/rose **4F tiled `雑居ビル`** (`KAIRIN予備校`) w/ dark recessed windows & rooftop HVAC; salmon-terracotta **2F ALC panel** shop w/ slatted roller shutter & red awning; narrow `路地` w/ weathered grey mortar 2F house, recessed dark vertical-bar balcony, `暖簾`, AC outdoor unit, white 2F RC apartment w/ continuous recessed corridor & projecting **window rain hoods (`霧除け庇`)**, low concrete wall + hedge. |
| **sano7** (駅前通り・ギオン通り) | `t05704.jpg`, `t05713.jpg` | Ochre-tan mortar 2F (`魚菜`) w/ dark charcoal `腰壁`, **vertical slatted wood `面格子` screens** over 1F/2F windows & bamboo-screened AC unit; rusted vertical `トタン` ramen shop w/ corrugated eave; white horizontal lap-siding corner shop (`岩上果実`) w/ green canvas awning; cream 2F house w/ recessed balcony + slatted rail; 3F white box w/ protruding dark-brown concrete balconies. |
| **sano9** (あいさつ通り・三日月通り) | `t05901.jpg`, `t05904.jpg`, `t05906.jpg` | **群馬銀行** textbook `rc_bank_civic` (warm beige precast vertical piers, rhythmic tall recessed glass bays, cream projecting cornice parapet); distant pale-grey **5F `マンション`** w/ open stacked exterior stairwell & tubular rooftop rail; corner cream 1F retail box w/ large window showing **white interior curtains** (NOT glowing yellow!); stepped grey mortar 2F side wall joined to corrugated-metal gable. |
| **sano10** (ギオン小路・殿町通り・万町) | `t051003.jpg`, `t051011.jpg` | Modern **2-tone siding 3F house** (ochre brick-tile 1F, forest-green horizontal siding 2F, butter-yellow 3F gable attic); dusty-pink RC corner box; small dark-tiled shrine w/ stone torii; **iconic 殿町通り `看板建築` row**: charcoal flat parapet w/ closed grey shutters & 2F ribbon window, **burgundy horizontal ribbed metal `看板建築`**, light-grey stucco `看板建築`, distant terracotta brick-tiled 3F slim `雑居ビル`; opposite side white siding modern houses w/ small 2F balconies, BS dishes & gas meters. |
| **sano11** (本町・日光例幣使街道) | `t051101.jpg`, `t051106.jpg`, `t051112.jpg` | **大坂屋** black timber `町家` w/ heavy curved `いぶし瓦` `下屋庇` & dark `格子戸`; modern crisp white **足利銀行** cubic box; white-plaster **2F `土蔵`/`見世蔵`** w/ small barred `土蔵窓` & weathered horizontal clapboard (`下見板張り`) `看板建築` parapet; **亀田商店** wide dark-brown `看板建築` w/ full-width 2F black vertical `格子` & closed 1F grey shutters; **渡邊硝子店** mortar `看板建築` w/ 2F sliding sash; terracotta 4F `雑居ビル`. |
| **sano12** (大町・秋山川の大橋) | `t051202.jpg`, `t051206.jpg`, `t051210.jpg`, `t051216.jpg` | Red brick-tiled 2F shop (**チェリー**) w/ green-striped curved awning; dark-brown 6F tiled `マンション`; **old dark-timber house w/ glossy dark-blue `青瓦` & tiled `下屋庇`** right next to stone-tile `看板建築` & **5–6F dark terracotta `雑居ビル`**; civic/school wing (`認定こども園`) w/ external open steel staircase, wide flat white canopy & vertical timber louver screen; suburban brown metal shed, grey hipped kawara houses, white cubic flat house, and beige hipped house w/ 2F wraparound balcony. |

---

## 3. Vertex Attribute & `aSurfType` Contract (Single Draw Call)

### Attributes on `bGeom` (`THREE.BufferGeometry`)

| Attribute | Type | Change | Semantics |
|---|---|---|---|
| `position` | `vec3` | unchanged | World position (m) |
| `normal` | `vec3` | unchanged | Face normal (world) |
| `color` | `vec3` | unchanged | Per-vertex/face base albedo (`wallHex`, `roofHex`, trim, door, awning, block wall, etc.) with baked sun/AO bounce |
| `aWallUv` | `vec2` | unchanged | `u` = meters along edge (or ridge), `v` = meters height from `b.y - 0.35` (or downhill slope distance). `u >= 100.0` encodes HVAC louver grille when `aSurfType == 4.0`. |
| `aBldgMeta` | `vec4` | unchanged | `(legacyStyleId, bHeight, bakedAo, buildingSeed)` — kept intact for full backward compatibility |
| `aSurfType` | `float` | extended | Surface role enum **`0.0 .. 10.0`** (table below) |
| **`aArchId`** | **`float`** | **NEW (+4 B/v)** | Integer archetype ID **`0.0 .. 11.0`** (`floor(vArchId + 0.5)` in fragment shader) |

### Extended `aSurfType` Enum

| Value | Role | Shader Behavior |
|---:|---|---|
| `0.0` | **Side / Rear Exterior Wall** | Archetype wall cladding + quiet windows (`引き違い窓`, `雨戸袋`, `面格子`, small high bath/toilet transoms). **NEVER** renders 1F shopfronts or bright glowing shop bays. |
| `1.0` | **Kawara Clay Tile Roof (`瓦屋根`)** | 0.30 m sinusoidal rib + 0.32 m row step overlap normal relief; `roughness = 0.52` (glazed `青瓦` `0.28` when `b - r > 0.055`, matte `いぶし瓦` `0.62` otherwise). |
| `2.0` | **Standing-Seam / Corrugated Metal Roof** | Vertical ribbed `ガルバリウム` / `トタン` seam normal relief, `metalness = 0.48`, `roughness = 0.40`. |
| `3.0` | **Flat Concrete / Waterproof Membrane** | 3.8 m expansion-joint grid + gravel/weathering grain, `roughness = 0.86`. |
| `4.0` | **Solid Architectural Trim** | Soffits, ridge caps (`棟瓦`), `うだつ`, parapet coping, `霧除け庇`, rooftop HVAC/penthouse/water tank, `雨戸袋` backing, porch columns. `u >= 100.0` adds horizontal HVAC louver slats. |
| `5.0` | **Primary Street-Facing Wall (`streetEdge`)** | Same archetype cladding as `0.0`, **PLUS** enables street-facing 1F features: `玄関ドア` (houses `0,1`), shopfront / shutter / glass entry (`2,3,4,5,6,7`), wide automatic doors (`7`), bank lobby glazing (`6`). |
| `6.0` | **Balcony / Fence / Block Wall (`手すり・ブロック塀`)** | Procedural patterns packed by `vWallUv.x` offset: `0..99` = concrete block wall (`ブロック塀`, 40×20 cm JIS running-bond mortar grid + cap shadow); `100..199` = vertical aluminum baluster railing (`alpha`/dark backing or solid slate); `200..299` = frosted translucent neighbor partition (`隔て板`). |
| `7.0` | **Wood Lattice / Storm Shutter (`格子・雨戸袋`)** | Fine dark vertical timber slats (pitch `0.075 m` for `格子`, `0.045 m` horizontal louver for `雨戸袋`), matte dark wood `roughness = 0.78`. |
| `8.0` | **Metal Roller Shutter / Ribbed `トタン` Wall** | `u < 100.0` = horizontal slatted steel roller shutter (`シャッター`, pitch `0.065 m`, metallic `0.52`, `roughness = 0.44`); `u >= 100.0` = vertical ribbed `角波板`/`トタン` wall cladding (pitch `0.11 m` wave normal relief, subtle rust streaks at top/bottom). |
| `9.0` | **Fabric Awning (`テント庇`)** | Matte canvas (`roughness = 0.90`, `metalness = 0.0`). Optional crisp retro stripes keyed by `bSeed` (`fract(bSeed * 17.3) > 0.45`: alternating base color + cream `#f2eee4`, width `0.24 m`). |
| `10.0` | **3D Door / Recessed Glazing Accent** | Solid `玄関ドア` panel (wood grain planks or dark anodized steel, slim vertical handle + peephole + glass slit) when `u < 100.0`; recessed dark reflective pane when `u >= 100.0`. |

---

## 4. Exact Street-Edge Selection & Ground-Truth Helper

Every building with `pts` needs **one** primary street-facing edge index `streetEdgeIdx` (and optional `secondaryEdgeIdx` for corner buildings within `10 m` of two roads — e.g., `十三屋`, `三日月通り` corner):

- **In `build_sano_data.py`:** `near_qx, near_qz` is already computed per building (line 2096). Select edge `i` minimizing Euclidean distance from segment midpoint `((p0+p1)*0.5)` to `(near_qx, near_qz)`, favoring edges with `segLen >= 3.2 m` (penalty `+4.0 m` if `< 3.2 m` so tiny chamfer corners are never picked as the front door wall!). Emit **`"frontEdge": i`** and **`"archId": arch_id`** in `b_entry`.
- **Fallback in `cityManager.js` (if `b.frontEdge` is absent):** Pick the longest edge facing roughly south (`nz > 0.25`, typical Japanese solar-facing `ベランダ` orientation!) or simply the longest edge `segLen`.
- **Canonical local coordinate frame for appendages on edge `i`:**
  - `tx = (p1[0]-p0[0])/segLen`, `tz = (p1[1]-p0[1])/segLen` (along wall)
  - `nx, nz` = outward unit normal (`edgeNormals[i]`)
  - `midX = (p0[0]+p1[0])*0.5`, `midZ = (p0[1]+p1[1])*0.5`
  - **Rule:** Clamp appendage width to `<= segLen - 0.6 m` and skip appendages on tiny segments (`segLen < 3.4 m`). Push appendages outward by `>= 0.02 m` (never coplanar -> zero Z-fighting!).
- **Collision invariant:** Keep `outColliders` unchanged (derived from `pts`); thin `0.15–0.95 m` upper-floor appendages (`>= 2.6 m` above `b.y`) never block the player capsule. For ground-level `ブロック塀` (`1.1 m` tall), inset inside the building setback or place strictly along non-sidewalk road edge / side property return with `0.16 m` thickness, OR skip when `min_road_d < 2.2 m` so narrow alleys stay cleanly walkable!

---

## 5. Complete 12-Archetype Geometry & Shader Specification

> **Common Rule for ALL Nighttime Windows:** Remove the daytime `0.14` emissive glow on 1F shopfronts completely! Use `uNightMix` (`0.0` day → `1.0` night) smoothly: `dayGlow = 0.0` for all residential archetypes (`0, 1, 8, 9, 10, 11`), `0.02` max for subtle interior showcase warmth on true commercial POIs only (`2, 3, 4, 5, 7`).

---

### Archetype `0`: `siding_house_modern` — 現代窯業系サイディング戸建
*Target share: ~40% of Sano (~2,600 buildings; dominates residential blocks & side streets)*  
*Photo refs: `t05210.jpg` (distance 2-tone cream/charcoal), `t05713.jpg` (white lap-siding gable w/ balcony), `t051003.jpg` (2-tone green/ochre), `t051011.jpg` (right-side white siding houses).*

- **Color Palette:**
  - Single-tone (`60%`): cream `#e8e3d9`, warm ivory `#ede8de`, light greige `#d6d0c6`, slate blue-grey `#6c7886`, dark charcoal `#3e4248`, sage `#9ea89b`, pale beige `#dccfb9`.
  - Two-tone (`40%`, `fract(seed*17.1) > 0.60`): 1F band (`vM < 3.15`) darker/brick-warm (`#8c7a69`, `#4d5259`, `#b89f82`, `#526056`) and 2F lighter (`#ebe6dc`, `#e3ded4`, `#dce0e2`, `#e8dfcb`), separated by a crisp `0.12 m` mid-band horizontal water-table trim (`胴差`).
  - Roofs: `gabled` or `hipped` dark Galvalume/color-best slate (`#383d44`, `#2d343d`, `#44403c`, `#2d404c`) or ortho-sampled `roofHex`.
  - Doors: walnut `#5a3926`, espresso `#3b271c`, matte charcoal `#2b2e33`, warm cedar `#7a4c2e`.
- **Merged 3D Appendages (in `_buildMergedBuildingsGeometry`, street edge `frontEdge`):**
  1. **2F Cantilevered Balcony (`ベランダ`)** *(when `levels >= 2 && segLen >= 4.4`)*:
     - Width: `min(segLen - 0.9, 2.8 + fract(seed*9.3)*1.4)` m (`2.8–4.2 m`).
     - Depth: `0.90 m` outward from wall; floor slab `y = b.y + 3.05..3.25` (thick `0.20 m`, `aSurfType=4.0`).
     - Solid/opaque siding parapet knee-wall OR slatted rail `y = b.y + 3.25..4.25` (`1.00 m` tall, `0.14 m` thick, `aSurfType=6.0`, top coping cap `0.06 m`). Match 2F wall color (80%) or dark aluminum baluster panel (20%, `uOff=100.0`).
     - Optional centered aluminum patio door recess panel behind balcony (`aSurfType=10.0`, `uOff=100.0`, `1.6×2.0 m`).
  2. **1F Front Entrance Porch Canopy (`玄関庇`) + Front Door (`玄関ドア`)** *(when `segLen >= 3.8`)*:
     - Offset horizontally off-center (`±0.22 * segLen`, opposite window cluster!).
     - Canopy slab: `1.55 m` wide × `0.88 m` deep × `0.10 m` thick at `y = b.y + 2.38 m` (dark aluminum `#333840` or matching roof fascia, `aSurfType=4.0`), plus subtle slim side support wing/bracket if `h >= 5.5`.
     - Recessed/proud 3D front door box: `0.98 m` wide × `2.18 m` tall × `0.08 m` deep (`aSurfType=10.0`, wood/metal door color).
  3. **Concrete Block Wall / Low Fence (`ブロック塀`)** *(when `min_road_d >= 2.2` and `segLen >= 5.0` and `fract(seed*23.7) > 0.30`)*:
     - Placed `0.55–0.85 m` in front of wall (leaves narrow setback strip), height `1.10 m`, thickness `0.16 m`, leaving a **`1.55 m` opening gap** aligned with the front door `玄関`!
     - `aSurfType=6.0` (`uOff=0.0`, JIS 40×20 cm grey concrete block `#b3b0a8` with mortar joints + dark cap rail).
  4. **Side-wall AC condenser (`室外機`)** *(existing logic retained)* + optional small downspout corner bar (`雨樋`).
- **GLSL Facade Shader (`aArchId == 0`):**
  - **Cladding:** Horizontal ceramic siding boards (course height **`0.38 m`**, fine subtle bevel shadow `mix(0.93, 1.0, smoothstep(0.0, 0.12, fract(vM / 0.38)))` + staggered vertical board joints every `3.0 m`). **DISABLE** the precast concrete `corniceHighlight`/`slabShadow` lines!
  - **Windows (NO shopfronts! ZERO `procGlow` in daytime!):**
    - Asymmetric per-bay rhythm driven by `hashCell(vec2(colIdx, floorIdx + seedIdx))`:
      - ~28% solid blank wall (side walls `45%` blank — authentic privacy facing neighbor houses!).
      - ~45% standard sliding `引き違い窓` (`1.6×1.1 m` with dark/silver/bronze aluminum sash, center vertical bar, horizontal sill + drip stain).
      - ~15% tall patio sliding door (on 2F behind balcony or 1F living room).
      - ~12% small high bathroom/stairs square transom (`0.65×0.55 m` frosted glass).
    - **Interior:** Soft **white lace curtain** (`レースカーテン`, subtle vertical pleated wave `0.86 + 0.14*sin(innerU*38.0)`, `#dfe4e8` blending `55%` over dark room `#141920`) on ~65% of residential windows; dark cool interior + crisp sky Fresnel reflection on ~35%.
    - **Night lighting:** Sparse warm interior (`2700K–3200K`) only when `isLit > 0.62` (roughly 35% of rooms lit at night) multiplied strictly by `uNightMix`.

---

### Archetype `1`: `japanese_hipped_house` — 和風寄棟・切妻瓦屋根住宅
*Target share: ~21% of Sano (~1,360 buildings; older neighborhoods, 天明町, 大町, around temples)*  
*Photo refs: `t05202.jpg` (dark timber + deep tiled eave), `t05110.jpg` (beige hipped house + block wall), `t051206.jpg` (glossy dark-blue `青瓦` house!), `t051106.jpg` (terracotta hipped house).*

- **Color Palette:**
  - Walls: warm cream plaster/sand-stucco `砂壁` (`#e4dac6`, `#d9cfb8`, `#cfc3ab`), dark aged cedar lower clapboard `腰壁` (`#4b3a2e`, `#3e332b` on `vM < 1.35` when `fract(seed*13.1) > 0.45`).
  - Roofs: **Respect `ortho18` `roofHex`**! Preserve real `いぶし瓦` silver-charcoal (`#3d4147`), **glazed blue `青瓦`** (`#25486e` — boost specular/lower roughness `0.28` when `b - r > 0.055`), and **terracotta/brown `赤瓦`** (`#6e3d2d`).
  - Wood trim/shutter boxes: aged dark brown `#403025`, dark bronze aluminum `#3a322d`.
- **Merged 3D Appendages:**
  1. **Deep Kawara Eaves (`0.62–0.78 m`):** Override `eave = max(0.62, b.eave)` with darkened wood soffit (`0.40×` AO) + thicker `0.18 m` fascia.
  2. **1F `縁側` / Projecting `下屋庇` Tiled Skirt Canopy** *(on `frontEdge`, `segLen >= 4.5`)*:
     - Sloped `0.78 m`-deep clay-tiled skirt roof (`aSurfType=1.0`, slope drop `0.32 m`) spanning `75%` of front edge at `y = b.y + 2.75 m`, dark soffit underneath (`aSurfType=4.0`).
  3. **3D `雨戸袋` (Storm-Shutter Storage Boxes)** *(on `frontEdge` and long side edges, up to 2 per floor)*:
     - Slim projecting box flanking window bays: `0.42 m` wide × `1.22 m` tall × `0.14 m` deep (`aSurfType=7.0`, dark bronze/brown horizontal louver).
  4. **1F Wooden Sliding `玄関` Door + Low `ブロック塀` / Stone Coping Wall** *(1.10 m tall, `aSurfType=6.0`, pale plaster `#d8d2c5` or grey block, gap at entry)*.
- **GLSL Facade Shader (`aArchId == 1`):**
  - **Cladding:** Soft rough lime-mortar/sand-plaster grain (`uFacadeNor` × `0.62`), dark timber corner/mid structural posts (`柱` every `3.6 m`, `0.11 m` wide, optional on `fract(seed*11.3) > 0.40`), optional `腰壁` timber horizontal clapboard (`vM < 1.35`).
  - **Windows:** Wide **1F `縁側` sliding glass bays** (`2.2 m` wide on front edge below `下屋庇`, showing subtle dark timber shoji grid `#c8bfaa` behind glass at 35% opacity!) and **2F bronze-aluminum sliding `引き違い窓`** with dark brown sash + white lace/shoji glow at night. **ZERO** glowing yellow shopfronts!

---

### Archetype `2`: `showa_mortar_shophouse` — 昭和モルタル町家・店舗併用住宅
*Target share: ~4.5% of Sano (~290 buildings; secondary shopping streets, alleys)*  
*Photo refs: `t05611.jpg` (left grey mortar 2F w/ recessed balcony + green awning + `暖簾`), `t05704.jpg` (ochre `魚菜` w/ `腰壁` & vertical `面格子`), `t05906.jpg` (left stepped grey mortar side wall), `t051202.jpg` (brick-accent shop w/ green-striped curved awning).*

- **Color Palette:**
  - Walls: weathered grey mortar `#b5b2a8`, warm ochre-tan `#c9b389`, faded cream `#dbd4c4`, pale mint `#c4d0c7`, dusty beige `#cabca8`.
  - Awnings: forest green `#1f5a3e`, burgundy `#7a2220`, navy `#1e375a`, faded ochre `#a86e28`, classic cream/red stripe.
  - Shutters: weathered light-grey `#8b9094` or faded beige `#9e988c`.
- **Merged 3D Appendages:**
  1. **1F Angled Fabric Awning (`テント庇`)** *(on `frontEdge` when `segLen >= 3.6`)*:
     - Sloped canvas canopy: width `segLen - 0.35 m`, projection `1.05 m`, top edge `y = b.y + 2.85 m`, front edge `y = b.y + 2.38 m` + `0.18 m` vertical front valance skirt (`aSurfType=9.0`).
  2. **Side-Mounted AC Condenser (`室外機`) + Small Gas Meter Box**:
     - Placed near corner of `frontEdge` or side wall at `y = b.y + 0.35 m` (`0.78×0.58×0.30 m` louvered `aSurfType=4.0` + small grey meter box `0.24×0.36×0.14 m`).
  3. **2F Projecting Shallow Metal Railing / Flowerbox Guardrail** *(optional on `fract(seed*15.7) > 0.45`, matching `t05210.jpg`/`t05611.jpg`)*:
     - `0.35 m` deep × `0.85 m` tall bar rail across front 2F window (`aSurfType=6.0`, `uOff=100.0`).
- **GLSL Facade Shader (`aArchId == 2`):**
  - **Cladding:** Weathered sprayed mortar (`リシン`/`スタッコ`), subtle vertical rain-streak weathering descending from eaves/window sills (`smoothstep` darkening `0.84..1.0`).
  - **1F (`frontEdge` `aSurfType=5.0` ONLY!):**
    - ~65% **realistic aluminum-framed sliding glass shopfront**: dark/bronze aluminum grid mullions, subtle interior shelving silhouettes, sky diagonal reflection — **NO 14% daytime yellow glow** (`procGlow` scaled by `uNightMix` only, warm `0.85` at night!).
    - ~35% **closed weathered grey slatted steel shutter (`シャッター`)**: crisp horizontal slats (`sin(vM * 65.0)`), dark recessed bottom rail, subtle faded grime at ground contact!
  - **1F (side/rear walls `aSurfType=0.0`):** Solid mortar wall w/ small high window & pipes — NO shopfront!
  - **2F Windows:** Sliding aluminum sash windows with **vertical security bars (`面格子`)** overlaid across bathroom/corridor/side bays (`step(0.5, fract(innerU * 7.0))` thin dark vertical strips when `roomHash > 0.52`).

---

### Archetype `3`: `kanban_kenchiku` — 看板建築・フラット看板壁商店
*Target share: ~3.2% of Sano (~210 buildings; iconic Tochigi/Kanto commercial corridors: 殿町通り, 大祝町通り, 例幣使街道, ギオン通り, 駅前通り)*  
*Photo refs: `t05210.jpg` (grey ribbed `トタン` flat facade + striped awning), `t05110.jpg` (rusted `トタン` 小手森書店), `t051011.jpg` (full row: charcoal, burgundy horizontal metal, grey stucco!), `t051112.jpg` (`亀田商店` dark brown parapet + black `格子` + `渡邊硝子店` concrete mortar).*

- **Color Palette:**
  - Front parapet cladding: **verdigris/copper-green `トタン`** `#5f7d72`, weathered zinc grey `#8e9396`, **burgundy/maroon ribbed metal** `#6c3b3d`, charcoal matte `#3c3f44`, cream retro mosaic tile `#ded7c7`, pale blue-green `#8da39e`.
  - Rear body walls: plain mortar `#b8b2a6` or weathered corrugated `トタン` `#7f8280`.
- **Merged 3D Appendages (THE SIGNATURE SILHOUETTE!):**
  1. **3D Raised Flat Front Parapet Facade Wall (`看板壁`)** *(STRICTLY on `frontEdge` only!)*:
     - Height: **`+0.95 m .. +1.55 m` taller** than `topY` (`extraH = 0.95 + fract(seed*11.9)*0.60`), thickness **`0.24 m`** projecting `0.06 m` proud of the street wall for crisp edge reveal shadow!
     - Cladding: `aSurfType=8.0` (`uOff=100.0` vertical ribbed `トタン` or horizontal fluted metal depending on seed) OR mosaic tile `0.0` (`aArchId=3.0`), capped by a crisp dark-metal coping flashing (`0.08 m` tall, `aSurfType=4.0`).
     - **Behind the parapet:** Retain the real **pitched gabled roof** (`gabled` running perpendicular or parallel to street, hidden from head-on street view and peeking over the side in 3/4 view — exact match to `t051011.jpg` & `t05906.jpg`!).
  2. **1F Signboard Fascia Band / Projecting `看板庇`** (`0.55 m` deep × `0.70 m` tall flat awning overhang across front edge at `y = b.y + 2.65..3.35 m`, `aSurfType=4.0` or `9.0` striped fabric tent!).
  3. **Optional 2F Black Vertical `格子` Screen** *(on 30% of wide `kanban_kenchiku`, inspired by `亀田商店` `t051112.jpg`)*: flat `0.10 m`-proud vertical timber screen panel across 2F windows (`aSurfType=7.0`).
- **GLSL Facade Shader (`aArchId == 3`):**
  - **Raised parapet & `frontEdge`:** Vertical fluted/ribbed copper-green/grey/burgundy `トタン` (`0.11 m` rib pitch normal relief + dark rust/rain streaks cascading down from parapet coping!), OR retro 5×10 cm mosaic ceramic tile grid.
  - **1F (`frontEdge`):** 55% dark wood/aluminum sliding glass shopfront (NO daytime yellow glow!), 45% closed slatted steel `シャッター` (matches real `t051011.jpg` & `t051112.jpg`).
  - **2F:** Wide centered horizontal **3- or 4-pane aluminum ribbon window** (`t051011.jpg`) with subtle dark curtains/blinds.

---

### Archetype `4`: `kura_machiya` — 黒漆喰・白漆喰 見世蔵・土蔵
*Target share: ~0.9% of Sano (~60 buildings; 例幣使街道, 本町, 大祝町通り, around 惣宗寺/万町)*  
*Photo refs: `t051101.jpg` (`大坂屋` black timber & thick `いぶし瓦` `下屋庇`), `t051106.jpg` (white-plaster 2F `土蔵` w/ small barred `土蔵窓` & clapboard front), `t051210.jpg` (white-plaster + black `下見板張り` lower wall), `t05202.jpg` (dark timber `町家`).*

- **Color Palette:**
  - Classic pair: **白漆喰 white lime plaster** `#ede8dd` + dark cedar/black `下見板張り` wainscot `#2a2623` (`60%`), OR **黒漆喰 black plaster** `#25272a` (`40%`).
  - Roofs: heavy silver-black **`いぶし瓦`** (`#34383e`), ridge cap darker `#23262b`.
- **Merged 3D Appendages:**
  1. **Heavy `棟瓦` Multi-Course Ridge Beam:** Oversized `0.36 m` wide × `0.34 m` tall (`aSurfType=4.0`) + end finials (`鬼瓦` `0.30×0.42×0.32 m`).
  2. **`うだつ` (Firebreak Side Wing Walls):** On both ends of `frontEdge` (when `segLen >= 5.0`), projecting `0.32 m` wide × `0.55 m` deep × `eave+0.65 m` tall plaster wing walls with small tiled cap (`aSurfType=4.0`).
  3. **1F Projecting Tiled `下屋庇` Eave:** `0.95 m` deep sloped clay-tiled lower canopy spanning `100%` of `frontEdge` at `y = b.y + 2.85 m` (slope drop `0.38 m`, `aSurfType=1.0`, exposed dark rafter underside `0.40×` AO).
  4. **1F Wooden `格子` Lattice Panel** flanking entrance (`aSurfType=7.0`, proud `0.08 m`).
- **GLSL Facade Shader (`aArchId == 4`):**
  - **Cladding:** Smooth chalky lime plaster (`roughness = 0.88`, minimal micro-grain) over heavy dark horizontal clapboard/black plaster `腰壁` (`vM < 1.35`).
  - **2F Windows:** **Small deep-set `土蔵窓` (`0.78×0.92 m`, wide spacing `colW = 3.8 m`)** with massive dark stepped plaster reveal shadow (`outerReveal` × `0.28`!) and vertical iron/black-wood bars — **NO modern wide silver aluminum sashes!**
  - **1F (`frontEdge`):** Dark wood-framed sliding `格子戸` lattice glass doors, subtle warm paper-lantern bounce at night only (`uNightMix`).

---

### Archetype `5`: `tile_zakkyo_commercial` — 2〜4階建 タイル張り商業・雑居ビル
*Target share: ~2.1% of Sano (~140 buildings; 駅前通り, ギオン通り, 大正通り, 本町 intersections)*  
*Photo refs: `t05602.jpg` (`KAIRIN予備校` dusty-pink/rose 4F tiled building, terracotta-salmon 2F ALC), `t051112.jpg` (distant reddish-brown 4F brick-tile), `t051206.jpg` (5–6F dark terracotta brick-tile), `t051202.jpg` (red brick 2F).*

- **Color Palette (directly echoing real Sano photos!):**
  - Warm brown ceramic tile `#7c5a49`, **dusty rose/pink tile** `#b8848c`, **terracotta brick tile** `#8c4738`, ochre-tan tile `#bda17a`, ivory micro-tile `#ded8cc`, slate grey tile `#8d9399`.
  - Window frames: dark bronze `#2e2622` or dark charcoal `#282c32`.
- **Merged 3D Appendages:**
  1. **3D Projecting Concrete Balconies / AC Ledges** *(upper floors `2F..top` on `frontEdge`, when `levels >= 3 && segLen >= 6.0`)*:
     - Depth `0.68 m`, slab `0.18 m` + opaque tiled/concrete parapet `0.95 m` (`aSurfType=6.0`, `uOff=100.0` for slatted railings on 50% of buildings).
  2. **External Side Steel Staircase (`外階段`)** *(on side edge `i != frontEdge` when `levels >= 3 && segLen >= 6.5 && fract(seed*19.1) > 0.50`)*:
     - Simplified merged steel-cage landing boxes + diagonal stringer flights + open tubular rails (`aSurfType=4.0` & `6.0`, dark steel `#3a4046`, total ~48 tris).
  3. **Rooftop Safety Railing + HVAC/Water Tank (`高架水槽`)**:
     - Existing `_synthesizeRooftopProps` (`penthouse`, louvered `hvac`, ivory cylindrical FRP `tank`) PLUS crisp perimeter parapet coping (`0.55 m` tall).
- **GLSL Facade Shader (`aArchId == 5`):**
  - **Cladding:** Crisp **45×95 mm (`二丁掛`) running-bond ceramic tile mortar grid** (tile height `0.068 m`, staggered width `0.24 m`, grout lines darkened `0.78×`, subtle per-tile chroma jitter ±6%).
  - **1F (`frontEdge`):** Glass tenant lobby & narrow side stairwell/elevator entrance door (`aluminum frame + dark vestibule`, subtle interior fluorescent light at night only).
  - **Upper floors:** Rhythmic `2.4 m`-bay square/rectangular dark-framed aluminum windows with horizontal venetian blinds (matching `t05602.jpg` & `t051206.jpg`).

---

### Archetype `6`: `rc_bank_civic` — 銀行・信金・医院・事務所RCビル
*Target share: ~0.9% of Sano (~60 buildings; `群馬銀行`, `足利銀行`, `佐野信用金庫`, clinics, NTT, offices)*  
*Photo refs: `t05901.jpg` (**群馬銀行** warm beige precast vertical piers + tall tinted bays + cream cornice!), `t051101.jpg` (**足利銀行** crisp white cubic bank), `t05412.jpg` (white 3–4F RC box).*

- **Color Palette:**
  - Warm sandstone/beige precast `#c9b39d`, crisp architectural white `#e6e8ea`, pale limestone `#d8d3c8`, cool concrete grey `#b6bcc2`.
  - Tinted curtain-wall glass: blue-green low-E `#2d4452`, dark smoke `#252c33`.
- **Merged 3D Appendages:**
  1. **Crisp Projecting Cornice Parapet Band (`軒蛇腹`)**: `0.22 m` proud × `0.65 m` tall top crown around all roof edges (`aSurfType=4.0`, light limestone/cream).
  2. **Tall Vertical Precast Stone Piers (`付け柱`)** *(on `frontEdge`, spaced every `3.4–4.2 m` when `segLen >= 7.0`)*: `0.34 m` wide × `0.26 m` deep full-height vertical pilasters (`aSurfType=4.0`).
  3. **Projecting Entrance Canopy (`車寄せ庇`)** over 1F lobby (`3.2 m` wide × `1.35 m` deep × `0.22 m` thick at `y = b.y + 3.25 m`).
  4. **Rooftop `塔屋` (Elevator Penthouse)** — always synthesized when `area >= 90 m²`.
- **GLSL Facade Shader (`aArchId == 6`):**
  - **Cladding:** Smooth honed stone/precast panel seams (`1.2×1.8 m` grid, faint joint lines `0.90×`, crisp matte `roughness = 0.72`).
  - **Fenestration:** **Tall rhythmic tinted glass bays** (`winMarginX = 0.12`, `winBottom = 0.16`, `winTop = 0.86`, crisp anodized dark-bronze mullions, high specular Fresnel sky reflection `roughness = 0.08`, cool office fluorescent glow strictly gated by `uNightMix`).

---

### Archetype `7`: `roadside_retail_box` — コンビニ・ドラッグストア・ロードサイド店舗
*Target share: ~1.1% of Sano (~70 buildings; `セブン-イレブン`, `カワチ薬品`, `ツルハ`, corner retail shops)*  
*Photo refs: `t05906.jpg` (corner cream 1F retail box w/ large window & white curtains!), `t05602.jpg` (right-side ALC panel shop).*

- **Color Palette:**
  - Crisp white **ALC vertical panels** `#e9ecee`, warm off-white `#e6e2d8`, pale cool grey `#d4d8dc`.
  - Colored fascia accent stripe: derived from POI `sign_bg_hex` if linked, else neutral corporate slate `#354352` / muted burgundy `#7a2926` / forest `#1c543c`.
- **Merged 3D Appendages:**
  1. **Flat Metal Overhang Entrance Canopy (`軒庇`)**: Full-width or entrance-span `1.20 m` deep × `0.18 m` thick thin flat steel canopy at `y = b.y + 3.05 m` (`aSurfType=4.0`, crisp edge).
  2. **Tall Top Fascia Sign Parapet Band** (`0.85 m` tall band along `frontEdge` top, `aSurfType=4.0`).
  3. **Rooftop Boxy Packaged HVAC Units** (`1–3` units scaled by `area`).
- **GLSL Facade Shader (`aArchId == 7`):**
  - **Cladding:** Crisp **vertical `0.60 m`-wide ALC panel seams** (`smoothstep(0.0, 0.025, fract(uM / 0.60))`, subtle horizontal band joints every `3.6 m`).
  - **1F (`frontEdge`):** Wide full-height **plate-glass storefront + center automatic double sliding door** (`0.72` height ratio, crisp stainless handle bars, **subtle white curtain / bright neat retail shelf silhouette**, daytime sky reflection — clean bright cool daylight interior only, never saturated yellow!).
  - **Side/rear walls (`aSurfType=0.0`):** Blank ALC panel walls (authentic convenience/drugstore side/back!).

---

### Archetype `8`: `apartment_manshon` — 2〜5階建 アパート・マンション
*Target share: ~2.1% of Sano (~140 buildings; `駅南` blocks, `堀米`, `大町`, rectangular `levels >= 2..6` slabs)*  
*Photo refs: `t05901.jpg` (5F grey `マンション` w/ open exterior stairwell & tubular rooftop rail), `t05611.jpg` (right-side 2F white RC apartment w/ continuous recessed corridor + **`霧除け庇` window hoods** + distance 3F grey box), `t051210.jpg` (terracotta 5F `マンション` w/ `塔屋`).*

- **Color Palette:**
  - Modern apartment/manshon: crisp ivory/cream `#e5e1d8`, warm beige `#cfc4b3`, light cool grey `#cfd4d9`, terracotta brick-tile `#8d5243`, pale warm sand `#dbd0bf`.
  - Balcony slab/parapet: matching wall color (`50%`) or dark smoked glass/vertical aluminum rail (`50%`).
- **Merged 3D Appendages (ICONIC JAPANESE `マンション` PROFILE!):**
  1. **Continuous Full-Width 3D Balcony Decks (`連続ベランダ`)** *(on `frontEdge`, EVERY upper floor `f = 1 .. levels-1`!)*:
     - Depth: **`0.95 m`** outward from wall, spanning `92%` of `segLen`!
     - Floor slab: `0.18 m` thick concrete (`aSurfType=4.0`).
     - Front railing parapet: `1.05 m` tall × `0.12 m` thick (`aSurfType=6.0`, `uOff=100.0` vertical aluminum balusters OR solid concrete knee-wall depending on seed).
     - **Neighbor Partition Boards (`隔て板`)**: thin `0.06 m` × `0.90 m` × `1.85 m` vertical dividers placed every `6.2 m` (unit bay width!) along the balcony deck (`aSurfType=6.0`, `uOff=200.0`, frosted pale ivory-grey `#cfd5da`!).
  2. **Opposite-Side Exterior Corridor (`外廊下`)** *(on rear/opposite long edge `segLen >= 10.0`)*:
     - Narrower `0.85 m` continuous deck + `1.0 m` solid knee-wall per upper floor (matches real `t05611.jpg` & `t05901.jpg`!).
  3. **Projecting Small Window Rain Hoods (`霧除け庇`)** on rear/corridor small windows (`0.38 m` deep × `0.08 m` thick).
  4. **Rooftop Safety Rail + Elevator `塔屋`** (`levels >= 4`).
- **GLSL Facade Shader (`aArchId == 8`):**
  - **Cladding:** Smooth painted RC stucco or micro-tile grid (`colW = 3.1 m` half-unit bays -> sliding patio glass door behind every balcony bay, white lace curtains visible through sliding doors!).
  - **Side gable walls:** Clean mostly-blank shear walls with 1–2 tiny ventilation louvers or square stair-landing windows (authentic Japanese seismic shear walls!).

---

### Archetype `9`: `corrugated_shed_garage` — ガルバリウム倉庫・車庫・作業所
*Target share: ~4.0% of Sano (~260 standalone sheds/warehouses + lightweight outbuildings; distinct from open `canopy` carports!)*  
*Photo refs: `t05412.jpg` (foreground brown vertical `角波板` gable shed), `t05110.jpg` (right-side dark grey metal garage), `t051216.jpg` (brown metal riverside shed).*

- **Color Palette:**
  - Dark Galvalume steel `#42484f`, weathered zinc silver `#959b9e`, dark bronze-brown `#5c4333`, muted slate blue `#465869`, oxidized iron-brown `#6a4a3a`.
- **Merged 3D Appendages:**
  - Shallow `shed` (mono-pitch) or low `gabled` metal roof (`eave = 0.25..0.32 m`, `aSurfType=2.0`, standing-seam normal relief).
  - **Wide 3D Recessed/Framed Steel Roller Shutter Door** *(on `frontEdge`)*: `min(segLen - 0.8, 2.8–4.8 m)` wide × `2.5–3.2 m` tall × `0.08 m` proud frame (`aSurfType=8.0`, `uOff=0.0` horizontal shutter slats, light grey `#90969c` or beige `#b0aa9c`).
  - Zero balconies, zero block walls, zero awnings!
- **GLSL Facade Shader (`aArchId == 9`):**
  - **Cladding:** Vertical ribbed steel siding (`角波板`, `0.11 m` wave normal relief, `metalness = 0.42`, `roughness = 0.48`, subtle vertical rain/rust streaking near bottom splash zone!).
  - **Windows:** Mostly blank walls; occasional single high clerestory wire-glass strip (`vM > 2.4 m`). ZERO glowing shopfronts!

---

### Archetype `10`: `temple_shrine_hall` — 寺院・神社境内堂宇
*Target share: ~0.2% of Sano (~12–18 non-hero halls/sub-temples; hero 惣宗寺/東照宮 remain in `landmarks.js`)*  
*Photo refs: `t05402.jpg` (white-plastered `築地塀` & swept `入母屋` roof), `t051003.jpg` (small neighborhood shrine w/ dark tiled roof & torii).*

- **Color Palette:** White plaster `#ede7da`, dark aged hinoki/keyaki timber `#422b1e` (occasional muted vermilion `#8e3226`), charcoal `いぶし瓦` `#2d3137`.
- **Geometry:** Existing 2-tier swept concave `入母屋` roof (`cityManager.js:1101–1121`) + `eave = 0.90–1.05 m` + oversized `棟瓦` + `鬼瓦` finials + dark wood perimeter verandah skirt (`縁側`).
- **GLSL Facade Shader (`aArchId == 10`):** White lime plaster between heavy dark timber columns (`柱` every `3.0 m`), dark wooden `腰壁` wainscot (`vM < 1.25`), subtle horizontal `貫` tie-beams, lattice wooden doors (`蔀戸`/`格子戸`) on `frontEdge` only. ZERO modern glass/shopfronts!

---

### Archetype `11`: `school_public_wing` — 学校校舎・公共施設棟
*Target share: ~0.3% of Sano (~18–25 civic/school/clinic wings; `小学校`, `中学校`, `公民館`, `認定こども園`)*  
*Photo refs: `t051210.jpg` (modern white civic/kindergarten wing w/ external steel staircase, wide flat canopy & vertical timber louver screen), `t05402.jpg` / `t05901.jpg` civic scale.*

- **Color Palette:** Clean painted RC white `#e8eaec`, warm cream `#e4e0d5`, soft sage-grey spandrels `#bcc6c4`, dark bronze/charcoal window mullions `#31373d`.
- **Merged 3D Appendages:**
  - Deep crisp flat concrete roof parapet (`0.65 m` tall) + rooftop stairwell `塔屋` + optional rooftop safety fence (`aSurfType=6.0`, `uOff=100.0`).
  - **Horizontal Continuous Balcony / Sun-Hood Fins (`庇`)**: `0.60 m`-deep crisp white concrete horizontal shading ledges running across every floor sill/header on `frontEdge` (`aSurfType=4.0`).
  - Optional external steel exit staircase on short gable end (`levels >= 2`).
- **GLSL Facade Shader (`aArchId == 11`):**
  - **Cladding:** Crisp **horizontal white spandrel bands** (`45%` solid concrete height per floor) alternating with **continuous horizontal ribbon windows** (`55%` height, dark aluminum vertical mullions every `1.2 m`, pale cream curtains/blinds, subtle sky Fresnel reflection). ZERO 1F shopfronts!

---

## 6. Target Distribution Across Sano's 6,523 Buildings

(Note: the **1,264** lightweight `vt_code == 3111` `canopy` carports/bike sheds/awnings continue to take `CASE A: Thin-profile Carport / Awning Canopy` in `cityManager.js:865–921` and are assigned `archId = 9` for shader consistency — keeping their existing crisp 4-post canopy geometry!)

| `archId` | Name | Est. Count (Non-Canopy = 5,259) | % of Buildings | Primary Districts |
|---:|---|---:|---:|---|
| `0` | `siding_house_modern` | ~2,600 | 49% | Suburban/residential blocks, side streets |
| `1` | `japanese_hipped_house` | ~1,360 | 26% | 天明町, 大町, older residential blocks |
| `2` | `showa_mortar_shophouse` | ~290 | 5.5% | Secondary shopping streets, alleys |
| `3` | `kanban_kenchiku` | ~210 | 4.0% | 殿町通り, 大祝町通り, 例幣使街道, ギオン通り |
| `4` | `kura_machiya` | ~60 | 1.1% | 本町, 例幣使街道, 万町, 惣宗寺 perimeter |
| `5` | `tile_zakkyo_commercial` | ~140 | 2.7% | 駅前通り, 大正通り, ギオン通り, intersections |
| `6` | `rc_bank_civic` | ~60 | 1.1% | Banks, clinics, offices, 佐野駅南 |
| `7` | `roadside_retail_box` | ~70 | 1.3% | Verified POIs (`セブン`, `カワチ`, retail boxes) |
| `8` | `apartment_manshon` | ~140 | 2.7% | Multi-unit rectangular slabs (`2–6F`), 堀米, 駅南 |
| `9` | `corrugated_shed_garage` | ~260 (+1,264 canopy) | 4.9% | Small detached garages/sheds/riverbank warehouses |
| `10` | `temple_shrine_hall` | ~15 | 0.3% | Temple/shrine precincts |
| `11` | `school_public_wing` | ~20 | 0.4% | Schools, `公民館`, `こども園`, public halls |

---

## 7. Deterministic Assignment Rules for `scripts/build_sano_data.py`

Insert this deterministic classifier right after `matched_tags`, `vt_code`, `area`, `obb`, `ortho_hex`, `roof_var`, `ortho_lum`, `ortho_sat`, `min_road_d`, `near_road_name`, `zone`, `h_seed`, and `levels` are computed (around `build_sano_data.py:2063`).

### Step A: Load Optional `photo_spec_*.json` Overrides
```python
# At startup in build_sano_data.py:
PHOTO_ARCH_OVERRIDES_BY_ID = {}     # bldg_id (int) -> dict(archId, roof?, wallHex?, frontEdge?)
PHOTO_ARCH_OVERRIDES_BY_POI = {}    # poi_id or name substring -> dict(...)
for spec_path in sorted((SCRIPT_DIR / "research").glob("photo_spec_*.json")):
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    for item in spec.get("buildings", []):
        if "id" in item:
            PHOTO_ARCH_OVERRIDES_BY_ID[int(item["id"])] = item
        if "poiId" in item:
            PHOTO_ARCH_OVERRIDES_BY_POI[str(item["poiId"])] = item
        if "name" in item:
            PHOTO_ARCH_OVERRIDES_BY_POI[str(item["name"])] = item
```

### Step B: Compute Street-Facing Edge Index (`frontEdge`)
```python
def compute_front_edge_idx(ring, near_qx, near_qz):
    """Pick the footprint edge closest to nearest road point (near_qx, near_qz),
    penalizing tiny chamfer corners (< 3.2 m)."""
    n = len(ring)
    best_i = 0
    best_score = 1e9
    for i in range(n):
        p0 = ring[i]
        p1 = ring[(i + 1) % n]
        dx, dz = p1[0] - p0[0], p1[1] - p0[1]
        seg_len = math.hypot(dx, dz)
        if seg_len < 0.8:
            continue
        mx, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        d = math.hypot(mx - near_qx, mz - near_qz)
        score = d + (4.0 if seg_len < 3.2 else 0.0)
        if score < best_score:
            best_score = score
            best_i = i
    return best_i
```

### Step C: Deterministic `assign_arch_id(...)` Function
```python
HISTORIC_STREETS = ("例幣使", "本町", "万町", "大祝町", "殿町", "金屋", "天明")
SHOPPING_STREETS = ("駅前通り", "ギオン", "大正通り", "二条通り", "あいさつ", "三日月", "大町", "高砂")

def rgb_from_hex(hx: str):
    if not hx or len(hx) != 7 or not hx.startswith("#"):
        return (0.44, 0.45, 0.47)
    return (int(hx[1:3], 16) / 255.0, int(hx[3:5], 16) / 255.0, int(hx[5:7], 16) / 255.0)

def assign_arch_id(
    b_id, style, roof, levels, area, obb_L, obb_W,
    vt_code, ortho_hex, roof_var, ortho_lum, ortho_sat,
    min_road_d, near_road_name, zone, name, btag, amenity, shop, tourism,
    poi_id, h_seed,
):
    # 0. Explicit photo_spec_*.json override (highest priority)
    ov = PHOTO_ARCH_OVERRIDES_BY_ID.get(b_id) or PHOTO_ARCH_OVERRIDES_BY_POI.get(poi_id or "")
    if ov and "archId" in ov:
        return int(ov["archId"])

    aspect = obb_L / max(0.8, obb_W)
    r, g, b = rgb_from_hex(ortho_hex)
    is_blue_kawara = (b - r > 0.055) and (ortho_lum < 140.0)
    is_terra_kawara = (r - b > 0.055) and (ortho_lum < 140.0)
    is_dark_roof = ortho_lum < 88.0          # < 0.345 sRGB
    is_bright_metal = ortho_lum > 143.0      # > 0.56 sRGB
    on_historic = any(k in (near_road_name or "") for k in HISTORIC_STREETS)
    on_shopping = any(k in (near_road_name or "") for k in SHOPPING_STREETS)
    is_real_shop = bool(
        shop or poi_id
        or amenity in ("restaurant", "cafe", "fast_food", "pharmacy", "bar", "pub")
        or btag in ("retail", "commercial")
    )

    # 1. Temple / Shrine Hall (10)
    if style == "temple" or btag in ("temple", "shrine") or amenity == "place_of_worship":
        return 10

    # 2. School / Public Wing (11)
    if (
        amenity in ("school", "kindergarten", "college", "library", "community_centre", "public_building")
        or btag in ("school", "civic", "public")
        or any(k in (name or "") for k in ("小学校", "中学校", "高校", "学校", "公民館", "こども園", "保育園", "幼稚園"))
        or (vt_code == 3102 and area >= 420.0 and aspect >= 2.1 and levels in (2, 3, 4))
    ):
        return 11

    # 3. Canopy / Carport (3111) & Standalone Corrugated Shed/Garage (9)
    if vt_code == 3111 or style == "canopy":
        return 9
    if (
        btag in ("warehouse", "garage", "garages", "shed", "industrial")
        or (area < 34.0 and levels == 1 and not is_real_shop)
        or (roof == "shed" and levels == 1 and not is_real_shop)
        or (area < 52.0 and levels == 1 and is_bright_metal and aspect >= 1.5 and min_road_d > 7.5 and not is_real_shop)
    ):
        return 9

    # 4. Apartment / Manshon (8)
    if (
        btag in ("apartments", "dormitory")
        or tourism == "hotel"
        or any(k in (name or "") for k in ("アパート", "マンション", "ハイツ", "コーポ", "レジデンス", "メゾン", "ホテル"))
        or (levels >= 3 and aspect >= 1.75 and area >= 145.0 and not is_real_shop)
        or (levels == 2 and aspect >= 2.35 and area >= 135.0 and not is_real_shop and (roof == "flat" or is_dark_roof))
    ):
        return 8

    # 5. RC Bank / Civic / Clinic / Office (6)
    if (
        style in ("office", "civic_modern", "station")
        or amenity in ("bank", "clinic", "hospital", "post_office", "police")
        or any(k in (name or "") for k in ("銀行", "信用金庫", "郵便局", "医院", "クリニック", "病院", "NTT"))
        or (vt_code == 3102 and roof == "flat" and area >= 180.0 and not is_real_shop)
    ):
        return 6

    # 6. Roadside Retail Box (7) — Convenience, drugstore, large flat single-story retail
    if (
        shop in ("convenience", "supermarket", "chemist", "drugstore")
        or any(k in (name or "") for k in ("セブン", "ローソン", "ファミリーマート", "カワチ", "ツルハ", "ウエルシア", "薬局", "ドラッグ"))
        or (levels == 1 and area >= 130.0 and roof == "flat" and (is_real_shop or min_road_d < 16.0))
    ):
        return 7

    # 7. Tiled Zakkyo Commercial 2-4F+ (5)
    if (
        (levels >= 3 and roof == "flat" and (vt_code == 3102 or is_real_shop or on_shopping or on_historic))
        or (levels >= 2 and vt_code == 3102 and min_road_d < 18.0 and (on_shopping or zone == "ekimae" or is_real_shop))
        or (style == "commercial" and roof == "flat" and levels >= 2)
    ):
        return 5

    # 8. Kura / Machiya (4) — Historic merchant districts ONLY
    if (
        style == "cultural_retail"
        or (
            on_historic
            and min_road_d < 14.0
            and area >= 55.0 and area <= 220.0
            and levels <= 2
            and roof in ("gabled", "hipped")
            and (is_dark_roof or h_seed < 0.14)
        )
    ):
        return 4

    # 9. Kanban-Kenchiku (3) — Flat parapet shop facade hiding pitched roof
    if (
        (on_historic or on_shopping or zone in ("ramen_street", "yakuyoke"))
        and min_road_d < 12.5
        and levels in (2, 3)
        and area >= 42.0 and area <= 190.0
        and (is_real_shop or (aspect >= 1.15 and h_seed < 0.28))
        and roof in ("gabled", "hipped", "flat")
    ):
        return 3

    # 10. Showa Mortar Shophouse (2) — Verified real shops OR true shopping-street frontage
    #     (NOTE: fixes bug at build_sano_data.py:2008 where ANY side-alley house became a shop!)
    if is_real_shop or ((on_shopping or on_historic) and min_road_d < 11.0 and area >= 60.0 and h_seed < 0.42):
        return 2

    # 11. Japanese Hipped / Kawara House (1) vs Modern Siding House (0)
    #     Strongly informed by real ortho18 roof color (blue glazed / terracotta / dark ibushi-gawara)
    if (
        roof in ("hipped", "gabled")
        and (
            is_blue_kawara
            or is_terra_kawara
            or (is_dark_roof and roof == "hipped" and h_seed < 0.72)
            or (roof == "hipped" and zone in ("yakuyoke", "ramen_street") and h_seed < 0.48)
            or (roof == "hipped" and h_seed < 0.24)
            or (roof == "gabled" and is_dark_roof and h_seed < 0.36)
        )
    ):
        return 1

    # Default: Modern Ceramic Siding House (0)
    return 0
```

### Step D: Override `style` & `roof` Consistency in `build_sano_data.py`
When `archId` is assigned:
- If `archId in (0, 1, 9, 10, 11)`: **set `style = "residential"`** (or `"temple"` for `10`) so legacy code never accidentally applies commercial wall palettes!
- If `archId == 3` (`kanban_kenchiku`): keep `roof = "gabled"` (or `"hipped"`) behind the raised flat front parapet!
- If `archId == 4` (`kura_machiya`): force `roof = "gabled"` and `eave >= 0.65`.
- If `archId == 5, 6, 7, 11`: force `roof = "flat"` (unless `ortho` strongly says pitched & `levels <= 2`).
- Emit `"archId": arch_id` and `"frontEdge": front_edge_idx` in `b_entry` (adds only ~22 bytes per building -> ~140 KB total across all 6,523 buildings, ~25 KB gzipped!).

---

## 8. Drop-In GLSL & Geometry Implementation Notes

### A. `src/world/cityManager.js` (`_buildMergedBuildingsGeometry`)
1. Add `const archIds = [];` alongside `surfTypes`, and append `archId` in `pushVert(...)`.
2. Add `geom.setAttribute('aArchId', new THREE.Float32BufferAttribute(archIds, 1));`.
3. Resolve `const archId = Number.isFinite(b.archId) ? b.archId : this._fallbackArchId(styleName, rawRoof, levels, absArea, seed);` so older chunk JSONs degrade gracefully.
4. Resolve `const frontEdge = Number.isInteger(b.frontEdge) ? b.frontEdge : this._pickFallbackFrontEdge(pts, edgeNormals);`.
5. In the wall extrusion loop (line 926): pass `surfType = (i === frontEdge) ? 5.0 : 0.0` (instead of always `0.0`).
6. Immediately after wall extrusion for `i === frontEdge`, invoke small zero-allocation geometry emitters (using `pushOBBBox` / `pushQuadAuto` directly into the same `positions`/`normals`/`colors`/`wallUvs`/`metas`/`surfTypes`/`archIds` arrays):
   - `_emitModernHouseDetails` (`archId === 0`): 2F balcony slab + rail + coping, 1F entrance canopy + front door, optional 1.1 m block wall w/ door gap.
   - `_emitJapaneseHouseDetails` (`archId === 1`): 1F sloped tiled `下屋庇`, `雨戸袋` shutter boxes flanking windows, optional low plaster/block wall.
   - `_emitShowaShopDetails` (`archId === 2`): 1F angled fabric awning (`aSurfType=9.0`), AC unit + meter box, optional 2F shallow guardrail.
   - `_emitKanbanParapet` (`archId === 3`): raised flat front parapet wall (`+0.95..1.55 m`, `0.24 m` thick, `0.06 m` proud, `aSurfType=8.0` or `0.0` + coping `4.0`), 1F fascia overhang/awning, optional 2F `格子` (`7.0`).
   - `_emitKuraMachiyaDetails` (`archId === 4`): `うだつ` wing walls, `0.95 m` tiled `下屋庇`, `格子` side screen, oversized `棟瓦` + `鬼瓦`.
   - `_emitZakkyoDetails` (`archId === 5`): upper-floor concrete balcony ledges, optional external side steel staircase (`levels >= 3`).
   - `_emitBankCivicDetails` (`archId === 6`): full-perimeter cornice parapet, vertical front stone piers, 1F lobby canopy.
   - `_emitRetailBoxDetails` (`archId === 7`): full-width thin metal canopy, top fascia band.
   - `_emitApartmentDetails` (`archId === 8`): continuous upper-floor `0.95 m` balcony decks + `隔て板` dividers (`aSurfType=6.0`, `uOff=200.0`) + opposite-side `0.85 m` corridor + `霧除け庇`.
   - `_emitShedDetails` (`archId === 9`): wide front roller shutter door frame (`aSurfType=8.0`, `uOff=0.0`).
   - `_emitSchoolWingDetails` (`archId === 11`): continuous horizontal concrete `庇` sun-hood fins per floor.

### B. `src/world/materials.js` (`buildingMaterial.onBeforeCompile`)
1. Vertex shader: add `attribute float aArchId; varying float vArchId;` and pass `vArchId = aArchId;`.
2. Fragment shader: add `varying float vArchId;`, compute `int arch = int(floor(vArchId + 0.5));` and `bool isFront = (surfKind > 4.5 && surfKind < 5.5);`.
3. Route `surfKind` cleanly **before** the legacy facade block:
   - `surfKind == 6.0`: `u < 99.5` → concrete block wall mortar (`0.40×0.20 m`); `100 <= u < 199.5` → vertical aluminum baluster slats (pitch `0.11 m`, dark recess behind); `u >= 200.0` → frosted pale divider board (`隔て板`).
   - `surfKind == 7.0`: vertical wood `格子` (pitch `0.075 m`) or horizontal `雨戸袋` louver when `u >= 100.0`.
   - `surfKind == 8.0`: horizontal steel `シャッター` slats (`u < 100.0`, pitch `0.065 m`) or vertical ribbed `角波板`/`トタン` (`u >= 100.0`, pitch `0.11 m` wave normal relief + rust streaks near top coping!).
   - `surfKind == 9.0`: canvas awning (`テント庇`) + optional crisp stripes keyed by `bSeed`.
   - `surfKind == 10.0`: 3D door panel (wood plank grain or matte dark metal, vertical stainless handle bar!) or recessed dark glass pane (`u >= 100.0`).
   - `surfKind == 0.0 || 5.0`: branch cleanly by `arch` (`0..11`)! **Critical safeguard:** `bool allowShopfront = isFront && (arch == 2 || arch == 3 || arch == 5 || arch == 6 || arch == 7) && (floorIdx < 0.5);` and replace `0.14 + 0.88 * uNightMix` with `mix(0.0, 0.90, uNightMix)` (or `0.02` max for verified retail POIs).

### C. Triangle & Memory Budget Verification
- Average residential building (`arch 0, 1`): adds **~42–68 tris** (balcony + rail + canopy + door + optional block wall / `下屋庇` + `雨戸袋`).
- Average commercial/apartment (`arch 2, 3, 4, 5, 6, 8`): adds **~60–140 tris**.
- Across a **5×5 active chunk window** (~1,400 buildings, ~1,100 non-canopy): adds **~65k–85k tris total** (~3,000 tris/chunk average), **0 extra draw calls** (`bMesh` remains strictly 1 mesh per chunk!), and only **+4 bytes/vert** for `aArchId` (~2.1 MB total GPU memory across the entire active window). Well inside 60 FPS desktop / smooth WebGL budget!

---

## 9. Acceptance Verification Checklist

1. **Zero Daytime Yellow Glowing Shopfronts:** Walk residential side alleys (`天明町`, `大町`, `二条通り` backblocks) at noon (`uNightMix = 0.0`). Confirm **0%** of houses show yellow 1F shop boxes or glowing windows on any wall.
2. **Real Archetype Diversity in Every Sightline:**
   - **殿町通り / 例幣使街道 / 大祝町通り:** Raised flat `看板建築` parapets (`+0.95..1.55 m`) with pitched roofs peeking behind, `亀田商店`-style shutters/`格子`, and white/black `見世蔵` with `うだつ` + `下屋庇`.
   - **駅前通り / 大正通り / ギオン通り:** Dusty-pink/brown/terracotta tiled 2–4F `雑居ビル` with projecting balconies & external stairs, plus crisp sandstone `rc_bank_civic` piers (`群馬銀行`).
   - **Residential side streets:** Mix of two-tone `siding_house_modern` (with 2F `ベランダ`, 1F `玄関庇` + door, `ブロック塀` with entry gap) and `japanese_hipped_house` (with `青瓦`/terracotta/`いぶし瓦`, `下屋庇`, `雨戸袋`, white lace curtains).
   - **Apartment blocks (`駅南`, `堀米`):** Continuous multi-floor balconies with vertical balusters and `隔て板` dividers.
3. **Draw-Call Audit:** Confirm `renderer.info.render.calls` for `SanoCityChunks` increases by **0** (`1` `bMesh` per loaded chunk).
4. **Distribution Check:** After re-running `build_sano_data.py`, verify printed `archId (0..11)` counts match Section 6 targets within ±25% and zero `NaN` or out-of-range `aArchId` attributes exist.

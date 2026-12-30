/**
 * Real-map 2D Canvas Minimap & shared Sano POI loader/taxonomy.
 * Positioned at Top-Left (leaving Bottom-Left 100% dedicated to the mobile Walking Lever).
 * Renders real Sano City parks, water, parking lots, buildings, road hierarchy,
 * hatched JR/Tobu railway tracks, and color-coded real shop POIs from ./data/sano_pois.json.
 */

export const POI_CATEGORIES = {
  ramen: { label: '佐野らーめん', short: '麺', color: '#e85a32' },
  imofry: { label: 'いもフライ・名物', short: '名', color: '#e09124' },
  sweets: { label: '老舗・甘味', short: '甘', color: '#c96488' },
  temple: { label: '寺社・歴史', short: '史', color: '#c2463d' },
  park: { label: '観光・公園', short: '観', color: '#3f9b64' },
  retail: { label: '商業・銀行・宿', short: '商', color: '#4b84c4' },
  civic: { label: '駅・公共施設', short: '公', color: '#8393a8' },
};

const RAW_CATEGORY_MAP = {
  // Ramen
  ramen: 'ramen',
  sano_ramen: 'ramen',
  ramen_izakaya: 'ramen',
  // Imofry & local specialties
  imofry: 'imofry',
  imofurai: 'imofry',
  street_food: 'imofry',
  local_gourmet: 'imofry',
  // Sweets, wagashi, bakery, cafe
  sweets: 'sweets',
  wagashi: 'sweets',
  wagashi_shop: 'sweets',
  wagashi_heritage: 'sweets',
  bakery: 'sweets',
  cafe: 'sweets',
  cafe_food: 'sweets',
  // Temples, shrines, heritage
  temple: 'temple',
  temple_heritage: 'temple',
  temple_gate: 'temple',
  temple_hall: 'temple',
  temple_structure: 'temple',
  temple_facility: 'temple',
  shrine: 'temple',
  shrine_temple: 'temple',
  park_shrine: 'temple',
  heritage_landmark: 'temple',
  historic: 'temple',
  historic_site: 'temple',
  historic_structure: 'temple',
  monument: 'temple',
  // Parks & tourism
  park: 'park',
  park_sight: 'park',
  park_plaza: 'park',
  park_structure: 'park',
  tourism_shop: 'park',
  public_tourism: 'park',
  tourist_hub: 'park',
  museum: 'park',
  culture_public: 'park',
  // Retail, banks, hotels, dining, parking
  retail: 'retail',
  retail_bank: 'retail',
  retail_books: 'retail',
  retail_service: 'retail',
  retail_shop: 'retail',
  local_shop: 'retail',
  bank: 'retail',
  hotel: 'retail',
  drugstore: 'retail',
  convenience_store: 'retail',
  restaurant: 'retail',
  izakaya: 'retail',
  service_office: 'retail',
  telecom_landmark: 'retail',
  clinic: 'retail',
  medical: 'retail',
  parking: 'retail',
  // Station & civic
  civic: 'civic',
  civic_hotel: 'civic',
  civic_infra: 'civic',
  civic_pavilion: 'civic',
  public_civic: 'civic',
  public_safety: 'civic',
  transport_landmark: 'civic',
  transport_service: 'civic',
  transit_structure: 'civic',
  post_office: 'civic',
  education: 'civic',
  school: 'civic',
};

export function classifyPoiCategory(rawCategory = '') {
  const key = String(rawCategory).trim().toLowerCase();
  if (RAW_CATEGORY_MAP[key]) return RAW_CATEGORY_MAP[key];
  if (key.includes('ramen') || key.includes('noodle')) return 'ramen';
  if (key.includes('imo') || key.includes('fry') || key.includes('gourmet')) return 'imofry';
  if (key.includes('wagashi') || key.includes('sweet') || key.includes('cafe') || key.includes('bak')) return 'sweets';
  if (key.includes('temple') || key.includes('shrine') || key.includes('historic') || key.includes('heritage')) return 'temple';
  if (key.includes('park') || key.includes('tour') || key.includes('museum')) return 'park';
  if (key.includes('civic') || key.includes('transport') || key.includes('station') || key.includes('public') || key.includes('school')) return 'civic';
  return 'retail';
}

export function getPoiCategoryMeta(poiOrCategory) {
  const raw = typeof poiOrCategory === 'string' ? poiOrCategory : (poiOrCategory?.category || '');
  const key = classifyPoiCategory(raw);
  return { key, ...POI_CATEGORIES[key] };
}

export function formatShortAddress(addr = '') {
  return String(addr || '')
    .replace(/^栃木県\s*/, '')
    .replace(/^佐野市\s*/, '')
    .trim();
}

let cachedPoisPromise = null;

export function loadSanoPois() {
  if (cachedPoisPromise) return cachedPoisPromise;
  cachedPoisPromise = fetch('./data/sano_pois.json')
    .then((res) => {
      if (!res.ok) return [];
      return res.json();
    })
    .then((payload) => {
      const list = Array.isArray(payload) ? payload : (payload?.pois || []);
      const enriched = [];
      for (const raw of list) {
        if (!raw || raw.status === 'closed') continue;
        const x = Number(raw.x);
        const z = Number(raw.z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
        const cat = getPoiCategoryMeta(raw.category);
        enriched.push({
          ...raw,
          x,
          z,
          _catKey: cat.key,
          _catLabel: cat.label,
          _catShort: cat.short,
          _catColor: cat.color,
          _shortAddr: formatShortAddress(raw.address),
          _isParking: String(raw.category || '').toLowerCase() === 'parking',
        });
      }
      return enriched;
    })
    .catch(() => []);
  return cachedPoisPromise;
}

function truncateLabel(text, maxLen = 9) {
  const clean = String(text || '')
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function extractTownName(shortAddr = '') {
  const s = String(shortAddr || '').trim();
  if (!s) return '';
  const m = s.match(/^([一-龥々ヶぁ-んァ-ヶ]+町)/);
  return m ? m[1] : '';
}

function formatPoiNearbyName(rawName = '') {
  let clean = String(rawName || '')
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/^NTT東日本\s*/, 'NTT')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const parts = clean.split(' ');
  if (parts.length > 1 && parts[0].length >= 3 && clean.length > 10) {
    clean = parts[0];
  }
  return truncateLabel(clean, 10);
}

export class MinimapRenderer {
  constructor(canvas, locationLabelEl, minimapData, destinations) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.locationLabelEl = locationLabelEl;
    this.data = minimapData;
    this.destinations = destinations || [];
    this.pois = [];
    this.visible = true;
    this.zoomMeters = 148; // Half-width radius shown in meters (toggleable <-> 290m wide)
    this._frameSkip = 0;

    // Pre-sort roads narrow -> wide so major arterials render cleanly on top
    this._sortedRoads = [...(this.data?.roads || [])].sort((a, b) => (a.w || 0) - (b.w || 0));
    this._roadLabelAnchors = this._buildRoadLabelAnchors(this._sortedRoads);

    // Fetch real Sano POIs asynchronously with graceful fallback
    loadSanoPois().then((list) => {
      if (list.length > 0 && this.pois.length === 0) {
        this.pois = list;
      }
    });
  }

  _buildRoadLabelAnchors(roads) {
    const byName = new Map();
    for (const r of roads) {
      if (!r.name || !r.pts || r.pts.length < 2) continue;
      if ((r.w || 0) < 9.0) continue;
      const list = byName.get(r.name) || [];
      const mid = r.pts[Math.floor(r.pts.length * 0.5)];
      list.push(mid);
      byName.set(r.name, list);
    }
    const anchors = [];
    for (const [name, pts] of byName.entries()) {
      // Pick median-ish point for each named arterial
      const chosen = pts[Math.floor(pts.length * 0.5)];
      anchors.push({ name, x: chosen[0], z: chosen[1] });
    }
    return anchors;
  }

  setPois(pois) {
    this.pois = Array.isArray(pois) ? pois : [];
  }

  setVisible(vis) {
    this.visible = vis;
  }

  toggleZoom() {
    this.zoomMeters = this.zoomMeters < 200 ? 290 : 148;
    return this.zoomMeters >= 200;
  }

  update(playerPos, cameraYaw, characterYaw) {
    if (!this.visible || !this.data) return;

    // Redraw at 20-30fps to save mobile battery/CPU while remaining silky smooth
    this._frameSkip = (this._frameSkip + 1) % 2;
    if (this._frameSkip !== 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || 118;
    const cssH = this.canvas.clientHeight || 118;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = targetW;
    const h = targetH;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = (w * 0.5) / this.zoomMeters;
    const isDetailed = this.zoomMeters < 200;

    const px = playerPos.x;
    const pz = playerPos.z;
    const cullR = this.zoomMeters * 1.6;

    const toScreenX = (wx) => cx + (wx - px) * scale;
    const toScreenY = (wz) => cy + (wz - pz) * scale;

    // Background urban slate
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(22, 27, 34, 0.94)';
    ctx.fillRect(0, 0, w, h);

    // 1. Water polygons (streams/moat)
    for (const wt of this.data.water || []) {
      const pts = Array.isArray(wt) ? wt : wt.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR * 1.3 && Math.abs(pts[0][1] - pz) > cullR * 1.3) continue;
      ctx.fillStyle = 'rgba(62, 108, 148, 0.52)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 2. Parks & Temple grounds (muted green / warm stone)
    for (const pk of this.data.parks || []) {
      const pts = pk.pts;
      if (!pts || pts.length < 3) continue;
      ctx.fillStyle = pk.kind === 'park'
        ? 'rgba(58, 112, 68, 0.58)'
        : 'rgba(132, 96, 68, 0.46)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 3. Parking Lots (subtle slate polygons + POI parking fallback markers)
    for (const lot of this.data.parking || []) {
      const pts = lot.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR && Math.abs(pts[0][1] - pz) > cullR) continue;
      ctx.fillStyle = 'rgba(67, 79, 96, 0.74)';
      ctx.strokeStyle = 'rgba(155, 172, 196, 0.34)';
      ctx.lineWidth = 0.8 * dpr;
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 4. Key Landmark & Commercial Buildings
    for (const b of this.data.buildings || []) {
      const pts = b.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR || Math.abs(pts[0][1] - pz) > cullR) continue;
      ctx.fillStyle = b.hero ? 'rgba(218, 172, 84, 0.86)' : 'rgba(78, 89, 104, 0.74)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 5. Road Hierarchy (real surveyed GSI road geometry with subtle arterial casing)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of this._sortedRoads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (
        Math.abs(first[0] - px) > cullR &&
        Math.abs(last[0] - px) > cullR
      ) {
        continue;
      }

      const rw = r.w || 5;
      const isMajor = rw >= 11.0;
      const isCollector = rw >= 7.5 && rw < 11.0;
      const strokeW = Math.max(isMajor ? 2.4 * dpr : 1.15 * dpr, rw * scale * 0.74);

      if (isMajor) {
        ctx.strokeStyle = 'rgba(24, 30, 38, 0.85)';
        ctx.lineWidth = strokeW + 1.4 * dpr;
        ctx.beginPath();
        ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
        ctx.stroke();

        ctx.strokeStyle = 'rgba(222, 228, 236, 0.88)';
      } else if (isCollector) {
        ctx.strokeStyle = 'rgba(176, 186, 200, 0.72)';
      } else {
        ctx.strokeStyle = 'rgba(122, 132, 148, 0.48)';
      }

      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.stroke();
    }

    // 6. JR Ryomo / Tobu Sano Railway Tracks (hatched rail line)
    const railways = this.data.railways || [];
    if (railways.length > 0) {
      ctx.strokeStyle = 'rgba(16, 24, 34, 0.85)';
      ctx.lineWidth = 3.2 * dpr;
      for (const rl of railways) {
        if (!rl || rl.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toScreenX(rl[0][0]), toScreenY(rl[0][1]));
        for (let i = 1; i < rl.length; i++) ctx.lineTo(toScreenX(rl[i][0]), toScreenY(rl[i][1]));
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(130, 206, 255, 0.86)';
      ctx.lineWidth = 1.6 * dpr;
      ctx.setLineDash([5 * dpr, 4 * dpr]);
      for (const rl of railways) {
        if (!rl || rl.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toScreenX(rl[0][0]), toScreenY(rl[0][1]));
        for (let i = 1; i < rl.length; i++) ctx.lineTo(toScreenX(rl[i][0]), toScreenY(rl[i][1]));
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw perpendicular crosstie ticks
      ctx.strokeStyle = 'rgba(218, 240, 255, 0.55)';
      ctx.lineWidth = 1.0 * dpr;
      const tickStep = 9 * dpr;
      const tickHalf = 2.6 * dpr;
      for (const rl of railways) {
        if (!rl || rl.length < 2) continue;
        for (let i = 1; i < rl.length; i++) {
          const x0 = toScreenX(rl[i - 1][0]);
          const y0 = toScreenY(rl[i - 1][1]);
          const x1 = toScreenX(rl[i][0]);
          const y1 = toScreenY(rl[i][1]);
          const segLen = Math.hypot(x1 - x0, y1 - y0);
          if (segLen < tickStep) continue;
          const nx = -(y1 - y0) / segLen;
          const ny = (x1 - x0) / segLen;
          const count = Math.floor(segLen / tickStep);
          for (let t = 1; t < count; t++) {
            const frac = t / count;
            const mx = x0 + (x1 - x0) * frac;
            const my = y0 + (y1 - y0) * frac;
            if (mx < -6 || mx > w + 6 || my < -6 || my > h + 6) continue;
            ctx.beginPath();
            ctx.moveTo(mx - nx * tickHalf, my - ny * tickHalf);
            ctx.lineTo(mx + nx * tickHalf, my + ny * tickHalf);
            ctx.stroke();
          }
        }
      }
    }

    // 7. Subtle Major Road Labels (駅前通り, 例幣使街道, etc.)
    ctx.font = `600 ${Math.round(7.4 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ra of this._roadLabelAnchors) {
      const sx = toScreenX(ra.x);
      const sy = toScreenY(ra.z);
      if (sx < 14 || sx > w - 14 || sy < 14 || sy > h - 18) continue;
      ctx.fillStyle = 'rgba(14, 18, 24, 0.72)';
      ctx.fillText(ra.name, sx + 0.8, sy + 0.8);
      ctx.fillStyle = 'rgba(198, 210, 224, 0.76)';
      ctx.fillText(ra.name, sx, sy);
    }

    // 8. Real Sano Shop POI Dots (and nearby labels when zoomed in)
    const nearbyLabels = [];
    for (const poi of this.pois) {
      const sx = toScreenX(poi.x);
      const sy = toScreenY(poi.z);
      if (sx < -4 || sx > w + 4 || sy < -4 || sy > h + 4) continue;

      if (poi._isParking) {
        const s = 5.2 * dpr;
        ctx.fillStyle = 'rgba(72, 90, 114, 0.9)';
        ctx.fillRect(sx - s * 0.5, sy - s * 0.5, s, s);
        ctx.fillStyle = 'rgba(235, 242, 250, 0.92)';
        ctx.font = `700 ${Math.round(5.4 * dpr)}px sans-serif`;
        ctx.fillText('P', sx, sy + 0.4);
        continue;
      }

      const dotR = isDetailed ? 3.2 * dpr : 2.3 * dpr;
      ctx.fillStyle = poi._catColor || '#e8a832';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1.0 * dpr;
      ctx.beginPath();
      ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isDetailed && sx > 18 && sx < w - 18 && sy > 16 && sy < h - 22) {
        const dist = Math.hypot(poi.x - px, poi.z - pz);
        if (dist < 105) {
          nearbyLabels.push({ poi, sx, sy, dist });
        }
      }
    }

    if (isDetailed && nearbyLabels.length > 0) {
      nearbyLabels.sort((a, b) => a.dist - b.dist);
      ctx.font = `700 ${Math.round(7.4 * dpr)}px "Noto Sans JP", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const placed = [];
      for (const item of nearbyLabels) {
        if (placed.length >= 4) break;
        const lx = item.sx;
        const ly = item.sy - 5.2 * dpr;
        if (placed.some((p) => Math.abs(p.x - lx) < 38 * dpr && Math.abs(p.y - ly) < 12 * dpr)) continue;
        const text = truncateLabel(item.poi.name, 8);
        ctx.fillStyle = 'rgba(10, 14, 20, 0.85)';
        ctx.fillText(text, lx + 0.8, ly + 0.8);
        ctx.fillStyle = '#fff9ec';
        ctx.fillText(text, lx, ly);
        placed.push({ x: lx, y: ly });
      }
    }

    // 9. Major Landmark Labels on Minimap
    ctx.font = `700 ${Math.round(8.6 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lb of this.data.labels || []) {
      const sx = toScreenX(lb.x);
      const sy = toScreenY(lb.z);
      if (sx < 10 || sx > w - 10 || sy < 10 || sy > h - 10) continue;
      ctx.fillStyle = 'rgba(12, 16, 22, 0.82)';
      ctx.fillText(lb.text, sx + 1, sy + 1);
      ctx.fillStyle = 'rgba(255, 244, 214, 0.96)';
      ctx.fillText(lb.text, sx, sy);
    }

    // 10. Camera View Frustum Cone
    const lookAngle = Math.atan2(-Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const coneLen = 32 * dpr;
    const halfSpread = 0.44;
    const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coneLen);
    coneGrad.addColorStop(0, 'rgba(255, 224, 112, 0.56)');
    coneGrad.addColorStop(1, 'rgba(255, 224, 112, 0.0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneLen, lookAngle - halfSpread, lookAngle + halfSpread);
    ctx.closePath();
    ctx.fill();

    // 11. Player Marker Dot & Heading Tick
    const charAngle = Math.atan2(Math.cos(characterYaw), Math.sin(characterYaw));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.7 * dpr;
    ctx.fillStyle = '#f5c242';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.1 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(charAngle) * 7.2 * dpr, cy + Math.sin(charAngle) * 7.2 * dpr);
    ctx.stroke();

    // 12. North badge 'N' & zoom scale pill
    ctx.fillStyle = 'rgba(12, 16, 22, 0.66)';
    ctx.fillRect(w - 19 * dpr, 3 * dpr, 16 * dpr, 13 * dpr);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `700 ${Math.round(8.2 * dpr)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', w - 11 * dpr, 9.6 * dpr);

    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    const badgeW = 28 * dpr;
    const badgeH = 12 * dpr;
    ctx.fillRect(w - badgeW - 3 * dpr, h - badgeH - 3 * dpr, badgeW, badgeH);
    ctx.fillStyle = 'rgba(255, 232, 164, 0.92)';
    ctx.font = `700 ${Math.round(6.8 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.fillText(isDetailed ? '詳細' : '広域', w - badgeW * 0.5 - 3 * dpr, h - badgeH * 0.5 - 2.6 * dpr);

    // 13. Update live nearest location / street name badge
    if (this.locationLabelEl) {
      const nextLoc = this._resolveLocationName(px, pz);
      if (nextLoc !== this._lastLocationText) {
        this._lastLocationText = nextLoc;
        this.locationLabelEl.textContent = nextLoc;
      }
    }
  }

  _findNearestRoadName(px, pz, maxDist = 32) {
    let bestName = '';
    let bestDistSq = maxDist * maxDist;
    const roads = this.data?.roads || [];
    for (const r of roads) {
      if (!r.name || !r.pts || r.pts.length < 2) continue;
      const pts = r.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const bx = pts[i + 1][0];
        const bz = pts[i + 1][1];
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        let t = lenSq > 1e-6 ? ((px - ax) * dx + (pz - az) * dz) / lenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const qx = ax + dx * t;
        const qz = az + dz * t;
        const d2 = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestName = r.name;
        }
      }
    }
    return bestName;
  }

  _resolveLocationName(px, pz) {
    let bestDest = null;
    let bestDestDist = Infinity;

    for (const d of this.destinations) {
      const dist = Math.hypot(px - d.x, pz - d.z);
      if (dist < bestDestDist) {
        bestDestDist = dist;
        bestDest = d;
      }
    }

    // 1. Within 75m of one of the signature destinations
    if (bestDest && bestDestDist <= 75) return bestDest.name;

    // 2. Nearest named road in minimapData.roads (within 32m)
    const roadName = this._findNearestRoadName(px, pz, 32);

    // 3. Nearest POI town name (from _shortAddr) and nearest non-parking landmark POI
    let townName = '';
    let bestTownDistSq = 280 * 280;
    let nearPoi = null;
    let bestPoiDistSq = 140 * 140;

    for (const poi of this.pois) {
      const ax = Number.isFinite(poi.wx) ? poi.wx : poi.x;
      const az = Number.isFinite(poi.wz) ? poi.wz : poi.z;
      const d2 = (px - ax) * (px - ax) + (pz - az) * (pz - az);

      if (d2 < bestTownDistSq) {
        const town = extractTownName(poi._shortAddr);
        if (town) {
          bestTownDistSq = d2;
          townName = town;
        }
      }
      if (!poi._isParking && d2 < bestPoiDistSq) {
        bestPoiDistSq = d2;
        nearPoi = poi;
      }
    }

    if (townName && roadName) return `${townName} · ${roadName}`;
    if (roadName) return roadName;

    const nearLabel = nearPoi ? formatPoiNearbyName(nearPoi.name) : '';
    if (townName && nearLabel) return `${townName} · ${nearLabel}周辺`;
    if (townName) return `${townName}周辺`;
    if (nearLabel) return `${nearLabel}周辺`;

    if (pz < -160) return '城山公園・若松町周辺';
    return '佐野市 中心市街地';
  }
}

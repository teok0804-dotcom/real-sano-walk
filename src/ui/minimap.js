/**
 * Clean Architectural 2D Street & Rail Minimap for Real Sano Walk.
 * Positioned at Top-Left (leaving Bottom-Left 100% dedicated to the mobile Walking Lever).
 * Renders surveyed Sano City water, parks, building footprints, road hierarchy,
 * hatched JR Ryomo / Tobu Sano railway tracks, camera view cone, and accurate
 * town/street readout without tourist shop pins or popup clutter.
 */

// Surveyed Sano City central district town centroids (world meters relative to Sano Station).
const SANO_TOWN_ANCHORS = [
  { name: '若松町', x: 17, z: -42 },
  { name: '高砂町', x: 3, z: 263 },
  { name: '伊賀町', x: -251, z: 77 },
  { name: '朝日町', x: -374, z: -74 },
  { name: '亀井町', x: 53, z: 389 },
  { name: '相生町', x: 296, z: 348 },
  { name: '本町', x: -353, z: 268 },
  { name: '大和町', x: -285, z: 431 },
  { name: '天明町', x: -673, z: 461 },
  { name: '金屋仲町', x: -104, z: 573 },
  { name: '大蔵町', x: -528, z: 100 },
  { name: '大町', x: -653, z: 260 },
  { name: '万町', x: -226, z: 264 },
  { name: '上台町', x: 312, z: 816 },
  { name: '金井上町', x: -612, z: 565 },
  { name: '金屋下町', x: -246, z: 693 },
  { name: '金吹町', x: -73, z: 638 },
];

// Clean concise street/area labels & proximity radii (meters) for key viewpoints.
const DESTINATION_SHORT_LABELS = {
  sano_station: { label: '若松町 · 佐野駅南口広場', radius: 46 },
  ekimae_dori: { label: '若松町 · 駅前通り', radius: 42 },
  city_hall: { label: '高砂町 · 佐野市役所前', radius: 52 },
  yorozucho_tono: { label: '万町 · 日光例幣使街道', radius: 42 },
  ramen_street: { label: '本町 · 日光例幣使街道', radius: 46 },
  yakuyoke_daishi: { label: '金井上町 · 佐野厄除け大師', radius: 75 },
  shiroyama_park: { label: '若松町 · 城山公園（佐野城跡）', radius: 85 },
  tenmyo_nakacho: { label: '天明町 · 天明・仲町', radius: 55 },
  taisho_dori: { label: '若松町 · 大正通り', radius: 48 },
};

export class MinimapRenderer {
  constructor(canvas, locationLabelEl, minimapData, destinations) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.locationLabelEl = locationLabelEl;
    this.data = minimapData;
    this.destinations = destinations || [];
    this.visible = true;
    this.zoomMeters = 148; // Half-width radius shown in meters (toggleable <-> 290m wide)
    this._frameSkip = 0;

    // Pre-sort roads narrow -> wide so major arterials render cleanly on top
    this._sortedRoads = [...(this.data?.roads || [])].sort((a, b) => (a.w || 0) - (b.w || 0));
    this._roadLabelAnchors = this._buildRoadLabelAnchors(this._sortedRoads);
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
      const chosen = pts[Math.floor(pts.length * 0.5)];
      anchors.push({ name, x: chosen[0], z: chosen[1] });
    }
    return anchors;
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
    const cssW = this.canvas.clientWidth || 112;
    const cssH = this.canvas.clientHeight || 98;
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

    // 1. Dark architectural slate background
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(18, 23, 30, 0.95)';
    ctx.fillRect(0, 0, w, h);

    // 2. Water polygons (streams / moat)
    for (const wt of this.data.water || []) {
      const pts = Array.isArray(wt) ? wt : wt.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR * 1.3 && Math.abs(pts[0][1] - pz) > cullR * 1.3) continue;
      ctx.fillStyle = 'rgba(54, 92, 126, 0.50)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 3. Parks & Temple grounds (subtle architectural green / warm stone)
    for (const pk of this.data.parks || []) {
      const pts = pk.pts;
      if (!pts || pts.length < 3) continue;
      ctx.fillStyle = pk.kind === 'park' ? 'rgba(52, 92, 62, 0.52)' : 'rgba(116, 88, 66, 0.42)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 4. Parking lot footprints (subtle slate, no bright icons)
    for (const lot of this.data.parking || []) {
      const pts = lot.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR && Math.abs(pts[0][1] - pz) > cullR) continue;
      ctx.fillStyle = 'rgba(46, 55, 68, 0.65)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 5. Building footprints (subtle slate massing, restrained ochre for hero landmarks)
    for (const b of this.data.buildings || []) {
      const pts = b.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > cullR || Math.abs(pts[0][1] - pz) > cullR) continue;
      ctx.fillStyle = b.hero ? 'rgba(182, 148, 86, 0.72)' : 'rgba(72, 83, 98, 0.64)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 6. Road hierarchy (surveyed GSI geometry with clean arterial casing)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of this._sortedRoads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.abs(first[0] - px) > cullR && Math.abs(last[0] - px) > cullR) {
        continue;
      }

      const rw = r.w || 5;
      const isMajor = rw >= 11.0;
      const isCollector = rw >= 7.5 && rw < 11.0;
      const strokeW = Math.max(isMajor ? 2.4 * dpr : 1.1 * dpr, rw * scale * 0.72);

      if (isMajor) {
        ctx.strokeStyle = 'rgba(14, 18, 24, 0.88)';
        ctx.lineWidth = strokeW + 1.5 * dpr;
        ctx.beginPath();
        ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
        ctx.stroke();

        ctx.strokeStyle = 'rgba(216, 224, 234, 0.88)';
      } else if (isCollector) {
        ctx.strokeStyle = 'rgba(164, 176, 192, 0.72)';
      } else {
        ctx.strokeStyle = 'rgba(110, 122, 138, 0.45)';
      }

      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.stroke();
    }

    // 7. JR Ryomo / Tobu Sano Railway Tracks (crisp hatched rail line)
    const railways = this.data.railways || [];
    if (railways.length > 0) {
      ctx.strokeStyle = 'rgba(12, 18, 26, 0.90)';
      ctx.lineWidth = 3.2 * dpr;
      for (const rl of railways) {
        if (!rl || rl.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toScreenX(rl[0][0]), toScreenY(rl[0][1]));
        for (let i = 1; i < rl.length; i++) ctx.lineTo(toScreenX(rl[i][0]), toScreenY(rl[i][1]));
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(148, 206, 246, 0.84)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.setLineDash([5 * dpr, 4 * dpr]);
      for (const rl of railways) {
        if (!rl || rl.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toScreenX(rl[0][0]), toScreenY(rl[0][1]));
        for (let i = 1; i < rl.length; i++) ctx.lineTo(toScreenX(rl[i][0]), toScreenY(rl[i][1]));
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Perpendicular crosstie ticks
      ctx.strokeStyle = 'rgba(218, 238, 252, 0.52)';
      ctx.lineWidth = 0.95 * dpr;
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

    // 8. Subtle major arterial road labels
    ctx.font = `600 ${Math.round(7.2 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ra of this._roadLabelAnchors) {
      const sx = toScreenX(ra.x);
      const sy = toScreenY(ra.z);
      if (sx < 14 || sx > w - 14 || sy < 14 || sy > h - 18) continue;
      ctx.fillStyle = 'rgba(12, 16, 22, 0.78)';
      ctx.fillText(ra.name, sx + 0.8, sy + 0.8);
      ctx.fillStyle = 'rgba(196, 208, 222, 0.74)';
      ctx.fillText(ra.name, sx, sy);
    }

    // 9. Restraint architectural landmark labels (stations, parks, major roads)
    ctx.font = `700 ${Math.round(8.2 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lb of this.data.labels || []) {
      const sx = toScreenX(lb.x);
      const sy = toScreenY(lb.z);
      if (sx < 12 || sx > w - 12 || sy < 12 || sy > h - 12) continue;
      ctx.fillStyle = 'rgba(10, 14, 20, 0.84)';
      ctx.fillText(lb.text, sx + 0.9, sy + 0.9);
      ctx.fillStyle = 'rgba(244, 232, 204, 0.92)';
      ctx.fillText(lb.text, sx, sy);
    }

    // 10. Camera view frustum cone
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

    // 11. Player marker dot & heading tick
    const charAngle = Math.atan2(Math.cos(characterYaw), Math.sin(characterYaw));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.7 * dpr;
    ctx.fillStyle = '#f5c242';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.0 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(charAngle) * 7.2 * dpr, cy + Math.sin(charAngle) * 7.2 * dpr);
    ctx.stroke();

    // 12. North badge 'N' & compact zoom scale pill
    ctx.fillStyle = 'rgba(12, 16, 22, 0.68)';
    ctx.fillRect(w - 19 * dpr, 3 * dpr, 16 * dpr, 13 * dpr);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = `700 ${Math.round(8.0 * dpr)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', w - 11 * dpr, 9.6 * dpr);

    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    const badgeW = 28 * dpr;
    const badgeH = 12 * dpr;
    ctx.fillRect(w - badgeW - 3 * dpr, h - badgeH - 3 * dpr, badgeW, badgeH);
    ctx.fillStyle = 'rgba(232, 222, 194, 0.88)';
    ctx.font = `700 ${Math.round(6.7 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.fillText(isDetailed ? '詳細' : '広域', w - badgeW * 0.5 - 3 * dpr, h - badgeH * 0.5 - 2.6 * dpr);

    // 13. Accurate town & street readout badge
    if (this.locationLabelEl) {
      const nextLoc = this._resolveLocationName(px, pz);
      if (nextLoc !== this._lastLocationText) {
        this._lastLocationText = nextLoc;
        this.locationLabelEl.textContent = nextLoc;
      }
    }
  }

  _findNearestRoadName(px, pz, maxDist = 40) {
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

  _findNearestTownName(px, pz, maxDist = 320) {
    let bestName = '';
    let bestDistSq = maxDist * maxDist;
    for (const t of SANO_TOWN_ANCHORS) {
      const d2 = (px - t.x) * (px - t.x) + (pz - t.z) * (pz - t.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestName = t.name;
      }
    }
    return bestName;
  }

  _resolveLocationName(px, pz) {
    // 1. Exact surveyed Sano district & street zones (specific sub-streets checked before enclosing corridors)
    if (px >= -120 && px <= 120 && pz < -85) {
      return pz < -145 ? '若松町 · 城山公園（佐野城跡）' : '若松町 · 城山公園（城山公園口）';
    }
    if (px >= -70 && px <= 55 && pz >= -85 && pz <= 27) {
      return '若松町 · 佐野駅南口広場';
    }
    if (px >= -95 && px <= -15 && pz >= 72 && pz <= 92) {
      return '若松町 · 駅前一番街';
    }
    if (px >= -35 && px <= 25 && pz >= 27 && pz < 175) {
      return '若松町 · 駅前通り';
    }
    if (px >= -110 && px <= 30 && pz >= 175 && pz <= 325) {
      return '高砂町 · 佐野市役所前';
    }
    if (px > 30 && pz >= 280 && pz <= 360) {
      return '高砂町 · 高砂町中央通り';
    }
    if (px >= -210 && px <= -145 && pz >= 285 && pz <= 395) {
      return '伊賀町・万町 · ギオン小路';
    }
    if (px >= -300 && px <= -180 && pz >= 180 && pz <= 330) {
      return pz < 275 ? '万町 · 殿町通り' : '万町 · 日光例幣使街道';
    }
    if (px >= -520 && px <= -300 && pz >= 240 && pz <= 340) {
      return '本町 · 日光例幣使街道';
    }
    if (px < -520 && pz >= 220 && pz <= 350) {
      return '大町 · 日光例幣使街道';
    }
    if (px >= -725 && px <= -575 && pz >= 455 && pz <= 650) {
      return '金井上町 · 佐野厄除け大師';
    }

    // 2. Check proximity to core Sano landmarks/viewpoints
    let bestDest = null;
    let bestDestDist = Infinity;
    for (const d of this.destinations) {
      const dist = Math.hypot(px - d.x, pz - d.z);
      if (dist < bestDestDist) {
        bestDestDist = dist;
        bestDest = d;
      }
    }

    if (bestDest) {
      const cfg = DESTINATION_SHORT_LABELS[bestDest.id];
      const maxR = cfg ? cfg.radius : 55;
      if (bestDestDist <= maxR) {
        return cfg ? cfg.label : bestDest.name;
      }
    }

    // 3. Otherwise compose crisp "町名 · 通り名" readout from surveyed road & town data
    const roadName = this._findNearestRoadName(px, pz, 40);
    const townName = this._findNearestTownName(px, pz, 320);

    if (townName && roadName) return `${townName} · ${roadName}`;
    if (roadName) return roadName;
    if (townName) return `${townName}周辺`;

    if (pz < -160) return '若松町 · 城山公園';
    return '佐野市 中心市街地';
  }

  dispose() {
    this.visible = false;
    this.ctx = null;
    this.canvas = null;
    this.locationLabelEl = null;
    this.data = null;
    this.destinations = [];
    this._sortedRoads = [];
    this._roadLabelAnchors = [];
    this._lastLocationText = '';
  }
}

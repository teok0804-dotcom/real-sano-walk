/**
 * Real-map 2D Canvas Minimap positioned at Top-Left (leaving Bottom-Left 100% dedicated
 * to the mobile Walking Lever). Displays real Sano City roads, railways, parks,
 * major buildings, player position, camera view cone, and current street/area label.
 */
export class MinimapRenderer {
  constructor(canvas, locationLabelEl, minimapData, destinations) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.locationLabelEl = locationLabelEl;
    this.data = minimapData;
    this.destinations = destinations || [];
    this.visible = true;
    this.zoomMeters = 155; // Half-width radius shown in meters
    this._frameSkip = 0;
  }

  setVisible(vis) {
    this.visible = vis;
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

    const px = playerPos.x;
    const pz = playerPos.z;

    const toScreenX = (wx) => cx + (wx - px) * scale;
    const toScreenY = (wz) => cy + (wz - pz) * scale;

    // Background urban slate
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(28, 33, 41, 0.92)';
    ctx.fillRect(0, 0, w, h);

    // 1. Parks & Temple grounds
    for (const pk of this.data.parks || []) {
      const pts = pk.pts;
      if (!pts || pts.length < 3) continue;
      ctx.fillStyle = pk.kind === 'park' ? 'rgba(62, 112, 68, 0.55)' : 'rgba(132, 98, 66, 0.45)';
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 2. Key Landmark & Commercial Buildings
    ctx.fillStyle = 'rgba(84, 94, 108, 0.78)';
    for (const b of this.data.buildings || []) {
      const pts = b.pts;
      if (!pts || pts.length < 3) continue;
      if (Math.abs(pts[0][0] - px) > this.zoomMeters * 1.45 || Math.abs(pts[0][1] - pz) > this.zoomMeters * 1.45) {
        continue;
      }
      if (b.hero) {
        ctx.fillStyle = 'rgba(218, 172, 84, 0.82)';
      } else {
        ctx.fillStyle = 'rgba(84, 95, 110, 0.72)';
      }
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // 3. Roads (real surveyed GSI road geometry)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of this.data.roads || []) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      if (Math.abs(pts[0][0] - px) > this.zoomMeters * 1.6 && Math.abs(pts[pts.length - 1][0] - px) > this.zoomMeters * 1.6) {
        continue;
      }
      ctx.strokeStyle = r.w >= 9.5 ? 'rgba(205, 213, 224, 0.82)' : 'rgba(138, 148, 162, 0.56)';
      ctx.lineWidth = Math.max(1.2 * dpr, r.w * scale * 0.72);
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0][0]), toScreenY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toScreenX(pts[i][0]), toScreenY(pts[i][1]));
      }
      ctx.stroke();
    }

    // 4. JR Ryomo / Tobu Sano Railway Tracks
    ctx.strokeStyle = 'rgba(120, 198, 255, 0.65)';
    ctx.lineWidth = 1.6 * dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    for (const rl of this.data.railways || []) {
      if (rl.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(toScreenX(rl[0][0]), toScreenY(rl[0][1]));
      for (let i = 1; i < rl.length; i++) {
        ctx.lineTo(toScreenX(rl[i][0]), toScreenY(rl[i][1]));
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 5. Landmark Labels on Minimap
    ctx.font = `600 ${Math.round(9.5 * dpr)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lb of this.data.labels || []) {
      const sx = toScreenX(lb.x);
      const sy = toScreenY(lb.z);
      if (sx < 8 || sx > w - 8 || sy < 8 || sy > h - 8) continue;
      ctx.fillStyle = 'rgba(15, 19, 26, 0.75)';
      ctx.fillText(lb.text, sx + 1, sy + 1);
      ctx.fillStyle = 'rgba(245, 240, 225, 0.92)';
      ctx.fillText(lb.text, sx, sy);
    }

    // 6. Camera View Frustum Cone (like Real Tenjin Walk's yellow view cone!)
    const lookAngle = Math.atan2(-Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const coneLen = 34 * dpr;
    const halfSpread = 0.44;
    const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coneLen);
    coneGrad.addColorStop(0, 'rgba(255, 224, 112, 0.55)');
    coneGrad.addColorStop(1, 'rgba(255, 224, 112, 0.0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneLen, lookAngle - halfSpread, lookAngle + halfSpread);
    ctx.closePath();
    ctx.fill();

    // 7. Player Marker Dot & Heading Tick
    const charAngle = Math.atan2(Math.cos(characterYaw), Math.sin(characterYaw));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8 * dpr;
    ctx.fillStyle = '#f5c242';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.3 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(charAngle) * 7.5 * dpr, cy + Math.sin(charAngle) * 7.5 * dpr);
    ctx.stroke();

    // North badge 'N'
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = `700 ${Math.round(9 * dpr)}px sans-serif`;
    ctx.fillText('N', w - 11 * dpr, 11 * dpr);

    // 8. Update live nearest location / street name badge
    if (this.locationLabelEl) {
      this.locationLabelEl.textContent = this._resolveLocationName(px, pz);
    }
  }

  _resolveLocationName(px, pz) {
    let bestLabel = '佐野市 中心市街地';
    let bestDist = Infinity;

    for (const d of this.destinations) {
      const dist = Math.hypot(px - d.x, pz - d.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestLabel = d.name;
      }
    }

    if (bestDist < 85) return bestLabel;
    if (pz < -160) return '城山公園・若松町周辺';
    if (Math.abs(px - (-12)) < 45 && pz >= 0 && pz <= 335) return '駅前通り（佐野駅〜市役所）';
    if (Math.abs(pz - 328) < 42) return '例幣使街道・大町通り';
    if (px < -420 && pz > 420) return '佐野厄除け大師・金井上町周辺';
    if (px < -150 && pz < 260) return '殿町通り・万町周辺';
    return bestLabel;
  }
}

import { loadSanoPois } from './minimap.js';

const DIR_FILTERS = [
  { id: 'all', label: 'すべて' },
  { id: 'areas', label: '主要エリア' },
  { id: 'ramen', label: '佐野らーめん' },
  { id: 'food_sweets', label: 'いもフライ・名物・甘味' },
  { id: 'culture', label: '歴史・観光・寺社' },
  { id: 'town', label: '駅前・商業・公共' },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function matchesDirectoryFilter(poi, filterId) {
  if (filterId === 'all') return true;
  if (filterId === 'areas') return false;
  if (filterId === 'ramen') return poi._catKey === 'ramen';
  if (filterId === 'food_sweets') return poi._catKey === 'imofry' || poi._catKey === 'sweets';
  if (filterId === 'culture') return poi._catKey === 'temple' || poi._catKey === 'park';
  if (filterId === 'town') return poi._catKey === 'retail' || poi._catKey === 'civic';
  return true;
}

/**
 * Mobile-first Dual-Thumb HUD Controller & Sano City Promotion Real Shop Guide:
 *  - Bottom-Left (左下): Dedicated exclusively to the Analog Walking Lever (歩くレバー)
 *  - Bottom-Right (右下): All other controls (目線, 走る, ジャンプ, お店・行き先, 昼/夕/夜, 音, 設定)
 *  - Top-Left beneath minimap: Live proximity real shop promo card (#poi-spot-card)
 *  - Full-canvas multi-touch pointer-isolated drag-to-look (周囲を見渡す)
 */
export class HudController {
  constructor({
    canvas,
    character,
    atmosphere,
    cityManager,
    propsAndLife,
    audio,
    minimap,
    meta,
    onQualityChange,
  }) {
    this.canvas = canvas;
    this.character = character;
    this.atmosphere = atmosphere;
    this.cityManager = cityManager;
    this.propsAndLife = propsAndLife;
    this.audio = audio;
    this.minimap = minimap;
    this.meta = meta;
    this.onQualityChange = onQualityChange;

    this.leverPointerId = null;
    this.leverCenter = { x: 0, y: 0 };
    this.leverMaxRadius = 44;

    this.lookPointerId = null;
    this.lastLookPos = { x: 0, y: 0 };

    this.pois = [];
    this.activeFilter = 'all';
    this.activeSpotPoi = null;
    this._lastSpotId = null;
    this._lastSpotDist = -1;
    this._highlightedPoiId = null;

    this._initDomRefs();
    this._buildFilterChips();
    this._populateDestinations();
    this._bindWalkLever();
    this._bindCameraLookDrag();
    this._bindBottomRightControls();
    this._bindProximityCard();
    this._syncCameraButtons();
    this._loadPoisAsync();
    this._startProximityPolling();

    // Sync HUD button state if user toggles 1st-person via keyboard shortcut (V)
    this.character.onCameraModeChange = (mode) => {
      this._syncCameraButtons();
      if (mode === 'first') this.showToast('目線カメラ（1人称）');
      else if (mode === 'third') this.showToast('街歩きカメラ（3人称）');
    };
  }

  _initDomRefs() {
    this.clockEl = document.getElementById('hud-clock');
    this.toastEl = document.getElementById('hud-toast');

    // Bottom-Left Walking Lever
    this.leverZone = document.getElementById('walk-lever-zone');
    this.leverBase = document.getElementById('walk-lever-base');
    this.leverKnob = document.getElementById('walk-lever-knob');
    this.leverStateLabel = document.getElementById('walk-lever-label');

    // Bottom-Right Action & Menu Controls
    this.btnView = document.getElementById('btn-view');
    this.btnViewLabel = document.getElementById('btn-view-label');
    this.btnJump = document.getElementById('btn-jump');
    this.btnSprint = document.getElementById('btn-sprint');
    this.btnPose = document.getElementById('btn-pose');
    this.btnDest = document.getElementById('btn-dest');
    this.btnTime = document.getElementById('btn-time');
    this.btnTimeLabel = document.getElementById('btn-time-label');
    this.btnAudio = document.getElementById('btn-audio');
    this.btnAudioLabel = document.getElementById('btn-audio-label');
    this.btnSettings = document.getElementById('btn-settings');

    // Top-Left Minimap & Live Proximity Shop Card
    this.minimapCard = document.getElementById('minimap-card');
    this.poiCard = document.getElementById('poi-spot-card');
    this.poiCatEl = document.getElementById('poi-spot-cat');
    this.poiDistEl = document.getElementById('poi-spot-dist');
    this.poiNameEl = document.getElementById('poi-spot-name');
    this.poiAddrEl = document.getElementById('poi-spot-addr');
    this.poiDescEl = document.getElementById('poi-spot-desc');
    this.poiOpenDirBtn = document.getElementById('poi-spot-open-dir');

    // Modals / Sheets
    this.destModal = document.getElementById('modal-destinations');
    this.destFilterBar = document.getElementById('dest-filter-bar');
    this.destCountEl = document.getElementById('dest-count-label');
    this.destList = document.getElementById('destinations-list');
    this.btnCloseDest = document.getElementById('btn-close-dest');

    this.settingsModal = document.getElementById('modal-settings');
    this.btnCloseSettings = document.getElementById('btn-close-settings');
  }

  async _loadPoisAsync() {
    const list = await loadSanoPois();
    this.pois = list;
    if (this.minimap && typeof this.minimap.setPois === 'function') {
      this.minimap.setPois(list);
    }
    this._buildFilterChips();
    this._populateDestinations();
  }

  _startProximityPolling() {
    if (this._poiTimer) clearInterval(this._poiTimer);
    this._poiTimer = setInterval(() => {
      if (document.hidden) return;
      this._updateProximityCard();
    }, 180);
  }

  _updateProximityCard() {
    if (!this.poiCard || !this.pois.length || !this.character?.position) {
      this.poiCard?.classList.add('is-hidden');
      this.activeSpotPoi = null;
      return;
    }

    const px = this.character.position.x;
    const pz = this.character.position.z;
    const camYaw = this.character.cameraYaw ?? 0;
    const fwdX = -Math.sin(camYaw);
    const fwdZ = -Math.cos(camYaw);

    const maxRange = 60.0;
    let bestPoi = null;
    let bestDist = Infinity;
    let bestScore = Infinity;

    for (const poi of this.pois) {
      if (poi._isParking) continue;
      const ax = Number.isFinite(poi.wx) ? poi.wx : poi.x;
      const az = Number.isFinite(poi.wz) ? poi.wz : poi.z;
      const dx = ax - px;
      const dz = az - pz;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange) continue;

      const dot = dist > 0.2 ? (dx * fwdX + dz * fwdZ) / dist : 1.0;
      const score = dist - Math.max(0, dot) * 14.0;
      if (score < bestScore) {
        bestScore = score;
        bestPoi = poi;
        bestDist = dist;
      }
    }

    if (!bestPoi) {
      if (this.activeSpotPoi !== null) {
        this.activeSpotPoi = null;
        this._lastSpotId = null;
        this._lastSpotDist = -1;
        this.poiCard.classList.add('is-hidden');
      }
      return;
    }

    this.activeSpotPoi = bestPoi;
    this.poiCard.classList.remove('is-hidden');

    const roundedDist = Math.max(1, Math.round(bestDist));
    if (bestPoi.id !== this._lastSpotId) {
      this._lastSpotId = bestPoi.id;
      this._lastSpotDist = roundedDist;
      if (this.poiCatEl) {
        this.poiCatEl.textContent = bestPoi._catLabel;
        this.poiCatEl.style.background = bestPoi._catColor;
      }
      if (this.poiNameEl) this.poiNameEl.textContent = bestPoi.name || '';
      if (this.poiAddrEl) {
        this.poiAddrEl.textContent = bestPoi._shortAddr || '';
        this.poiAddrEl.classList.toggle('is-empty', !bestPoi._shortAddr);
      }
      if (this.poiDescEl) {
        const desc = bestPoi.promo_desc || bestPoi.sign_sub || '';
        this.poiDescEl.textContent = desc;
        this.poiDescEl.classList.toggle('is-empty', !desc);
      }
      if (this.poiDistEl) this.poiDistEl.textContent = `${roundedDist}m`;
      this.poiCard.style.setProperty('--poi-accent', bestPoi._catColor || '#e8a832');
    } else if (roundedDist !== this._lastSpotDist) {
      this._lastSpotDist = roundedDist;
      if (this.poiDistEl) this.poiDistEl.textContent = `${roundedDist}m`;
    }
  }

  _bindProximityCard() {
    this.poiCard?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.activeSpotPoi) return;
      if (e.target.closest('#poi-spot-open-dir')) {
        this.openDirectoryForPoi(this.activeSpotPoi);
        return;
      }
      const ax = Number.isFinite(this.activeSpotPoi.wx) ? this.activeSpotPoi.wx : this.activeSpotPoi.x;
      const az = Number.isFinite(this.activeSpotPoi.wz) ? this.activeSpotPoi.wz : this.activeSpotPoi.z;
      this.character.lookAtWorldPoint(ax, az);
      this._syncCameraButtons();
      this.showToast(`「${this.activeSpotPoi.name}」の方を向きました`);
    });

    this.poiOpenDirBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.activeSpotPoi) {
        this.openDirectoryForPoi(this.activeSpotPoi);
      }
    });
  }

  openDirectoryForPoi(poi) {
    this.settingsModal?.classList.add('hidden');
    this.activeFilter = 'all';
    this._highlightedPoiId = poi?.id || null;
    this._buildFilterChips();
    this._populateDestinations();
    this.destModal?.classList.remove('hidden');

    if (poi?.id) {
      requestAnimationFrame(() => {
        const el = document.getElementById(`poi-dir-${poi.id}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  showToast(text) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 2200);
  }

  _buildFilterChips() {
    if (!this.destFilterBar) return;
    const areaCount = (this.meta.destinations || []).length;
    this.destFilterBar.innerHTML = '';

    for (const f of DIR_FILTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip-btn${this.activeFilter === f.id ? ' is-selected' : ''}`;
      let count = 0;
      if (f.id === 'all') {
        count = areaCount + this.pois.filter((p) => !p._isParking).length;
      } else if (f.id === 'areas') {
        count = areaCount;
      } else {
        count = this.pois.filter((p) => !p._isParking && matchesDirectoryFilter(p, f.id)).length;
      }
      btn.textContent = count > 0 ? `${f.label} (${count})` : f.label;
      btn.addEventListener('click', () => {
        this.activeFilter = f.id;
        this._highlightedPoiId = null;
        this._buildFilterChips();
        this._populateDestinations();
      });
      this.destFilterBar.appendChild(btn);
    }
  }

  _populateDestinations() {
    if (!this.destList) return;
    this.destList.innerHTML = '';

    const destinations = this.meta.destinations || [];
    const activePois = this.pois.filter((p) => !p._isParking);
    const showAreas = this.activeFilter === 'all' || this.activeFilter === 'areas';
    const filteredPois = this.activeFilter === 'areas'
      ? []
      : activePois.filter((p) => matchesDirectoryFilter(p, this.activeFilter));

    if (this.destCountEl) {
      if (this.pois.length === 0) {
        this.destCountEl.textContent = `主要エリア ${destinations.length}件`;
      } else {
        const shownCount = (showAreas ? destinations.length : 0) + filteredPois.length;
        this.destCountEl.textContent = `${shownCount}件を表示中`;
      }
    }

    // 1. Signature Sano area fast-travel cards
    if (showAreas && destinations.length > 0) {
      const secHeader = document.createElement('div');
      secHeader.className = 'dest-section-label';
      secHeader.textContent = '主要エリア（定番スタート地点）';
      this.destList.appendChild(secHeader);

      for (const dest of destinations) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dest-item-btn is-area-card';
        btn.id = `dest-btn-${dest.id}`;
        btn.innerHTML = `
          <span class="dest-item-top">
            <span class="dest-cat-badge is-area">主要エリア</span>
          </span>
          <span class="dest-item-title">${escapeHtml(dest.name)}</span>
          <span class="dest-item-sub">${escapeHtml(dest.subtitle)}</span>
        `;
        btn.addEventListener('click', () => {
          this._warpToDestination(dest);
          this._closeModals();
        });
        this.destList.appendChild(btn);
      }
    }

    // 2. Real Sano Shop & Landmark POIs
    if (filteredPois.length > 0) {
      const secHeader = document.createElement('div');
      secHeader.className = 'dest-section-label';
      secHeader.textContent = this.activeFilter === 'all'
        ? `実在のお店・名所（${filteredPois.length}件）`
        : `該当するお店・名所（${filteredPois.length}件）`;
      this.destList.appendChild(secHeader);

      for (const poi of filteredPois) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dest-item-btn is-poi-card${this._highlightedPoiId === poi.id ? ' is-highlighted' : ''}`;
        btn.id = `poi-dir-${poi.id}`;
        const desc = poi.promo_desc || poi.sign_sub || '';
        btn.innerHTML = `
          <span class="dest-item-top">
            <span class="dest-cat-badge" style="background:${escapeHtml(poi._catColor)}">${escapeHtml(poi._catLabel)}</span>
            ${poi._shortAddr ? `<span class="dest-item-addr">${escapeHtml(poi._shortAddr)}</span>` : ''}
          </span>
          <span class="dest-item-title">${escapeHtml(poi.name)}</span>
          ${desc ? `<span class="dest-item-sub dest-item-clamp">${escapeHtml(desc)}</span>` : ''}
        `;
        btn.addEventListener('click', () => {
          this._warpToPoi(poi);
          this._closeModals();
        });
        this.destList.appendChild(btn);
      }
    } else if (this.activeFilter !== 'areas' && this.pois.length > 0) {
      const empty = document.createElement('div');
      empty.className = 'dest-empty-note';
      empty.textContent = 'このカテゴリに該当する登録スポットはありません。';
      this.destList.appendChild(empty);
    }
  }

  async _warpToDestination(dest) {
    this.showToast(`${dest.name} へ移動中…`);
    await this.cityManager.loadInitialAround(dest.x, dest.z);
    this.character.teleportTo(dest.x, dest.z, dest.yaw ?? 0);
    this._syncCameraButtons();
    this.showToast(dest.name);
  }

  async _warpToPoi(poi) {
    this.showToast(`${poi.name} へ移動中…`);

    const ax = Number.isFinite(poi.wx) ? poi.wx : poi.x;
    const az = Number.isFinite(poi.wz) ? poi.wz : poi.z;

    // Determine outward wall normal (pointing from shopfront toward street/sidewalk)
    let nx = Number(poi.nx);
    let nz = Number(poi.nz);
    const nLen = Math.hypot(nx, nz);
    if (Number.isFinite(nLen) && nLen > 0.1) {
      nx /= nLen;
      nz /= nLen;
    } else {
      const dx = this.character.position.x - ax;
      const dz = this.character.position.z - az;
      const d = Math.hypot(dx, dz);
      if (d > 0.5) {
        nx = dx / d;
        nz = dz / d;
      } else {
        nx = 0;
        nz = 1;
      }
    }

    const isTallOrGrand = (Number(poi.levels) || 0) >= 3 || /temple|civic/.test(String(poi.category || ''));
    const hasPrecomputedWarp = Number.isFinite(poi.warpX) && Number.isFinite(poi.warpZ);
    const loadX = hasPrecomputedWarp ? poi.warpX : (ax + nx * 10.5);
    const loadZ = hasPrecomputedWarp ? poi.warpZ : (az + nz * 10.5);

    // Load surrounding chunks FIRST so all building colliders are registered before resolveCollision
    await this.cityManager.loadInitialAround(loadX, loadZ);

    const hasCollision = typeof this.cityManager.resolveCollision === 'function';
    let finalPos = { x: loadX, z: loadZ };
    let facingYaw;
    let idealPitch;

    if (hasPrecomputedWarp) {
      if (hasCollision) {
        finalPos = this.cityManager.resolveCollision(poi.warpX, poi.warpZ, 0.75);
      } else {
        finalPos = { x: poi.warpX, z: poi.warpZ };
      }

      const shift = Math.hypot(finalPos.x - poi.warpX, finalPos.z - poi.warpZ);
      const toShopX = ax - finalPos.x;
      const toShopZ = az - finalPos.z;
      facingYaw = (Number.isFinite(poi.warpYaw) && shift < 0.25)
        ? poi.warpYaw
        : (Math.hypot(toShopX, toShopZ) > 0.2
          ? Math.atan2(toShopX, toShopZ)
          : Math.atan2(-nx, -nz));
      idealPitch = Number.isFinite(poi.warpPitch) ? poi.warpPitch : 0.06;
    } else {
      // Smart fallback spiral search around outward normal using loaded colliders
      const distances = [10.5, 13.0, 8.0, 15.5];
      const anglesDeg = [0, 20, -20, 40, -40, 65, -65, 90, -90, 180];
      const baseAngle = Math.atan2(nx, nz);

      let foundClear = false;
      let bestFallback = null;
      let bestFallbackDist = -1;

      for (const dist of distances) {
        for (const deg of anglesDeg) {
          const ang = baseAngle + (deg * Math.PI) / 180;
          const cx = ax + Math.sin(ang) * dist;
          const cz = az + Math.cos(ang) * dist;
          if (!hasCollision) {
            finalPos = { x: cx, z: cz };
            foundClear = true;
            break;
          }
          const res = this.cityManager.resolveCollision(cx, cz, 0.85);
          if (!res.hit) {
            finalPos = { x: cx, z: cz };
            foundClear = true;
            break;
          }
          const dFromShop = Math.hypot(res.x - ax, res.z - az);
          if (dFromShop > bestFallbackDist) {
            bestFallbackDist = dFromShop;
            bestFallback = res;
          }
        }
        if (foundClear) break;
      }

      if (!foundClear && bestFallback) {
        finalPos = bestFallback;
      }

      // CharacterController.teleportTo(x, z, yaw, pitch) sets cameraYaw = yaw + PI,
      // so camera look-forward (-sin(cameraYaw), -cos(cameraYaw)) = (sin(yaw), cos(yaw)).
      // Setting yaw = atan2(ax - finalX, az - finalZ) aims directly AT the shopfront!
      const toShopX = ax - finalPos.x;
      const toShopZ = az - finalPos.z;
      facingYaw = Math.hypot(toShopX, toShopZ) > 0.2
        ? Math.atan2(toShopX, toShopZ)
        : Math.atan2(-nx, -nz);
      idealPitch = isTallOrGrand ? 0.09 : 0.05;
    }

    this.character.teleportTo(finalPos.x, finalPos.z, facingYaw, idealPitch);
    this._syncCameraButtons();
    this.showToast(`${poi.name}`);
  }

  _syncCameraButtons() {
    const mode = this.character.cameraMode || (this.character.heroViewActive ? 'pose' : 'third');
    const isFirst = mode === 'first';
    const isPose = mode === 'pose';

    this.btnView?.classList.toggle('is-active', isFirst);
    if (this.btnView) {
      this.btnView.setAttribute('aria-pressed', String(isFirst));
    }
    if (this.btnViewLabel) {
      this.btnViewLabel.textContent = isFirst ? '街歩き' : '目線';
    }

    this.btnPose?.classList.toggle('is-active', isPose);
    this.btnPose?.classList.toggle('is-selected', isPose);
  }

  _closeModals() {
    this.destModal?.classList.add('hidden');
    this.settingsModal?.classList.add('hidden');
  }

  _bindWalkLever() {
    if (!this.leverZone || !this.leverBase || !this.leverKnob) return;

    const updateKnob = (clientX, clientY) => {
      const dx = clientX - this.leverCenter.x;
      const dy = clientY - this.leverCenter.y;
      const dist = Math.hypot(dx, dy);
      const maxR = this.leverMaxRadius;
      const clamped = Math.min(dist, maxR);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.leverKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      const nx = kx / maxR;
      const ny = ky / maxR;
      this.character.setLeverInput(nx, ny);

      const mag = clamped / maxR;
      const autoSprint = mag > 0.88 || this.character.sprintLocked;
      this.leverBase.classList.toggle('is-sprinting', mag > 0.15 && autoSprint);
      if (this.leverStateLabel) {
        this.leverStateLabel.textContent = mag < 0.12 ? '歩く' : autoSprint ? '走る' : '歩く';
      }
    };

    const resetKnob = () => {
      this.leverPointerId = null;
      this.leverZone.classList.remove('is-dragging');
      this.leverBase.classList.remove('is-sprinting');
      this.leverKnob.style.transform = 'translate3d(0px, 0px, 0)';
      this.character.setLeverInput(0, 0);
      if (this.leverStateLabel) this.leverStateLabel.textContent = '歩く';
    };

    this.leverZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio.unlockOnGesture();
      if (this.leverPointerId !== null) return;

      this.leverPointerId = e.pointerId;
      this.leverZone.setPointerCapture(e.pointerId);
      this.leverZone.classList.add('is-dragging');

      const rect = this.leverBase.getBoundingClientRect();
      this.leverCenter.x = rect.left + rect.width * 0.5;
      this.leverCenter.y = rect.top + rect.height * 0.5;
      this.leverMaxRadius = Math.max(34, rect.width * 0.36);

      updateKnob(e.clientX, e.clientY);
    });

    this.leverZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.leverPointerId) return;
      e.preventDefault();
      updateKnob(e.clientX, e.clientY);
    });

    const onEnd = (e) => {
      if (e.pointerId !== this.leverPointerId) return;
      resetKnob();
    };
    this.leverZone.addEventListener('pointerup', onEnd);
    this.leverZone.addEventListener('pointercancel', onEnd);
    this.leverZone.addEventListener('lostpointercapture', onEnd);
  }

  _bindCameraLookDrag() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlockOnGesture();
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lastLookPos.x = e.clientX;
      this.lastLookPos.y = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      const dx = e.clientX - this.lastLookPos.x;
      const dy = e.clientY - this.lastLookPos.y;
      this.lastLookPos.x = e.clientX;
      this.lastLookPos.y = e.clientY;

      const sensitivity = window.innerWidth < 768 ? 0.0062 : 0.0045;
      this.character.rotateCamera(dx * sensitivity, dy * sensitivity * 0.78);
    });

    const endLook = (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.canvas.addEventListener('pointerup', endLook);
    this.canvas.addEventListener('pointercancel', endLook);
    this.canvas.addEventListener('lostpointercapture', endLook);
  }

  _bindBottomRightControls() {
    // 1. First-Person Street-View Camera Toggle (目線 / 街歩き)
    this.btnView?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockOnGesture();
      const isFirst = this.character.toggleFirstPersonView();
      this._syncCameraButtons();
      this.showToast(isFirst ? '目線カメラ（1人称・看板を見上げられます）' : '街歩きカメラ（3人称）');
    });

    // 2. Sprint / Run Toggle Button (走る)
    this.btnSprint?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockOnGesture();
      const locked = this.character.toggleSprintLock();
      this.btnSprint.classList.toggle('is-active', locked);
      this.showToast(locked ? '常時ダッシュ：オン' : '常時ダッシュ：オフ');
    });

    // 3. Jump Button (ジャンプ)
    this.btnJump?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio.unlockOnGesture();
      this.character.triggerJump();
    });

    // Optional Pose / View Character Button (人物 / ポーズ — works inside settings or action cluster)
    this.btnPose?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockOnGesture();
      const active = this.character.toggleHeroPoseView();
      this._syncCameraButtons();
      if (active) this._closeModals();
      this.showToast(active ? '人物カメラ＆ポーズ' : '街歩きカメラ（3人称）');
    });

    // 4. Real Shop & Destination Directory (お店・行き先)
    this.btnDest?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.settingsModal?.classList.add('hidden');
      this._highlightedPoiId = null;
      this.destModal?.classList.toggle('hidden');
    });
    this.btnCloseDest?.addEventListener('click', () => this.destModal?.classList.add('hidden'));

    // 5. Day / Dusk / Night Cycle (昼 / 夕 / 夜)
    this.btnTime?.addEventListener('click', (e) => {
      e.stopPropagation();
      const preset = this.atmosphere.cycleMode();
      this._syncTimeUI(preset);
      this.showToast(`時間帯：${preset.label}（${preset.clock}）`);
    });

    // 6. Sound Toggle (音)
    this.btnAudio?.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = this.audio.toggle();
      this.btnAudio.classList.toggle('is-active', on);
      if (this.btnAudioLabel) this.btnAudioLabel.textContent = on ? '音ON' : '音';
      this.showToast(on ? '環境音・足音：オン' : '環境音・足音：オフ');
    });

    // 7. Settings Sheet (設定)
    this.btnSettings?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.destModal?.classList.add('hidden');
      this.settingsModal?.classList.toggle('hidden');
    });
    this.btnCloseSettings?.addEventListener('click', () => this.settingsModal?.classList.add('hidden'));

    // Backdrop tap closes modals
    [this.destModal, this.settingsModal].forEach((modal) => {
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    });

    // Settings Controls: Quality, Crowd, Minimap Toggle, Direct Time Buttons
    document.querySelectorAll('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-quality');
        document.querySelectorAll('[data-quality]').forEach((b) => b.classList.toggle('is-selected', b === btn));
        if (this.onQualityChange) this.onQualityChange(q);
      });
    });

    document.querySelectorAll('[data-crowd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = btn.getAttribute('data-crowd');
        document.querySelectorAll('[data-crowd]').forEach((b) => b.classList.toggle('is-selected', b === btn));
        this.propsAndLife.setCrowdLevel(lvl);
      });
    });

    document.querySelectorAll('[data-time-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.getAttribute('data-time-mode');
        const preset = this.atmosphere.setMode(m);
        this._syncTimeUI(preset);
      });
    });

    const btnToggleMap = document.getElementById('btn-toggle-minimap');
    btnToggleMap?.addEventListener('click', () => {
      const hidden = this.minimapCard.classList.toggle('is-collapsed');
      this.minimap.setVisible(!hidden);
      btnToggleMap.textContent = hidden ? 'オフ' : '表示中';
      btnToggleMap.classList.toggle('is-selected', !hidden);
    });

    // Tapping minimap card toggles compact zoom radius (詳細(店舗) <-> 広域)
    this.minimapCard?.addEventListener('click', () => {
      const isWide = typeof this.minimap.toggleZoom === 'function'
        ? this.minimap.toggleZoom()
        : ((this.minimap.zoomMeters = this.minimap.zoomMeters < 200 ? 290 : 148) >= 200);
      this.showToast(isWide ? 'マップ：広域表示' : 'マップ：詳細（店舗）表示');
    });
  }

  _syncTimeUI(preset) {
    if (this.clockEl) this.clockEl.textContent = preset.clock;
    if (this.btnTimeLabel) this.btnTimeLabel.textContent = preset.label;
    document.querySelectorAll('[data-time-mode]').forEach((b) => {
      b.classList.toggle('is-selected', b.getAttribute('data-time-mode') === preset.id);
    });
  }
}

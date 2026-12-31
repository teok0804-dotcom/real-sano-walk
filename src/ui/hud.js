/**
 * Mobile-first Dual-Thumb HUD Controller:
 *  - Bottom-Left (左下): Dedicated exclusively to the Analog Walking Lever (歩くレバー)
 *  - Bottom-Right (右下): All other controls (目線, 走る, ジャンプ, 行き先, 昼/夕/夜, 音, 設定)
 *  - Top-Left: Clean architectural street/rail minimap with zero shop-info popup cards
 *  - Settings: Opt-in local telemetry toggle (default OFF) + verified safe sidewalk warps
 *  - Full-canvas multi-touch pointer-isolated drag-to-look (周囲を見渡す)
 */

/**
 * Verified walkable sidewalk/plaza warp overrides keyed by destination ID.
 * Keeps every warp outside building footprints and outside road carriageways
 * (verified against public/data/chunks_core.json + chunks_rest.json geometry).
 */
export const SAFE_SIDEWALK_WARPS = Object.freeze({
  sano_station: Object.freeze({ x: -8.4, z: 16.6, yaw: 3.1416 }),
  ekimae_dori: Object.freeze({ x: -15.5, z: 132.0, yaw: 3.06 }),
  city_hall: Object.freeze({ x: -18.0, z: 182.5, yaw: -1.21 }),
  yorozucho_tono: Object.freeze({ x: -233.5, z: 296.5, yaw: -1.62 }),
  ramen_street: Object.freeze({ x: -432.0, z: 297.5, yaw: -1.6 }),
  yakuyoke_daishi: Object.freeze({ x: -599.5, z: 523.5, yaw: -1.55 }),
  shiroyama_park: Object.freeze({ x: -1.5, z: -270.0, yaw: -3.05 }),
  tenmyo_nakacho: Object.freeze({ x: -744.5, z: 454.0, yaw: -1.57 }),
  taisho_dori: Object.freeze({ x: 24.0, z: 18.0, yaw: 1.57 }),
});

/**
 * Additional verified pedestrian-safe district warps appended when absent from meta.destinations.
 */
export const EXTRA_SAFE_DESTINATIONS = Object.freeze([
  Object.freeze({
    id: 'tenmyo_nakacho',
    name: '天明町・中橋エリア',
    subtitle: '佐野ラーメン Ra・日限地蔵尊（涅槃寺）付近の歩行エリア',
    x: -744.5,
    z: 454.0,
    yaw: -1.57,
  }),
  Object.freeze({
    id: 'taisho_dori',
    name: '大正通り・城山入口',
    subtitle: '佐野駅南口東側から大正通り方面の歩行エリア',
    x: 24.0,
    z: 18.0,
    yaw: 1.57,
  }),
]);

/**
 * Resolves a destination entry to verified safe sidewalk/plaza coordinates.
 * Falls back safely to the destination's finite coordinates if no override exists.
 */
export function resolveSafeWarp(dest) {
  if (!dest) return { x: -8.4, z: 16.6, yaw: 3.1416 };
  const override = dest.id ? SAFE_SIDEWALK_WARPS[dest.id] : null;
  const x = override?.x ?? (Number.isFinite(dest.x) ? dest.x : -8.4);
  const z = override?.z ?? (Number.isFinite(dest.z) ? dest.z : 16.6);
  const yaw = override?.yaw ?? (Number.isFinite(dest.yaw) ? dest.yaw : 0);
  return { ...dest, x, z, yaw };
}

export class HudController {
  constructor({
    canvas = null,
    character = null,
    atmosphere = null,
    cityManager = null,
    propsAndLife = null,
    audio = null,
    minimap = null,
    meta = null,
    onQualityChange = null,
    onTelemetryChange = null,
    devTelemetry = null,
    initialTelemetryEnabled = false,
  } = {}) {
    this.canvas = canvas;
    this.character = character;
    this.atmosphere = atmosphere;
    this.cityManager = cityManager;
    this.propsAndLife = propsAndLife;
    this.audio = audio;
    this.minimap = minimap;
    this.meta = meta;
    this.onQualityChange = onQualityChange;
    this.onTelemetryChange = onTelemetryChange;
    this.devTelemetry = devTelemetry;

    // Privacy-first opt-in telemetry / local diagnostics state (strictly default OFF)
    this.telemetryEnabled = Boolean(initialTelemetryEnabled);

    this.leverPointerId = null;
    this.leverCenter = { x: 0, y: 0 };
    this.leverMaxRadius = 44;

    this.lookPointerId = null;
    this.lastLookPos = { x: 0, y: 0 };

    this._initDomRefs();
    this._populateDestinations();
    this._ensureTelemetrySettingRow();
    this._bindWalkLever();
    this._bindCameraLookDrag();
    this._bindBottomRightControls();
    this._syncCameraButtons();
    this._syncTelemetryUI();
    this._syncModalAria();

    // Sync HUD button state if user toggles 1st-person via keyboard shortcut (V)
    if (this.character) {
      this.character.onCameraModeChange = (mode) => {
        this._syncCameraButtons();
        if (mode === 'first') this.showToast('目線カメラ（1人称）');
        else if (mode === 'third') this.showToast('街歩きカメラ（3人称）');
      };
    }
  }

  _initDomRefs() {
    this.clockEl = document.getElementById('hud-clock');
    this.toastEl = document.getElementById('hud-toast');

    // Bottom-Left Walking Lever ONLY (never inject extra cards/buttons here)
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

    // Top-Left Minimap
    this.minimapCard = document.getElementById('minimap-card');

    // Modals / Sheets
    this.destModal = document.getElementById('modal-destinations');
    this.destList = document.getElementById('destinations-list');
    this.btnCloseDest = document.getElementById('btn-close-dest');

    this.settingsModal = document.getElementById('modal-settings');
    this.btnCloseSettings = document.getElementById('btn-close-settings');
    this.btnToggleTelemetry = document.getElementById('btn-toggle-telemetry');
  }

  showToast(text) {
    if (!this.toastEl || !text) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl?.classList.remove('visible');
    }, 2200);
  }

  _getDestinationsList() {
    const base = Array.isArray(this.meta?.destinations) ? this.meta.destinations : [];
    const seenIds = new Set(base.map((d) => d?.id).filter(Boolean));
    const merged = base.map((d) => resolveSafeWarp(d));
    for (const extra of EXTRA_SAFE_DESTINATIONS) {
      if (!seenIds.has(extra.id)) {
        merged.push(resolveSafeWarp(extra));
      }
    }
    return merged;
  }

  _populateDestinations() {
    if (!this.destList) return;
    this.destList.innerHTML = '';

    const destinations = this._getDestinationsList();
    for (const dest of destinations) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dest-item-btn';
      btn.id = `dest-btn-${dest.id}`;
      btn.setAttribute('data-warp-safe', 'true');

      const title = document.createElement('span');
      title.className = 'dest-item-title';
      title.textContent = dest.name;
      btn.appendChild(title);

      if (dest.subtitle) {
        const sub = document.createElement('span');
        sub.className = 'dest-item-sub';
        sub.textContent = dest.subtitle;
        btn.appendChild(sub);
      }

      btn.addEventListener('click', () => {
        this._warpToDestination(dest);
        this._closeModals();
      });
      this.destList.appendChild(btn);
    }
  }

  _ensureTelemetrySettingRow() {
    if (!this.settingsModal) return;
    if (!this.btnToggleTelemetry) {
      const panel = this.settingsModal.querySelector('.sheet-panel');
      if (!panel) return;

      const row = document.createElement('div');
      row.className = 'setting-row';
      row.id = 'setting-row-telemetry';

      const label = document.createElement('span');
      label.className = 'setting-label';
      label.id = 'telemetry-setting-label';
      label.textContent = '診断・テレメトリ表示（任意・初期値オフ）';
      row.appendChild(label);

      const group = document.createElement('div');
      group.className = 'segmented-group';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-toggle-telemetry';
      btn.className = 'seg-btn';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-labelledby', 'telemetry-setting-label');
      btn.setAttribute('aria-describedby', 'telemetry-privacy-note');
      btn.textContent = 'オフ（送信なし）';
      group.appendChild(btn);
      row.appendChild(group);

      const note = document.createElement('p');
      note.id = 'telemetry-privacy-note';
      note.className = 'credit-note';
      note.style.marginTop = '2px';
      note.style.marginBottom = '0';
      note.textContent =
        '外部への個人情報・位置情報の送信は行いません。オン時のみローカル画面上に描画診断を表示します。';
      row.appendChild(note);

      const creditNote = panel.querySelector(':scope > .credit-note');
      if (creditNote) {
        panel.insertBefore(row, creditNote);
      } else {
        panel.appendChild(row);
      }
      this.btnToggleTelemetry = btn;
    }

    this.btnToggleTelemetry?.addEventListener('click', () => {
      this.setTelemetryEnabled(!this.telemetryEnabled);
    });
  }

  setTelemetryEnabled(enabled, { silent = false } = {}) {
    const next = Boolean(enabled);
    this.telemetryEnabled = next;
    this._syncTelemetryUI();
    if (typeof this.onTelemetryChange === 'function') {
      this.onTelemetryChange(next);
    }
    if (typeof this.devTelemetry?.setVisible === 'function') {
      this.devTelemetry.setVisible(next);
    }
    if (!silent) {
      this.showToast(next ? '診断表示：オン（ローカルのみ）' : '診断表示：オフ（送信なし）');
    }
    return this.telemetryEnabled;
  }

  _syncTelemetryUI() {
    if (!this.btnToggleTelemetry) return;
    const on = Boolean(this.telemetryEnabled);
    this.btnToggleTelemetry.setAttribute('aria-pressed', String(on));
    this.btnToggleTelemetry.classList.toggle('is-selected', on);
    this.btnToggleTelemetry.textContent = on ? 'オン（ローカル表示）' : 'オフ（送信なし）';
  }

  async _warpToDestination(dest) {
    const target = resolveSafeWarp(dest);
    this.showToast(`${target.name} へ移動中…`);
    if (typeof this.cityManager?.loadInitialAround === 'function') {
      await this.cityManager.loadInitialAround(target.x, target.z);
    }
    let safeX = target.x;
    let safeZ = target.z;
    if (typeof this.cityManager?.resolveCollision === 'function') {
      const resolved = this.cityManager.resolveCollision(safeX, safeZ, 0.55);
      if (resolved && Number.isFinite(resolved.x) && Number.isFinite(resolved.z)) {
        safeX = resolved.x;
        safeZ = resolved.z;
      }
    }
    this.character?.teleportTo?.(safeX, safeZ, target.yaw ?? 0);
    this._syncCameraButtons();
    this.showToast(target.name);
  }

  _syncCameraButtons() {
    const mode = this.character?.cameraMode || (this.character?.heroViewActive ? 'pose' : 'third');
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
    if (this.btnPose) {
      this.btnPose.setAttribute('aria-pressed', String(isPose));
    }
  }

  _syncModalAria() {
    [this.destModal, this.settingsModal].forEach((modal) => {
      if (!modal) return;
      modal.setAttribute('aria-hidden', String(modal.classList.contains('hidden')));
    });
  }

  _closeModals() {
    this.destModal?.classList.add('hidden');
    this.settingsModal?.classList.add('hidden');
    this._syncModalAria();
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
      this.character?.setLeverInput?.(nx, ny);

      const mag = clamped / maxR;
      const autoSprint = mag > 0.88 || Boolean(this.character?.sprintLocked);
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
      this.character?.setLeverInput?.(0, 0);
      if (this.leverStateLabel) this.leverStateLabel.textContent = '歩く';
    };

    this.leverZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio?.unlockOnGesture?.();
      if (this.leverPointerId !== null) return;

      this.leverPointerId = e.pointerId;
      try {
        this.leverZone.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture edge cases
      }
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
    if (!this.canvas) return;

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio?.unlockOnGesture?.();
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lastLookPos.x = e.clientX;
      this.lastLookPos.y = e.clientY;
      try {
        this.canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture edge cases
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      const dx = e.clientX - this.lastLookPos.x;
      const dy = e.clientY - this.lastLookPos.y;
      this.lastLookPos.x = e.clientX;
      this.lastLookPos.y = e.clientY;

      const sensitivity = window.innerWidth < 768 ? 0.0062 : 0.0045;
      this.character?.rotateCamera?.(dx * sensitivity, dy * sensitivity * 0.78);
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
      this.audio?.unlockOnGesture?.();
      const isFirst = Boolean(this.character?.toggleFirstPersonView?.());
      this._syncCameraButtons();
      this.showToast(isFirst ? '目線カメラ（1人称・看板を見上げられます）' : '街歩きカメラ（3人称）');
    });

    // 2. Sprint / Run Toggle Button (走る)
    this.btnSprint?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio?.unlockOnGesture?.();
      const locked = Boolean(this.character?.toggleSprintLock?.());
      this.btnSprint.classList.toggle('is-active', locked);
      this.btnSprint.setAttribute('aria-pressed', String(locked));
      this.showToast(locked ? '常時ダッシュ：オン' : '常時ダッシュ：オフ');
    });

    // 3. Jump Button (ジャンプ)
    this.btnJump?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio?.unlockOnGesture?.();
      this.character?.triggerJump?.();
    });

    // Optional Pose / View Character Button (人物カメラ＆ポーズ — inside settings sheet)
    this.btnPose?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio?.unlockOnGesture?.();
      const active = Boolean(this.character?.toggleHeroPoseView?.());
      this._syncCameraButtons();
      if (active) this._closeModals();
      this.showToast(active ? '人物カメラ＆ポーズ' : '街歩きカメラ（3人称）');
    });

    // 4. Clean Street & Area Viewpoint Switcher (行き先)
    this.btnDest?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.settingsModal?.classList.add('hidden');
      this.destModal?.classList.toggle('hidden');
      this._syncModalAria();
    });
    this.btnCloseDest?.addEventListener('click', () => {
      this.destModal?.classList.add('hidden');
      this._syncModalAria();
    });

    // 5. Day / Dusk / Night Cycle (昼 / 夕 / 夜)
    this.btnTime?.addEventListener('click', (e) => {
      e.stopPropagation();
      const preset = this.atmosphere?.cycleMode?.();
      if (!preset) return;
      this._syncTimeUI(preset);
      this.showToast(`時間帯：${preset.label}（${preset.clock}）`);
    });

    // 6. Sound Toggle (音)
    this.btnAudio?.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = Boolean(this.audio?.toggle?.());
      this.btnAudio.classList.toggle('is-active', on);
      this.btnAudio.setAttribute('aria-pressed', String(on));
      if (this.btnAudioLabel) this.btnAudioLabel.textContent = on ? '音ON' : '音';
      this.showToast(on ? '環境音・足音：オン' : '環境音・足音：オフ');
    });

    // 7. Settings Sheet (設定)
    this.btnSettings?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.destModal?.classList.add('hidden');
      this.settingsModal?.classList.toggle('hidden');
      this._syncModalAria();
    });
    this.btnCloseSettings?.addEventListener('click', () => {
      this.settingsModal?.classList.add('hidden');
      this._syncModalAria();
    });

    // Backdrop tap closes modals
    [this.destModal, this.settingsModal].forEach((modal) => {
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.add('hidden');
          this._syncModalAria();
        }
      });
    });

    // Escape key closes open sheets
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const destOpen = this.destModal && !this.destModal.classList.contains('hidden');
        const settingsOpen = this.settingsModal && !this.settingsModal.classList.contains('hidden');
        if (destOpen || settingsOpen) {
          this._closeModals();
        }
      }
    });

    // Settings Controls: Quality, Crowd, Minimap Toggle, Direct Time Buttons
    document.querySelectorAll('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-quality');
        document.querySelectorAll('[data-quality]').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
        if (typeof this.onQualityChange === 'function') this.onQualityChange(q);
      });
    });

    document.querySelectorAll('[data-crowd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = btn.getAttribute('data-crowd');
        document.querySelectorAll('[data-crowd]').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
        this.propsAndLife?.setCrowdLevel?.(lvl);
      });
    });

    document.querySelectorAll('[data-time-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.getAttribute('data-time-mode');
        const preset = this.atmosphere?.setMode?.(m);
        if (preset) this._syncTimeUI(preset);
      });
    });

    const btnToggleMap = document.getElementById('btn-toggle-minimap');
    btnToggleMap?.addEventListener('click', () => {
      if (!this.minimapCard) return;
      const hidden = this.minimapCard.classList.toggle('is-collapsed');
      this.minimap?.setVisible?.(!hidden);
      btnToggleMap.textContent = hidden ? 'オフ' : '表示中';
      btnToggleMap.classList.toggle('is-selected', !hidden);
      btnToggleMap.setAttribute('aria-pressed', String(!hidden));
    });

    // Tapping minimap card toggles compact zoom radius (詳細 <-> 広域)
    this.minimapCard?.addEventListener('click', () => {
      if (!this.minimap) return;
      const isWide =
        typeof this.minimap.toggleZoom === 'function'
          ? this.minimap.toggleZoom()
          : (this.minimap.zoomMeters = this.minimap.zoomMeters < 200 ? 290 : 148) >= 200;
      this.showToast(isWide ? 'マップ：広域表示' : 'マップ：詳細表示');
    });
  }

  _syncTimeUI(preset) {
    if (!preset) return;
    if (this.clockEl) this.clockEl.textContent = preset.clock;
    if (this.btnTimeLabel) this.btnTimeLabel.textContent = preset.label;
    document.querySelectorAll('[data-time-mode]').forEach((b) => {
      b.classList.toggle('is-selected', b.getAttribute('data-time-mode') === preset.id);
    });
  }
}

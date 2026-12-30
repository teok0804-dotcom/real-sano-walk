/**
 * Mobile-first Dual-Thumb HUD Controller:
 *  - Bottom-Left (左下): Dedicated exclusively to the Analog Walking Lever (歩くレバー)
 *  - Bottom-Right (右下): All other controls (ジャンプ, 走る, 人物/ポーズ, 行き先, 昼/夕/夜, 音, 設定)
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

    this._initDomRefs();
    this._populateDestinations();
    this._bindWalkLever();
    this._bindCameraLookDrag();
    this._bindBottomRightControls();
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
    this.btnJump = document.getElementById('btn-jump');
    this.btnSprint = document.getElementById('btn-sprint');
    this.btnPose = document.getElementById('btn-pose');
    this.btnDest = document.getElementById('btn-dest');
    this.btnTime = document.getElementById('btn-time');
    this.btnTimeLabel = document.getElementById('btn-time-label');
    this.btnAudio = document.getElementById('btn-audio');
    this.btnAudioLabel = document.getElementById('btn-audio-label');
    this.btnSettings = document.getElementById('btn-settings');

    // Modals / Sheets
    this.destModal = document.getElementById('modal-destinations');
    this.destList = document.getElementById('destinations-list');
    this.btnCloseDest = document.getElementById('btn-close-dest');

    this.settingsModal = document.getElementById('modal-settings');
    this.btnCloseSettings = document.getElementById('btn-close-settings');
    this.minimapCard = document.getElementById('minimap-card');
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

  _populateDestinations() {
    if (!this.destList) return;
    this.destList.innerHTML = '';
    for (const dest of this.meta.destinations || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dest-item-btn';
      btn.id = `dest-btn-${dest.id}`;
      btn.innerHTML = `
        <span class="dest-item-title">${dest.name}</span>
        <span class="dest-item-sub">${dest.subtitle}</span>
      `;
      btn.addEventListener('click', () => {
        this._warpToDestination(dest);
        this._closeModals();
      });
      this.destList.appendChild(btn);
    }
  }

  async _warpToDestination(dest) {
    this.showToast(`${dest.name} へ移動中…`);
    await this.cityManager.loadInitialAround(dest.x, dest.z);
    this.character.teleportTo(dest.x, dest.z, dest.yaw ?? 0);
    this.btnPose.classList.remove('is-active');
    this.showToast(dest.name);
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
    // 1. Jump Button (ジャンプ)
    this.btnJump?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio.unlockOnGesture();
      this.character.triggerJump();
    });

    // 2. Sprint / Run Toggle Button (走る)
    this.btnSprint?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockOnGesture();
      const locked = this.character.toggleSprintLock();
      this.btnSprint.classList.toggle('is-active', locked);
      this.showToast(locked ? '常時ダッシュ：オン' : '常時ダッシュ：オフ');
    });

    // 3. Pose / View Character Button (人物 / ポーズ)
    this.btnPose?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockOnGesture();
      const active = this.character.toggleHeroPoseView();
      this.btnPose.classList.toggle('is-active', active);
      this.showToast(active ? '人物カメラ＆ポーズ' : '通常カメラ');
    });

    // 4. Choose Destination (行き先)
    this.btnDest?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.settingsModal?.classList.add('hidden');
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
      if (this.btnAudioLabel) this.btnAudioLabel.textContent = on ? '音 オン' : '音 オフ';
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

    // Tapping minimap card toggles compact zoom radius (155m <-> 280m wide view)
    this.minimapCard?.addEventListener('click', () => {
      this.minimap.zoomMeters = this.minimap.zoomMeters < 200 ? 285 : 155;
      this.showToast(this.minimap.zoomMeters > 200 ? 'マップ：広域表示' : 'マップ：詳細表示');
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

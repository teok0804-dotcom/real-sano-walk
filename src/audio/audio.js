/**
 * Spatial procedural Web Audio API + MIT `zzfx` micro-synth soundscape for Real Sano Walk.
 *
 * Features:
 * - 100% backward-compatible API with `main.js`, `characterController.js`, and `hud.js`
 *   (`unlockOnGesture`, `setEnabled`, `toggle`, `toggleMute`, `playFootstep`, `playJump`, `playLand`).
 * - Lazy MIT `zzfx` integration (deferred until first user gesture so iOS Safari/Chrome
 *   autoplay rules are respected and Node/Vitest imports never crash on `new AudioContext`).
 * - iOS/Android mobile touch WebAudio unlock using a 1-sample silent buffer + `resume()`.
 * - Distinct footstep surface timbres:
 *     1. `granite` : Sano Station South Exit Plaza pavers
 *     2. `asphalt` : Standard city streets & boulevards
 *     3. `brick`   : Interlocking brick alleys (`駅前一番街`, `ギオン小路`)
 *     4. `gravel`  : Temple stone/gravel `参道` (`佐野厄除け大師`, `孫太郎神社`, `城山公園`)
 * - Spatial street soundscape driven by optional `updateAmbient(dt, playerPos, nightMix)`:
 *     1. Distance-attenuated `おしどり` fountain water cascade around `(-8.4, 9.0)`
 *     2. Authentic Japanese `踏切` railway crossing warning bell (`カン・カン・カン…` ~130 BPM dual-tone)
 *        near all 12 `meta.railwayCrossings`
 *     3. Subtle JR Ryomo Line passing train rail-joint rhythm (`ガタンゴトン`)
 *     4. Distant `佐野厄除け大師` bronze temple bell (`梵鐘`) resonance
 */

// Exact default anchor points from Sano GIS / `public/data/meta.json`
const FOUNTAIN_CENTER = Object.freeze({ x: -8.4, z: 9.0 });
const DAISHI_BELL_POS = Object.freeze({ x: -684.15, z: 589.67 });

// Fallback copy of the 12 in-bounds railway level crossings (`meta.railwayCrossings`)
// in case `setMeta(meta)` or `window.__SANO_WALK__.meta` has not been provided yet.
const DEFAULT_RAILWAY_CROSSINGS = Object.freeze([
  { id: 'rc_02', name: '東武佐野線 踏切（城山公園西・北）', x: -267.87, z: -310.5, line: 'Tobu_Sano' },
  { id: 'rc_03', name: '東武佐野線 踏切（城山公園西・中）', x: -226.99, z: -180.86, line: 'Tobu_Sano' },
  { id: 'rc_04', name: '東武佐野線 踏切（城山公園南西・駅西）', x: -114.94, z: -82.3, line: 'Tobu_Sano' },
  { id: 'rc_05', name: 'JR両毛線 踏切（朝日町・西端）', x: -714.68, z: -17.28, line: 'JR_Ryomo' },
  { id: 'rc_06', name: 'JR両毛線 踏切（朝日町・中）', x: -484.33, z: -25.88, line: 'JR_Ryomo' },
  { id: 'rc_07', name: 'JR両毛線 踏切（主要県道・カワチ薬品西）', x: -345.34, z: -31.85, line: 'JR_Ryomo' },
  { id: 'rc_08', name: 'JR両毛線 踏切（若松町・駅西）', x: -230.66, z: -38.15, line: 'JR_Ryomo' },
  { id: 'rc_09', name: 'JR両毛線 踏切（相生町・駅東）', x: 251.93, z: -54.48, line: 'JR_Ryomo' },
  { id: 'rc_10', name: '東武佐野線 踏切（北東分岐・駅東）', x: 253.45, z: -90.1, line: 'Tobu_Sano' },
  { id: 'rc_11', name: 'JR両毛線 踏切（東端・南線）', x: 415.8, z: -60.39, line: 'JR_Ryomo' },
  { id: 'rc_12', name: '東武佐野線 踏切（東端・北分岐）', x: 410.79, z: -165.41, line: 'Tobu_Sano' },
  { id: 'rc_13', name: '東武佐野線 踏切（上台町南・主要道路）', x: 318.99, z: 749.56, line: 'Tobu_Sano' },
]);

// JR Ryomo Line corridor approximate centerline (`z ≈ -46.5 - x * 0.038`)
function getRyomoTrackZ(x) {
  return -45.5 - x * 0.038;
}

// Authentic Japanese `踏切` crossing bell tempo: ~130 BPM (`カン・カン・カン…`)
const CROSSING_BPM = 130;
const CROSSING_BELL_INTERVAL = 60 / CROSSING_BPM; // ~0.4615s

const TRAIN_CYCLE_SEC = 54.0;
const TRAIN_PASS_DURATION_SEC = 13.0;
const DAISHI_BELL_INTERVAL_SEC = 42.0;

/**
 * Pure surface classification from Sano world coordinates `(x, z)`.
 * Exported for deterministic unit testing.
 *
 * @param {number} x
 * @param {number} z
 * @returns {'granite'|'brick'|'gravel'|'asphalt'}
 */
export function detectSanoGroundSurface(x = 0, z = 0) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'asphalt';

  // 1. Sano Yakuyoke Daishi temple grounds (`参道` stone & raked gravel)
  if (x >= -736 && x <= -530 && z >= 516 && z <= 669) {
    return 'gravel';
  }
  // 2. Magotaro Shrine grounds (`孫太郎神社`)
  if (x >= -166 && x <= -140 && z >= 84 && z <= 113) {
    return 'gravel';
  }
  // 3. Shiroyama Park historic earthen/gravel paths (`城山公園`)
  if (z <= -145 && x >= -135 && x <= 145) {
    return 'gravel';
  }
  // 4. Interlocking brick alleys (`駅前一番街` & `ギオン小路`)
  if (x >= -65 && x <= -7 && z >= 76.5 && z <= 84.8) {
    return 'brick';
  }
  if (x >= -175 && x <= -156 && z >= 158 && z <= 305) {
    return 'brick';
  }
  // 5. Sano Station South Exit Plaza granite pavers
  if (x >= -54 && x <= 38 && z >= -26 && z <= 33) {
    return 'granite';
  }
  return 'asphalt';
}

export class ProceduralAudioSystem {
  constructor(meta = null) {
    this.ctx = null;
    this.enabled = false; // Default muted with clear 1-tap toggle on bottom-right (mobile friendly!)
    this.masterGain = null;
    this.ambientGain = null;
    this.fountainGain = null;
    this.fountainPanner = null;
    this.trainRumbleGain = null;
    this.trainRumbleFilter = null;
    this.trainPanner = null;

    this.stepToggle = false;
    this._unlocked = false;
    this._touchListenersBound = false;
    this._visibilityListenerBound = false;

    // MIT `zzfx` lazy synth handle & cached PCM sample buffers
    this._zzfx = null;
    this._zzfxLoading = false;
    this._zzfxBuffers = new Map();

    // Spatial soundscape state
    this._crossings = [];
    this._hasCustomMeta = false;
    this._fountainPos = { ...FOUNTAIN_CENTER };
    this._templeBellPos = { ...DAISHI_BELL_POS };
    this._lastPlayerPos = { x: FOUNTAIN_CENTER.x, y: 0, z: 16.6 };
    this._lastListenerYaw = 0;

    // Timers for rhythmic streetscape events
    this._ambientClock = 0;
    this._crossingTimer = 0;
    this._crossingStrikeToggle = false;
    this._trainTimer = 8.0; // First distant pass arrives gracefully after ~8s
    this._trainJointTimer = 0;
    this._trainJointStep = 0;
    this._trainDir = 1; // +1 = Eastbound, -1 = Westbound
    this._bellTimer = 18.0; // First distant bronze temple bell after ~18s

    if (meta) {
      this.setMeta(meta);
    } else {
      this._crossings = DEFAULT_RAILWAY_CROSSINGS.map((c) => ({ ...c }));
    }

    this._bindMobileUnlockListeners();
  }

  /**
   * Supply world metadata (`meta.railwayCrossings`, optional fountain/temple anchors).
   */
  setMeta(meta) {
    if (!meta || typeof meta !== 'object') return;
    if (Array.isArray(meta.railwayCrossings) && meta.railwayCrossings.length > 0) {
      this._crossings = meta.railwayCrossings
        .filter((c) => c && c.inside_bounds !== false && Number.isFinite(c.x) && Number.isFinite(c.z))
        .map((c) => ({ id: c.id, name: c.name, x: c.x, z: c.z, line: c.line }));
      this._hasCustomMeta = true;
    }
  }

  setCrossings(crossings) {
    if (!Array.isArray(crossings)) return;
    this._crossings = crossings
      .filter((c) => c && Number.isFinite(c.x) && Number.isFinite(c.z))
      .map((c) => ({ id: c.id, name: c.name, x: c.x, z: c.z, line: c.line }));
    this._hasCustomMeta = true;
  }

  _getCrossings() {
    if (
      !this._hasCustomMeta &&
      typeof window !== 'undefined' &&
      Array.isArray(window.__SANO_WALK__?.meta?.railwayCrossings)
    ) {
      this.setMeta(window.__SANO_WALK__.meta);
    }
    return this._crossings;
  }

  _bindMobileUnlockListeners() {
    if (typeof window === 'undefined' || this._touchListenersBound) return;
    this._touchListenersBound = true;

    const onFirstGesture = () => {
      this._performSilentUnlock();
      if (this._unlocked) {
        window.removeEventListener('pointerdown', onFirstGesture, true);
        window.removeEventListener('touchstart', onFirstGesture, true);
        window.removeEventListener('touchend', onFirstGesture, true);
        window.removeEventListener('keydown', onFirstGesture, true);
      }
    };

    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchend', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });

    if (typeof document !== 'undefined' && !this._visibilityListenerBound) {
      this._visibilityListenerBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.enabled && this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  /**
   * iOS Safari & Android Chrome silent-buffer unlock executed on first pointer/touch event.
   */
  _performSilentUnlock() {
    if (!this.ctx) {
      if (!this.enabled) return false;
      this._ensureContext();
    }
    const ctx = this.ctx;
    if (!ctx) return false;
    try {
      const silentBuf = ctx.createBuffer(1, 1, Math.min(22050, ctx.sampleRate || 22050));
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      if (typeof src.start === 'function') src.start(0);
      else if (typeof src.noteOn === 'function') src.noteOn(0);
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      this._unlocked = true;
      this._loadZzfxLazy();
      return true;
    } catch {
      return false;
    }
  }

  _createPanner() {
    if (!this.ctx) return null;
    if (typeof this.ctx.createStereoPanner === 'function') {
      return this.ctx.createStereoPanner();
    }
    return null;
  }

  _connectSpatial(node, pan = 0, target = null) {
    const dest = target || this.masterGain || this.ctx?.destination;
    if (!dest) return node;
    const panner = this._createPanner();
    if (panner) {
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
      return panner;
    }
    node.connect(dest);
    return node;
  }

  _computeSpatialAttenuation(srcX, srcZ, listenerPos, maxDist, refDist = 4.0) {
    const dx = srcX - listenerPos.x;
    const dz = srcZ - listenerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= maxDist) {
      return { dist, gain: 0, pan: 0 };
    }
    // Smooth inverse-distance rolloff tapering cleanly to 0 at maxDist
    const inv = refDist / Math.max(refDist, dist);
    const fade = Math.max(0, 1 - dist / maxDist);
    const gain = Math.min(1, inv * fade * fade * 1.35);

    // Compute stereo pan relative to listener camera yaw
    // Yaw convention (`characterController.js`): yaw=0 faces +Z (South), +yaw rotates toward +X (East)
    const yaw = this._getListenerYaw();
    const rightX = -Math.cos(yaw);
    const rightZ = Math.sin(yaw);
    const invDist = dist > 0.001 ? 1 / dist : 0;
    const pan = (dx * rightX + dz * rightZ) * invDist * Math.min(1, dist / 6.0);
    return { dist, gain, pan: Math.max(-0.92, Math.min(0.92, pan)) };
  }

  _getListenerYaw() {
    if (typeof window !== 'undefined' && Number.isFinite(window.__SANO_WALK__?.character?.cameraYaw)) {
      this._lastListenerYaw = window.__SANO_WALK__.character.cameraYaw;
    }
    return this._lastListenerYaw;
  }

  _ensureContext() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 1.0 : 0.0;
      this.masterGain.connect(this.ctx.destination);
      this._startAmbientBed();
      this._startFountainLoop();
      this._startTrainRumbleBed();
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._unlocked) {
      this._performSilentUnlock();
    }
    this._loadZzfxLazy();
    return this.ctx;
  }

  /**
   * Lazily loads MIT `zzfx` ONLY after our own `AudioContext` exists so:
   *  - Node/Vitest environments without `AudioContext` never crash on import
   *  - Mobile browsers never spawn a pre-gesture suspended context at page load
   *  - Generated PCM buffers route through our single spatial master gain bus
   */
  _loadZzfxLazy() {
    if (this._zzfx || this._zzfxLoading || !this.ctx || typeof window === 'undefined') return;
    this._zzfxLoading = true;
    import('zzfx')
      .then((mod) => {
        const zzfxObj = mod?.ZZFX;
        if (zzfxObj && typeof zzfxObj.buildSamples === 'function') {
          const prevCtx = zzfxObj.audioContext;
          zzfxObj.audioContext = this.ctx;
          zzfxObj.sampleRate = this.ctx.sampleRate || 44100;
          if (prevCtx && prevCtx !== this.ctx && typeof prevCtx.close === 'function') {
            prevCtx.close().catch(() => {});
          }
          this._zzfx = zzfxObj;
          this._prewarmZzfxBuffers();
        }
      })
      .catch(() => {
        // Pure WebAudio synthesis fallback remains active if zzfx fails to load
      })
      .finally(() => {
        this._zzfxLoading = false;
      });
  }

  _buildZzfxAudioBuffer(cacheKey, params) {
    if (!this._zzfx || !this.ctx) return null;
    if (this._zzfxBuffers.has(cacheKey)) return this._zzfxBuffers.get(cacheKey);
    try {
      const samples = this._zzfx.buildSamples(...params);
      if (!samples?.length) return null;
      const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
      buf.getChannelData(0).set(samples);
      this._zzfxBuffers.set(cacheKey, buf);
      return buf;
    } catch {
      return null;
    }
  }

  _prewarmZzfxBuffers() {
    if (!this._zzfx || !this.ctx) return;
    // Pre-build crisp alternating footstep & movement micro-synth buffers
    // ZzFX params: [vol, rand, freq, att, sus, rel, shape, shapeCurve, slide, dSlide, pJump, pJumpT, rep, noise, mod, bitC, delay, susVol, decay, trem, filter]
    this._buildZzfxAudioBuffer(
      'jump',
      [0.16, 0.04, 155, 0.004, 0.02, 0.09, 0, 1.0, 9.5, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0.02, 0, 900],
    );
    this._buildZzfxAudioBuffer(
      'land_asphalt',
      [0.22, 0.05, 112, 0.002, 0.01, 0.075, 1, 1.2, -11, 0, 0, 0, 0, 0.35, 0, 0, 0, 0.6, 0.02, 0, 520],
    );
    this._buildZzfxAudioBuffer(
      'land_granite',
      [0.2, 0.05, 165, 0.001, 0.006, 0.055, 1, 1.0, -9, 0, 0, 0, 0, 0.45, 0, 0, 0, 0.55, 0.015, 0, 1450],
    );
    this._buildZzfxAudioBuffer(
      'step_granite_a',
      [0.14, 0.06, 980, 0.001, 0.004, 0.036, 4, 1.3, -12, 0, 0, 0, 0, 0.85, 0, 0, 0, 0.4, 0.01, 0, -1150],
    );
    this._buildZzfxAudioBuffer(
      'step_granite_b',
      [0.14, 0.06, 1120, 0.001, 0.004, 0.034, 4, 1.3, -10, 0, 0, 0, 0, 0.82, 0, 0, 0, 0.4, 0.01, 0, -1280],
    );
    this._buildZzfxAudioBuffer(
      'step_brick_a',
      [0.16, 0.05, 360, 0.002, 0.005, 0.048, 1, 1.1, -8, 0, 0, 0, 0, 0.72, 0, 0, 0, 0.45, 0.014, 0, 860],
    );
    this._buildZzfxAudioBuffer(
      'step_brick_b',
      [0.16, 0.05, 415, 0.002, 0.005, 0.046, 1, 1.1, -9, 0, 0, 0, 0, 0.68, 0, 0, 0, 0.45, 0.014, 0, 920],
    );
    this._buildZzfxAudioBuffer(
      'step_asphalt_a',
      [0.14, 0.05, 290, 0.002, 0.006, 0.052, 4, 1.5, -5, 0, 0, 0, 0, 0.9, 0, 0, 0, 0.35, 0.016, 0, 680],
    );
    this._buildZzfxAudioBuffer(
      'step_asphalt_b',
      [0.14, 0.05, 325, 0.002, 0.006, 0.05, 4, 1.5, -5, 0, 0, 0, 0, 0.9, 0, 0, 0, 0.35, 0.016, 0, 740],
    );
    this._buildZzfxAudioBuffer(
      'step_gravel_a',
      [0.13, 0.08, 1850, 0.003, 0.014, 0.068, 4, 1.0, -4, 0, 0, 0, 0, 1.8, 0, 0.08, 0, 0.45, 0.025, 0, -1800],
    );
    this._buildZzfxAudioBuffer(
      'step_gravel_b',
      [
        0.13, 0.08, 2120, 0.003, 0.012, 0.064, 4, 1.0, -5, 0, 0, 0, 0, 1.85, 0, 0.08, 0, 0.45, 0.022, 0,
        -1950,
      ],
    );
  }

  _playBuffer(buf, gainVal = 0.25, playbackRate = 1.0, pan = 0) {
    if (!buf || !this.ctx || !this.masterGain) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    src.connect(g);
    this._connectSpatial(g, pan, this.masterGain);
    src.start(this.ctx.currentTime);
    return true;
  }

  unlockOnGesture() {
    if (this.enabled) {
      this._ensureContext();
      this._performSilentUnlock();
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) {
      const ctx = this._ensureContext();
      if (ctx) {
        if (this.masterGain) {
          this.masterGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.06);
        }
        if (this.ambientGain) {
          this.ambientGain.gain.setTargetAtTime(0.042, ctx.currentTime, 0.16);
        }
      }
    } else if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(0.0, now, 0.06);
      if (this.ambientGain) this.ambientGain.gain.setTargetAtTime(0.0, now, 0.08);
      if (this.fountainGain) this.fountainGain.gain.setTargetAtTime(0.0, now, 0.08);
      if (this.trainRumbleGain) this.trainRumbleGain.gain.setTargetAtTime(0.0, now, 0.08);
    }
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  /**
   * Alias for callers invoking `toggleMute()`. Returns new `enabled` boolean.
   */
  toggleMute() {
    return this.toggle();
  }

  isMuted() {
    return !this.enabled;
  }

  _createPinkNoiseBuffer(seconds = 2.0) {
    const ctx = this.ctx;
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      ch[i] = (b0 + b1 + b2) * 0.35;
    }
    return buf;
  }

  _startAmbientBed() {
    const ctx = this.ctx;
    if (!ctx) return;

    const src = ctx.createBufferSource();
    src.buffer = this._createPinkNoiseBuffer(2.5);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 410;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = this.enabled ? 0.042 : 0.0;

    src.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain || ctx.destination);
    src.start();
  }

  /**
   * Spatial continuous water cascade for the `おしどり` fountain at `(-8.4, 9.0)`.
   */
  _startFountainLoop() {
    const ctx = this.ctx;
    if (!ctx) return;

    const waterLen = Math.floor(ctx.sampleRate * 3.0);
    const buf = ctx.createBuffer(1, waterLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < waterLen; i++) {
      const t = i / ctx.sampleRate;
      const white = Math.random() * 2 - 1;
      // Gentle babble envelope using two irrational LFOs
      const ripple = 0.78 + 0.14 * Math.sin(t * Math.PI * 2 * 1.33) + 0.08 * Math.sin(t * Math.PI * 2 * 2.67);
      lp = lp * 0.72 + white * 0.28;
      const spray = white - lp;
      ch[i] = (lp * 0.55 + spray * 0.45) * ripple * 0.55;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bodyBand = ctx.createBiquadFilter();
    bodyBand.type = 'bandpass';
    bodyBand.frequency.value = 880;
    bodyBand.Q.value = 0.65;

    const highShelf = ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 2600;
    highShelf.gain.value = -3.5;

    this.fountainGain = ctx.createGain();
    this.fountainGain.gain.value = 0.0;

    src.connect(bodyBand);
    bodyBand.connect(highShelf);
    highShelf.connect(this.fountainGain);

    this.fountainPanner = this._connectSpatial(this.fountainGain, 0, this.masterGain);
    src.start();
  }

  /**
   * Filtered rail-rumble bed for passing JR Ryomo Line trains.
   */
  _startTrainRumbleBed() {
    const ctx = this.ctx;
    if (!ctx) return;

    const src = ctx.createBufferSource();
    src.buffer = this._createPinkNoiseBuffer(2.0);
    src.loop = true;

    this.trainRumbleFilter = ctx.createBiquadFilter();
    this.trainRumbleFilter.type = 'lowpass';
    this.trainRumbleFilter.frequency.value = 180;
    this.trainRumbleFilter.Q.value = 1.1;

    this.trainRumbleGain = ctx.createGain();
    this.trainRumbleGain.gain.value = 0.0;

    src.connect(this.trainRumbleFilter);
    this.trainRumbleFilter.connect(this.trainRumbleGain);
    this.trainPanner = this._connectSpatial(this.trainRumbleGain, 0, this.masterGain);
    src.start();
  }

  /**
   * Authentic Japanese `踏切` crossing bell chime (`カン・カン・カン…` dual-tone ~130 BPM).
   */
  _playCrossingBellStrike(gainVal, pan) {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || gainVal <= 0.002) return;
    const now = ctx.currentTime;
    this._crossingStrikeToggle = !this._crossingStrikeToggle;

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(gainVal, now);
    this._connectSpatial(bus, pan, this.masterGain);

    // Classic Japanese electronic/electromagnetic `踏切` dual-tone metallic partials
    const detuneShift = this._crossingStrikeToggle ? 1.0 : 1.006;
    const partials = [
      { freq: 726 * detuneShift, amp: 0.48, dur: 0.36, type: 'sine' },
      { freq: 768 * detuneShift, amp: 0.44, dur: 0.34, type: 'sine' },
      { freq: 1492 * detuneShift, amp: 0.16, dur: 0.22, type: 'triangle' },
      { freq: 2265 * detuneShift, amp: 0.08, dur: 0.14, type: 'sine' },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.amp, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
      osc.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + p.dur + 0.02);
    }
  }

  /**
   * Subtle JR Ryomo Line passing rail-joint thump (`ガタン・ゴトン`).
   */
  _playTrainRailJoint(gainVal, pan, isDoubleOffset = false) {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || gainVal <= 0.002) return;
    const now = ctx.currentTime + (isDoubleOffset ? 0.115 : 0.0);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDoubleOffset ? 84 : 96, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.075);

    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(g);
    this._connectSpatial(g, pan, this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Distant `佐野厄除け大師` bronze temple bell (`梵鐘`) strike with long beating overtones.
   */
  _playTempleBellStrike(gainVal, pan, dist) {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || gainVal <= 0.001) return;
    const now = ctx.currentTime;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    // Natural air absorption darkens high bronze partials over hundreds of meters
    lpf.frequency.value = Math.max(420, 2100 - dist * 3.1);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(gainVal, now);
    lpf.connect(bus);
    this._connectSpatial(bus, pan, this.masterGain);

    // Classic Japanese bonsho partial ratios (~1 : 2 : 2.38 : 3.01 : 4.02 : 5.2)
    const baseFreq = 112.0;
    const partials = [
      { f: baseFreq, a: 0.56, d: 9.2 },
      { f: baseFreq * 1.007, a: 0.28, d: 8.6 }, // Authentic slow beating (`うなり`)
      { f: baseFreq * 2.002, a: 0.34, d: 6.4 },
      { f: baseFreq * 2.385, a: 0.22, d: 4.5 },
      { f: baseFreq * 3.012, a: 0.12, d: 3.1 },
      { f: baseFreq * 4.018, a: 0.06, d: 2.0 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.f, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.a, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.d);
      osc.connect(g);
      g.connect(lpf);
      osc.start(now);
      osc.stop(now + p.d + 0.1);
    }
  }

  /**
   * Optional per-frame spatial soundscape hook (`updateAmbient(dt, playerPos, nightMix)`).
   * Safe to call every frame even when muted (updates internal timers cheaply with zero allocations).
   *
   * @param {number} dt Delta time in seconds.
   * @param {{x:number,y?:number,z:number}} playerPos Listener world coordinates.
   * @param {number} [nightMix=0] Atmosphere night blend (`0..1`).
   */
  updateAmbient(dt, playerPos = null, nightMix = 0) {
    const safeDt = Math.min(Math.max(Number(dt) || 0, 0), 0.15);
    if (safeDt <= 0) return;

    if (playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)) {
      this._lastPlayerPos.x = playerPos.x;
      this._lastPlayerPos.y = Number.isFinite(playerPos.y) ? playerPos.y : 0;
      this._lastPlayerPos.z = playerPos.z;
    }

    this._ambientClock += safeDt;
    this._trainTimer = (this._trainTimer + safeDt) % TRAIN_CYCLE_SEC;
    this._bellTimer += safeDt;

    const isTrainPassing = this._trainTimer < TRAIN_PASS_DURATION_SEC;
    const trainProgress = isTrainPassing ? this._trainTimer / TRAIN_PASS_DURATION_SEC : 0;
    if (this._trainTimer < safeDt) {
      this._trainDir = -this._trainDir;
    }

    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const pos = this._lastPlayerPos;
    const now = this.ctx.currentTime;

    // 1. Subtle night/day ambient wind shift
    if (this.ambientGain) {
      const targetWind = 0.044 - Math.min(1, Math.max(0, nightMix)) * 0.014;
      this.ambientGain.gain.setTargetAtTime(targetWind, now, 0.25);
    }

    // 2. Spatial `おしどり` fountain water cascade at (-8.4, 9.0)
    if (this.fountainGain) {
      const fAtten = this._computeSpatialAttenuation(
        this._fountainPos.x,
        this._fountainPos.z,
        pos,
        46.0,
        4.5,
      );
      this.fountainGain.gain.setTargetAtTime(fAtten.gain * 0.145, now, 0.12);
      if (this.fountainPanner?.pan) {
        this.fountainPanner.pan.setTargetAtTime(fAtten.pan, now, 0.08);
      }
    }

    // 3. JR Ryomo Line passing train rumble + rail-joint rhythm (`ガタン・ゴトン`)
    const trainX = this._trainDir > 0 ? -780 + trainProgress * 1560 : 780 - trainProgress * 1560;
    const trainZ = getRyomoTrackZ(trainX);
    const tAtten = isTrainPassing
      ? this._computeSpatialAttenuation(trainX, trainZ, pos, 260.0, 26.0)
      : { dist: 9999, gain: 0, pan: 0 };

    if (this.trainRumbleGain) {
      this.trainRumbleGain.gain.setTargetAtTime(tAtten.gain * 0.11, now, 0.15);
      if (this.trainRumbleFilter) {
        this.trainRumbleFilter.frequency.setTargetAtTime(140 + tAtten.gain * 240, now, 0.15);
      }
      if (this.trainPanner?.pan) {
        this.trainPanner.pan.setTargetAtTime(tAtten.pan, now, 0.08);
      }
    }

    if (isTrainPassing && tAtten.gain > 0.025) {
      this._trainJointTimer += safeDt;
      if (this._trainJointTimer >= 0.42) {
        this._trainJointTimer -= 0.42;
        this._trainJointStep += 1;
        this._playTrainRailJoint(tAtten.gain * 0.09, tAtten.pan, false);
        if (this._trainJointStep % 2 === 0) {
          this._playTrainRailJoint(tAtten.gain * 0.075, tAtten.pan, true);
        }
      }
    } else {
      this._trainJointTimer = 0;
    }

    // 4. Authentic Japanese `踏切` crossing bell (`カン・カン・カン…` ~130 BPM) near all 12 crossings
    let nearestCrossing = null;
    let nearestDistSq = Infinity;
    const crossings = this._getCrossings();
    for (let i = 0; i < crossings.length; i++) {
      const c = crossings[i];
      const dx = c.x - pos.x;
      const dz = c.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        nearestCrossing = c;
      }
    }

    const nearestDist = Math.sqrt(nearestDistSq);
    const shouldRingCrossing =
      nearestCrossing && nearestDist < 95.0 && (isTrainPassing || nearestDist < 28.0); // Always gently active right beside a crossing gate

    if (shouldRingCrossing) {
      this._crossingTimer += safeDt;
      if (this._crossingTimer >= CROSSING_BELL_INTERVAL) {
        this._crossingTimer -= CROSSING_BELL_INTERVAL;
        const cAtten = this._computeSpatialAttenuation(nearestCrossing.x, nearestCrossing.z, pos, 95.0, 7.0);
        // Slightly gentler if no train is passing right now
        const activeScale = isTrainPassing ? 0.13 : 0.075;
        this._playCrossingBellStrike(cAtten.gain * activeScale, cAtten.pan);
      }
    } else {
      this._crossingTimer = CROSSING_BELL_INTERVAL * 0.85;
    }

    // 5. Distant `佐野厄除け大師` bronze temple bell (`梵鐘`) resonance
    if (this._bellTimer >= DAISHI_BELL_INTERVAL_SEC) {
      this._bellTimer = 0;
      const bAtten = this._computeSpatialAttenuation(
        this._templeBellPos.x,
        this._templeBellPos.z,
        pos,
        620.0,
        24.0,
      );
      if (bAtten.gain > 0.015) {
        const nightBoost = 1.0 + Math.min(1, Math.max(0, nightMix)) * 0.35;
        this._playTempleBellStrike(bAtten.gain * 0.14 * nightBoost, bAtten.pan, bAtten.dist);
      }
    }
  }

  /**
   * Surface-aware procedural footstep sound.
   * Preserves original signature `playFootstep(isRunning = false)`.
   */
  playFootstep(isRunning = false, surfaceOverride = null) {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    this.stepToggle = !this.stepToggle;
    const surface = surfaceOverride || detectSanoGroundSurface(this._lastPlayerPos.x, this._lastPlayerPos.z);

    // Prefer MIT `zzfx` synthesized buffers when loaded
    const key = `step_${surface}_${this.stepToggle ? 'a' : 'b'}`;
    const zBuf = this._zzfxBuffers.get(key);
    if (zBuf) {
      const rate = (isRunning ? 1.1 : 0.98) + (Math.random() * 0.08 - 0.04);
      const vol = (isRunning ? 0.34 : 0.23) * (surface === 'gravel' ? 0.85 : 1.0);
      if (this._playBuffer(zBuf, vol, rate, this.stepToggle ? 0.08 : -0.08)) {
        return;
      }
    }

    // Pure WebAudio surface-specific fallback (instant even on very first tap before lazy zzfx loads)
    const now = ctx.currentTime;
    const dur =
      surface === 'gravel'
        ? isRunning
          ? 0.085
          : 0.105
        : surface === 'granite'
          ? isRunning
            ? 0.042
            : 0.05
          : isRunning
            ? 0.055
            : 0.068;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.pow(1 - i / data.length, surface === 'gravel' ? 1.65 : 2.4);
      const grit = surface === 'gravel' ? (Math.random() > 0.45 ? 1.0 : 0.35) : 1.0;
      data[i] = (Math.random() * 2 - 1) * env * grit;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const baseFreqMap = {
      granite: isRunning ? 1580 : 1380,
      brick: isRunning ? 740 : 620,
      gravel: isRunning ? 3200 : 2700,
      asphalt: isRunning ? 920 : 720,
    };
    const qMap = { granite: 2.2, brick: 1.9, gravel: 0.9, asphalt: 1.4 };
    bp.frequency.value = (baseFreqMap[surface] || 720) + (this.stepToggle ? 55 : -45);
    bp.Q.value = qMap[surface] || 1.4;

    const gain = ctx.createGain();
    const peak = isRunning ? 0.145 : 0.095;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    this._connectSpatial(gain, this.stepToggle ? 0.08 : -0.08, this.masterGain);
    noise.start(now);

    // Subtle shoe-heel knock on granite & brick
    if (surface === 'granite' || surface === 'brick') {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      const f0 = surface === 'granite' ? 210 : 148;
      osc.frequency.setValueAtTime(f0 + (this.stepToggle ? 12 : -8), now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.032);
      og.gain.setValueAtTime(isRunning ? 0.065 : 0.042, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      osc.connect(og);
      this._connectSpatial(og, this.stepToggle ? 0.08 : -0.08, this.masterGain);
      osc.start(now);
      osc.stop(now + 0.04);
    }
  }

  playJump() {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const zBuf = this._zzfxBuffers.get('jump');
    if (zBuf && this._playBuffer(zBuf, 0.28, 1.0, 0)) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.09);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLand(surfaceOverride = null) {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const surface = surfaceOverride || detectSanoGroundSurface(this._lastPlayerPos.x, this._lastPlayerPos.z);
    const zBuf = this._zzfxBuffers.get(surface === 'granite' ? 'land_granite' : 'land_asphalt');
    if (zBuf && this._playBuffer(zBuf, 0.34, surface === 'brick' ? 1.12 : 1.0, 0)) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(surface === 'granite' ? 145 : 115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.masterGain || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  dispose() {
    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.ambientGain = null;
    this.fountainGain = null;
    this.trainRumbleGain = null;
    this._zzfxBuffers.clear();
  }
}

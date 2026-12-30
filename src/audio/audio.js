/**
 * Zero-asset procedural Web Audio API soundscape & footstep synthesizer.
 * Unlocks automatically on first touch/pointer gesture for mobile Safari & Chrome.
 */
export class ProceduralAudioSystem {
  constructor() {
    this.ctx = null;
    this.enabled = false; // Default muted with clear 1-tap toggle on bottom-right (mobile friendly!)
    this.ambientGain = null;
    this.stepToggle = false;
    this._unlocked = false;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this._startAmbientBed();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._unlocked = true;
    return this.ctx;
  }

  unlockOnGesture() {
    if (this.enabled) {
      this._ensureContext();
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) {
      const ctx = this._ensureContext();
      if (ctx && this.ambientGain) {
        this.ambientGain.gain.setTargetAtTime(0.045, ctx.currentTime, 0.15);
      }
    } else if (this.ctx && this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.08);
    }
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  _startAmbientBed() {
    const ctx = this.ctx;
    if (!ctx) return;

    // Gentle filtered pink-ish city breeze buffer (2 seconds loop)
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const buf = ctx.createBuffer(1, len, sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      ch[i] = (b0 + b1 + b2) * 0.35;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = this.enabled ? 0.045 : 0.0;

    src.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(ctx.destination);
    src.start();
  }

  playFootstep(isRunning = false) {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    this.stepToggle = !this.stepToggle;
    const now = ctx.currentTime;

    // Crisp shoe sole tap using short filtered noise burst + subtle low thump
    const dur = isRunning ? 0.055 : 0.065;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.pow(1 - i / data.length, 2.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isRunning ? 920 : 720) + (this.stepToggle ? 55 : -45);
    bp.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isRunning ? 0.14 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  playJump() {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.09);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLand() {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }
}

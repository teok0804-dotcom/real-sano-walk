import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectSanoGroundSurface, ProceduralAudioSystem } from '../src/audio/audio.js';

function createMockAudioParam(initial = 0) {
  const param = {
    value: initial,
    setValueAtTime: vi.fn((v) => {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
    }),
    linearRampToValueAtTime: vi.fn((v) => {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
    }),
    exponentialRampToValueAtTime: vi.fn((v) => {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
    }),
    setTargetAtTime: vi.fn((v) => {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
    }),
  };
  return param;
}

function createMockAudioContext() {
  const makeNode = (extra = {}) => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    ...extra,
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    state: 'running',
    destination: makeNode(),
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createGain: vi.fn(() => makeNode({ gain: createMockAudioParam(1) })),
    createBiquadFilter: vi.fn(() =>
      makeNode({
        type: 'lowpass',
        frequency: createMockAudioParam(440),
        Q: createMockAudioParam(1),
        gain: createMockAudioParam(0),
      }),
    ),
    createStereoPanner: vi.fn(() => makeNode({ pan: createMockAudioParam(0) })),
    createOscillator: vi.fn(() =>
      makeNode({
        type: 'sine',
        frequency: createMockAudioParam(440),
        start: vi.fn(),
        stop: vi.fn(),
      }),
    ),
    createBuffer: vi.fn((channels, length, sampleRate) => {
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: vi.fn(() => data),
      };
    }),
    createBufferSource: vi.fn(() =>
      makeNode({
        buffer: null,
        loop: false,
        playbackRate: createMockAudioParam(1),
        start: vi.fn(),
        stop: vi.fn(),
      }),
    ),
  };

  return ctx;
}

function installMockWindow(mockCtx) {
  const listeners = new Map();
  const mockWin = {
    AudioContext: vi.fn(function () {
      return mockCtx;
    }),
    addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
    removeEventListener: vi.fn((type) => listeners.delete(type)),
    __SANO_WALK__: {
      character: { cameraYaw: 0 },
    },
  };
  vi.stubGlobal('window', mockWin);
  return mockWin;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ProceduralAudioSystem spatial & contract tests', () => {
  it('never creates AudioContext automatically before user gesture (lazy zzfx contract)', () => {
    const mockCtx = createMockAudioContext();
    const mockWin = installMockWindow(mockCtx);

    const audio = new ProceduralAudioSystem();
    expect(audio.enabled).toBe(false);
    expect(audio.ctx).toBeNull();
    expect(mockWin.AudioContext).not.toHaveBeenCalled();

    // Calling updateAmbient / playFootstep / playJump / playLand while muted must not create AudioContext
    audio.updateAmbient(0.016, { x: -8.4, y: 0, z: 9.0 }, 0.5);
    audio.playFootstep(false);
    audio.playJump();
    audio.playLand();
    expect(audio.ctx).toBeNull();
    expect(mockWin.AudioContext).not.toHaveBeenCalled();
  });

  it('classifies all 4 Sano ground surfaces accurately and handles NaN safely', () => {
    // 佐野駅南口広場 (granite)
    expect(detectSanoGroundSurface(-8.4, 9.0)).toBe('granite');
    // 駅前一番街 / ギオン小路 (brick)
    expect(detectSanoGroundSurface(-30, 80)).toBe('brick');
    expect(detectSanoGroundSurface(-165, 220)).toBe('brick');
    // 佐野厄除け大師 / 孫太郎神社 / 城山公園 (gravel)
    expect(detectSanoGroundSurface(-650, 580)).toBe('gravel');
    expect(detectSanoGroundSurface(-150, 95)).toBe('gravel');
    expect(detectSanoGroundSurface(0, -180)).toBe('gravel');
    // 一般市街地 (asphalt)
    expect(detectSanoGroundSurface(120, 200)).toBe('asphalt');
    // Invalid coordinates fallback
    expect(detectSanoGroundSurface(Number.NaN, 10)).toBe('asphalt');
    expect(detectSanoGroundSurface(10, Number.POSITIVE_INFINITY)).toBe('asphalt');
  });

  it('includes all 12 default JR/Tobu railway crossings with finite coordinates', () => {
    const audio = new ProceduralAudioSystem();
    const crossings = audio._getCrossings();
    expect(crossings).toHaveLength(12);
    for (const c of crossings) {
      expect(Number.isFinite(c.x)).toBe(true);
      expect(Number.isFinite(c.z)).toBe(true);
      expect(['JR_Ryomo', 'Tobu_Sano']).toContain(c.line);
    }
  });

  it('updates spatial soundscape cleanly for fountain, 12 crossings, and Daishi bronze bell', () => {
    const mockCtx = createMockAudioContext();
    installMockWindow(mockCtx);

    const audio = new ProceduralAudioSystem();
    audio.setEnabled(true);
    expect(audio.ctx).toBe(mockCtx);

    // 1. おしどり噴水 (-8.4, 9.0) — near fountain
    expect(() => {
      audio.updateAmbient(0.05, { x: -8.4, y: 0, z: 12.0 }, 0.0);
    }).not.toThrow();
    expect(audio.fountainGain.gain.setTargetAtTime).toHaveBeenCalled();

    // 2. All 12 JR/Tobu railway crossings — ring bell without NaN/errors
    const crossings = audio._getCrossings();
    for (const c of crossings) {
      mockCtx.currentTime += 0.1;
      expect(() => {
        audio.updateAmbient(0.1, { x: c.x + 2.0, y: 0, z: c.z + 2.0 }, 0.4);
      }).not.toThrow();
    }

    // 3. 佐野厄除け大師 金銅大梵鐘 (-684.15, 589.67) — trigger bronze bell strike
    audio._bellTimer = 42.0;
    const oscCallsBeforeBell = mockCtx.createOscillator.mock.calls.length;
    expect(() => {
      audio.updateAmbient(0.05, { x: -684.15, y: 0, z: 600.0 }, 1.0);
    }).not.toThrow();
    expect(mockCtx.createOscillator.mock.calls.length).toBeGreaterThan(oscCallsBeforeBell);

    // 4. Edge-case inputs (dt=0, null pos, NaN pos, out-of-range nightMix)
    expect(() => {
      audio.updateAmbient(0, null, 0);
      audio.updateAmbient(0.05, { x: Number.NaN, y: Number.NaN, z: Number.NaN }, 2.5);
      audio.updateAmbient(0.05, undefined, -1.0);
    }).not.toThrow();
  });

  it('plays surface-specific footsteps, jump, and land for all 4 surfaces with zero exceptions', () => {
    const mockCtx = createMockAudioContext();
    installMockWindow(mockCtx);

    const audio = new ProceduralAudioSystem();
    audio.setEnabled(true);

    const surfaces = ['granite', 'brick', 'gravel', 'asphalt'];
    for (const surface of surfaces) {
      expect(() => {
        audio.playFootstep(false, surface);
        audio.playFootstep(true, surface);
        audio.playLand(surface);
      }).not.toThrow();
    }
    expect(() => audio.playJump()).not.toThrow();
  });
});

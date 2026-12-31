import { describe, expect, it, vi } from 'vitest';
import { MinimapRenderer } from '../src/ui/minimap.js';

function createMockContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    createRadialGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
  };
}

function createMockCanvas() {
  const ctx = createMockContext();
  return {
    width: 112,
    height: 98,
    clientWidth: 112,
    clientHeight: 98,
    getContext: vi.fn(() => ctx),
    _ctx: ctx,
  };
}

const NINE_DESTINATIONS = [
  { id: 'sano_station', name: '佐野駅南口広場', x: -8.4, z: 16.6 },
  { id: 'ekimae_dori', name: '駅前通り', x: -15.5, z: 132.0 },
  { id: 'city_hall', name: '佐野市役所前', x: -18.0, z: 182.5 },
  { id: 'yorozucho_tono', name: '万町・殿町通り', x: -233.5, z: 296.5 },
  { id: 'ramen_street', name: '本町・日光例幣使街道', x: -432.0, z: 297.5 },
  { id: 'yakuyoke_daishi', name: '佐野厄除け大師', x: -599.5, z: 523.5 },
  { id: 'shiroyama_park', name: '城山公園', x: -1.5, z: -270.0 },
  { id: 'tenmyo_nakacho', name: '天明・仲町', x: -744.5, z: 454.0 },
  { id: 'taisho_dori', name: '大正通り', x: 24.0, z: 18.0 },
];

const SAMPLE_MINIMAP_DATA = {
  water: [],
  parks: [],
  parking: [],
  buildings: [],
  roads: [
    {
      name: '日光例幣使街道',
      w: 12,
      pts: [
        [-500, 290],
        [-200, 290],
      ],
    },
  ],
  railways: [
    [
      [-100, -10],
      [100, -10],
    ],
  ],
  labels: [{ text: '佐野駅', x: 0, z: 0 }],
};

describe('MinimapRenderer', () => {
  it('initializes, toggles visibility/zoom, updates canvas, and disposes cleanly', () => {
    const canvas = createMockCanvas();
    const labelEl = { textContent: '' };
    const minimap = new MinimapRenderer(canvas, labelEl, SAMPLE_MINIMAP_DATA, NINE_DESTINATIONS);

    expect(minimap.visible).toBe(true);
    expect(minimap.toggleZoom()).toBe(true);
    expect(minimap.toggleZoom()).toBe(false);

    // First update increments _frameSkip to 1 (skipped)
    minimap.update({ x: -8.4, z: 16.6 }, 0, 0);
    expect(canvas._ctx.fillRect).not.toHaveBeenCalled();

    // Second update increments _frameSkip to 0 (drawn)
    minimap.update({ x: -8.4, z: 16.6 }, 0, 0);
    expect(canvas._ctx.fillRect).toHaveBeenCalled();
    expect(labelEl.textContent).toBe('若松町 · 佐野駅南口広場');

    minimap.setVisible(false);
    expect(minimap.visible).toBe(false);

    minimap.dispose();
    expect(minimap.visible).toBe(false);
    expect(minimap.ctx).toBeNull();
    expect(minimap.canvas).toBeNull();
    expect(minimap.data).toBeNull();
    expect(minimap.destinations).toEqual([]);
  });

  it('resolves non-empty Sano City labels for all 9 warp destinations', () => {
    const canvas = createMockCanvas();
    const labelEl = { textContent: '' };
    const minimap = new MinimapRenderer(canvas, labelEl, SAMPLE_MINIMAP_DATA, NINE_DESTINATIONS);

    for (const dest of NINE_DESTINATIONS) {
      const resolved = minimap._resolveLocationName(dest.x, dest.z);
      expect(resolved, `label for ${dest.id}`).toBeTruthy();
      expect(resolved.length).toBeGreaterThan(2);
    }

    // Explicitly verify the two newly added destinations
    expect(minimap._resolveLocationName(-744.5, 454.0)).toBe('天明町 · 天明・仲町');
    expect(minimap._resolveLocationName(24.0, 18.0)).toContain('若松町');

    minimap.dispose();
  });
});

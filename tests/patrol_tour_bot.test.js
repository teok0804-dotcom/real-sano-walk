import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_DWELL_SECONDS,
  EMBEDDED_PATROL_STOPS,
  MAX_DWELL_SECONDS,
  MAX_SPEED_MULTIPLIER,
  MIN_DWELL_SECONDS,
  MIN_SPEED_MULTIPLIER,
  PATROL_EYE_HEIGHT,
  PatrolTourBot,
  createPatrolTourBot,
  isPatrolBotEnabled,
  parsePatrolParams,
  resolveRouteStops,
  shortestAngleDiff,
} from '../src/engine/patrolTourBot.js';

const EXPECTED_STATE_KEYS = [
  'route',
  'stopIndex',
  'totalStops',
  'stopId',
  'corridor',
  'x',
  'z',
  'yaw',
  'pitch',
  'nearestPhoto',
  'targetBIds',
  'ready',
  'done',
  'dwelling',
  'progress',
];

const REQUIRED_ALIASES = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
  'station',
  'ekimae',
  'cityhall',
  'aisatsu',
  'yorozu',
  'honcho',
  'oomachi',
  'daishi',
  'oiwai',
  'tenmyo',
  'taisho',
  'all',
];

describe('patrolTourBot URL parsing', () => {
  it('stays inactive on normal URLs without ?bot=1', () => {
    expect(isPatrolBotEnabled('')).toBe(false);
    expect(isPatrolBotEnabled('?x=-9.2&z=17.5&yaw=2.94&mode=first')).toBe(false);
    expect(isPatrolBotEnabled('?bot=0&route=honcho')).toBe(false);
    expect(parsePatrolParams('?route=honcho&speed=2').enabled).toBe(false);
  });

  it('parses ?bot=1&route=honcho&speed=2 with defaults and clamping', () => {
    const parsed = parsePatrolParams('?bot=1&route=honcho&speed=2');
    expect(parsed).toEqual({
      enabled: true,
      route: 'honcho',
      speed: 2,
      dwell: DEFAULT_DWELL_SECONDS,
      loop: false,
      startStop: 0,
    });

    const clampedHigh = parsePatrolParams('?bot=1&route=daishi&speed=99&dwell=99&loop=1&stop=2');
    expect(clampedHigh.enabled).toBe(true);
    expect(clampedHigh.route).toBe('daishi');
    expect(clampedHigh.speed).toBe(MAX_SPEED_MULTIPLIER);
    expect(clampedHigh.dwell).toBe(MAX_DWELL_SECONDS);
    expect(clampedHigh.loop).toBe(true);
    expect(clampedHigh.startStop).toBe(2);

    const clampedLow = parsePatrolParams('?bot=1&route=unknown_alias&speed=0.01&dwell=-5');
    expect(clampedLow.route).toBe('all');
    expect(clampedLow.speed).toBe(MIN_SPEED_MULTIPLIER);
    expect(clampedLow.dwell).toBe(MIN_DWELL_SECONDS);
  });

  it('normalizes single-digit corridor numbers and full corridor keys', () => {
    expect(parsePatrolParams('?bot=1&route=7').route).toBe('07');
    expect(parsePatrolParams('?bot=1&route=07_honcho').route).toBe('07_honcho');
    expect(resolveRouteStops('7')).toEqual(resolveRouteStops('honcho'));
    expect(resolveRouteStops('07_honcho')).toEqual(resolveRouteStops('honcho'));
  });
});

describe('patrolTourBot route aliases & embedded stop parity', () => {
  it('resolves every required alias to non-empty stop lists', () => {
    for (const alias of REQUIRED_ALIASES) {
      const stops = resolveRouteStops(alias);
      expect(stops.length, `alias "${alias}" should return >= 1 stop`).toBeGreaterThan(0);
    }

    const ekimaeCorridors = new Set(resolveRouteStops('ekimae').map((s) => s.corridor));
    expect(ekimaeCorridors).toEqual(new Set(['02_ekimae_east', '03_ekimae_west']));

    const allStops = resolveRouteStops('all');
    expect(allStops.length).toBe(49);
    expect(new Set(allStops.map((s) => s.corridor)).size).toBe(12);
  });

  it('matches scripts/playtest/corridor_camera_stops.json verbatim', () => {
    const jsonPath = path.resolve(process.cwd(), 'scripts/playtest/corridor_camera_stops.json');
    const source = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(EMBEDDED_PATROL_STOPS.length).toBe(source.stops.length);

    source.stops.forEach((raw, idx) => {
      const embedded = EMBEDDED_PATROL_STOPS[idx];
      expect(embedded.id).toBe(raw.id);
      expect(embedded.corridor).toBe(raw.corridor);
      expect(embedded.x).toBe(raw.x);
      expect(embedded.z).toBe(raw.z);
      expect(embedded.yaw).toBe(raw.yaw);
      expect(embedded.pitch).toBe(raw.pitch);
      expect(embedded.targetBIds).toEqual(raw.target_b_ids ?? []);
      expect(embedded.photoRefs).toEqual(raw.photo_refs ?? []);
    });
  });
});

describe('PatrolTourBot stepping, interpolation, and global state contract', () => {
  let prevWindow;

  beforeEach(() => {
    prevWindow = globalThis.window;
    globalThis.window = { location: { search: '?bot=1&route=honcho' } };
  });

  afterEach(() => {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  });

  it('computes shortest-angle yaw differences across the PI wrap', () => {
    expect(shortestAngleDiff(3.0, -3.0)).toBeCloseTo(Math.PI * 2 - 6.0, 5);
    expect(shortestAngleDiff(-3.0, 3.0)).toBeCloseTo(-(Math.PI * 2 - 6.0), 5);
    expect(shortestAngleDiff(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 5);
  });

  it('steps deterministically through all stops, dwells with ready=true, and ends with done=true', () => {
    const bot = createPatrolTourBot({
      route: 'honcho',
      speed: 2.0,
      dwell: 0.4,
      settleFrames: 2,
      settleSeconds: 0.1,
    });

    expect(bot.isActive()).toBe(false);
    bot.start();
    expect(bot.isActive()).toBe(true);

    const seenReadyStops = [];
    let guard = 0;
    while (!bot.getState().done && guard < 1000) {
      bot.update(0.05);
      const st = globalThis.window.__sanoPatrolState;
      expect(st).toBeDefined();
      for (const key of EXPECTED_STATE_KEYS) {
        expect(key in st, `missing state field "${key}"`).toBe(true);
      }
      if (st.ready && seenReadyStops[seenReadyStops.length - 1] !== st.stopIndex) {
        seenReadyStops.push(st.stopIndex);
      }
      guard += 1;
    }

    const total = resolveRouteStops('honcho').length;
    expect(guard).toBeLessThan(1000);
    expect(seenReadyStops).toEqual(Array.from({ length: total }, (_, i) => i));

    const finalState = globalThis.window.__sanoPatrolState;
    expect(finalState.done).toBe(true);
    expect(finalState.ready).toBe(true);
    expect(finalState.stopIndex).toBe(total - 1);
    expect(finalState.totalStops).toBe(total);
    expect(finalState.progress).toBe(1);
    expect(typeof finalState.nearestPhoto).toBe('string');
    expect(finalState.nearestPhoto.length).toBeGreaterThan(0);
    expect(Array.isArray(finalState.targetBIds)).toBe(true);
  });

  it('interpolates yaw along shortest arc when walking between nearby stops', () => {
    const customStops = [
      {
        id: 'wrap_a',
        corridor: '07_honcho',
        x: 0,
        z: 0,
        yaw: 3.0,
        pitch: 0.0,
        photo_refs: ['a.jpg'],
        target_b_ids: [1],
      },
      {
        id: 'wrap_b',
        corridor: '07_honcho',
        x: 5,
        z: 0,
        yaw: -3.0,
        pitch: 0.1,
        photo_refs: ['b.jpg'],
        target_b_ids: [2],
      },
    ];
    const bot = new PatrolTourBot({
      stops: customStops,
      route: 'honcho',
      speed: 1.0,
      dwell: 0.1,
      settleFrames: 1,
      settleSeconds: 0,
    });
    bot.start();
    // Finish dwell at stop 0
    bot.update(0.15);
    // Mid-transition step
    bot.update(0.45);
    const state = bot.getState();
    expect(state.dwelling).toBe(false);
    expect(state.ready).toBe(false);
    expect(state.stopIndex).toBe(1);
    // Yaw should cross +PI smoothly rather than swinging backward through 0
    expect(state.yaw).toBeGreaterThan(3.0);
    expect(state.yaw).toBeLessThanOrEqual(Math.PI + 0.2);
    expect(state.x).toBeGreaterThan(0);
    expect(state.x).toBeLessThan(5);
  });

  it('supports loop mode, jumpToStop, and snaps cleanly across >100m jumps', () => {
    const customStops = [
      { id: 's0', corridor: '01_station', x: 0, z: 0, yaw: 0, pitch: 0.05, photo_refs: ['0.jpg'] },
      { id: 's1', corridor: '01_station', x: 250, z: 0, yaw: 1.5, pitch: 0.08, photo_refs: ['1.jpg'] },
    ];
    const bot = new PatrolTourBot({
      stops: customStops,
      route: 'station',
      dwell: 0.1,
      settleFrames: 1,
      settleSeconds: 0,
      loop: true,
    });
    bot.start();
    bot.update(0.15);
    expect(bot.getState().stopIndex).toBe(1);
    expect(bot.getState().x).toBe(250);
    expect(bot.lastSnapped).toBe(true);

    bot.update(0.05);
    expect(bot.getState().ready).toBe(true);
    bot.update(0.1);
    expect(bot.getState().done).toBe(false);
    expect(bot.getState().stopIndex).toBe(0);

    bot.jumpToStop(99);
    expect(bot.getState().stopIndex).toBe(1);
  });

  it('applies pose at 1.62m eye height using terrain elevation callbacks', () => {
    let camPos = null;
    let camLook = null;
    const mockCam = {
      position: { set: (x, y, z) => (camPos = { x, y, z }) },
      lookAt: (x, y, z) => (camLook = { x, y, z }),
    };
    const mockChar = {
      cameraMode: 'third',
      setCameraMode(mode) {
        this.cameraMode = mode;
      },
      position: { set: () => {} },
      velocity: { set: () => {} },
      rig: { root: { visible: true, position: { set: () => {} }, rotation: { y: 0 } } },
    };

    const bot = createPatrolTourBot({
      route: 'station',
      terrain: { getHeightAt: () => 2.5 },
    });
    bot.start();
    const applied = bot.applyToCameraAndCharacter(mockChar, mockCam);
    expect(mockChar.cameraMode).toBe('first');
    expect(mockChar.rig.root.visible).toBe(false);
    expect(camPos.y).toBeCloseTo(2.5 + PATROL_EYE_HEIGHT, 5);
    expect(applied.y).toBeCloseTo(2.5 + PATROL_EYE_HEIGHT, 5);
    expect(mockChar.characterYaw).toBe(applied.yaw);
    expect(mockChar.cameraYaw).toBeCloseTo(applied.yaw + Math.PI, 5);
    expect(camLook).not.toBeNull();
  });
});

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/player/humanRig.js', () => ({
  ProceduralHumanRig: class MockHumanRig {
    constructor() {
      this.root = new THREE.Group();
      this.update = vi.fn(() => false);
    }
  },
}));

import { CharacterController } from '../src/player/characterController.js';

function createMockEnv({ groundY = 10, wallX = null } = {}) {
  if (typeof globalThis.window === 'undefined') {
    globalThis.window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 1000);
  const terrain = {
    getHeightAt: vi.fn(() => groundY),
  };
  const cityManager = {
    chunkSize: 200,
    chunkDataStore: new Map(),
    resolveCollision: vi.fn((x, z, radius = 0.44) => {
      if (wallX !== null && x > wallX - radius) {
        return { x: wallX - radius, z };
      }
      return { x, z };
    }),
  };
  const audio = {
    playFootstep: vi.fn(),
    playJump: vi.fn(),
    playLand: vi.fn(),
  };

  const controller = new CharacterController(scene, camera, terrain, cityManager, audio);
  return { scene, camera, terrain, cityManager, audio, controller };
}

beforeAll(() => {
  if (typeof globalThis.window === 'undefined') {
    globalThis.window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
  }
});

describe('CharacterController camera & azimuth convention', () => {
  it('maps teleportTo yaw to world compass directions (0=South +Z, PI=North -Z, +PI/2=East +X, -PI/2=West -X)', () => {
    const { controller, camera } = createMockEnv({ groundY: 5 });
    controller.setCameraMode('first');

    const cases = [
      { label: 'South', yaw: 0, expected: [0, 1] },
      { label: 'North', yaw: Math.PI, expected: [0, -1] },
      { label: 'East', yaw: Math.PI / 2, expected: [1, 0] },
      { label: 'West', yaw: -Math.PI / 2, expected: [-1, 0] },
    ];

    const forward = new THREE.Vector3();
    for (const c of cases) {
      controller.teleportTo(10, 20, c.yaw, 0);
      controller.update(0.016, 16 / 9);
      camera.getWorldDirection(forward);
      expect(forward.x, `${c.label} forward.x`).toBeCloseTo(c.expected[0], 4);
      expect(forward.z, `${c.label} forward.z`).toBeCloseTo(c.expected[1], 4);
    }
  });

  it('positions 1st-person camera at 1.62m eye height and hides the rig', () => {
    const { controller, camera } = createMockEnv({ groundY: 12.5 });
    controller.setCameraMode('first');
    controller.teleportTo(0, 0, 0, 0);
    controller.update(0.016, 9 / 16);

    expect(controller.rig.root.visible).toBe(false);
    expect(camera.position.y).toBeCloseTo(12.5 + 1.62, 4);
  });

  it('toggles cleanly between 3rd-person and 1st-person modes', () => {
    const { controller } = createMockEnv();
    expect(controller.cameraMode).toBe('third');
    expect(controller.rig.root.visible).toBe(true);

    expect(controller.toggleFirstPersonView()).toBe(true);
    expect(controller.cameraMode).toBe('first');
    expect(controller.rig.root.visible).toBe(false);

    expect(controller.toggleFirstPersonView()).toBe(false);
    expect(controller.cameraMode).toBe('third');
    expect(controller.rig.root.visible).toBe(true);
  });
});

describe('CharacterController mobile lever, drag & NaN safety', () => {
  it('moves forward along camera yaw when bottom-left lever is pushed up (ny = -1)', () => {
    const { controller } = createMockEnv({ groundY: 0 });
    controller.setCameraMode('first');
    controller.teleportTo(0, 0, 0, 0); // facing South (+Z)
    controller.setLeverInput(0, -1);

    for (let i = 0; i < 20; i++) {
      controller.update(0.05, 9 / 16);
    }

    expect(controller.position.z).toBeGreaterThan(2.0);
    expect(Math.abs(controller.position.x)).toBeLessThan(1e-3);
  });

  it('clamps lever inputs and ignores NaN/Infinity without poisoning state', () => {
    const { controller } = createMockEnv();
    controller.setLeverInput(5, -5);
    expect(controller.leverVector.x).toBe(1);
    expect(controller.leverVector.y).toBe(-1);

    controller.setLeverInput(Number.NaN, Number.POSITIVE_INFINITY);
    expect(controller.leverVector.x).toBe(0);
    expect(controller.leverVector.y).toBe(0);

    const prevYaw = controller.cameraYaw;
    const prevPitch = controller.cameraPitch;
    controller.rotateCamera(Number.NaN, 0.1);
    controller.rotateCamera(0.1, Number.NaN);
    expect(controller.cameraYaw).toBe(prevYaw);
    expect(controller.cameraPitch).toBe(prevPitch);
  });

  it('clamps rotateCamera pitch in 1st-person and 3rd-person modes', () => {
    const { controller } = createMockEnv();
    controller.setCameraMode('first');
    controller.rotateCamera(0, -10);
    expect(controller.cameraPitch).toBeCloseTo(0.9, 5);
    controller.rotateCamera(0, 20);
    expect(controller.cameraPitch).toBeCloseTo(-0.65, 5);

    controller.setCameraMode('third');
    controller.rotateCamera(0, -10);
    expect(controller.cameraPitch).toBeCloseTo(-0.42, 5);
    controller.rotateCamera(0, 20);
    expect(controller.cameraPitch).toBeCloseTo(0.55, 5);
  });

  it('ignores non-finite or non-positive dt in update()', () => {
    const { controller } = createMockEnv();
    controller.teleportTo(3, 4, 0, 0);
    controller.setLeverInput(1, 0);
    controller.update(0, 1);
    controller.update(-0.016, 1);
    controller.update(Number.NaN, 1);
    expect(controller.position.x).toBe(3);
    expect(controller.position.z).toBe(4);
  });
});

describe('CharacterController collision & teleportTo', () => {
  it('slides against wall collision and keeps player outside wallX', () => {
    const { controller, cityManager } = createMockEnv({ groundY: 0, wallX: 2.0 });
    controller.setCameraMode('first');
    controller.teleportTo(0, 0, Math.PI / 2, 0); // facing East (+X)
    controller.setLeverInput(0, -1);

    for (let i = 0; i < 30; i++) {
      controller.update(0.05, 16 / 9);
    }

    expect(cityManager.resolveCollision).toHaveBeenCalled();
    expect(controller.position.x).toBeLessThanOrEqual(2.0 - 0.44 + 1e-4);
  });

  it('pulls 3rd-person camera in front of walls via _resolveCameraRay', () => {
    const { controller } = createMockEnv({ groundY: 0, wallX: 2.0 });
    const hit = controller._resolveCameraRay(0, 0, 5, 0, 3.85);
    expect(hit.x).toBeLessThanOrEqual(2.0 - 0.42 + 1e-4);
    expect(hit.hitDist).toBeGreaterThanOrEqual(0.62);
  });

  it('teleportTo resets velocity, exits pose mode, preserves first-person, and guards NaN', () => {
    const { controller } = createMockEnv({ groundY: 7 });
    controller.setCameraMode('pose');
    controller.velocity.set(3, 0, -2);
    controller.teleportTo(15, -25, Math.PI / 2, 0.2);

    expect(controller.cameraMode).toBe('third');
    expect(controller.heroViewActive).toBe(false);
    expect(controller.position.x).toBe(15);
    expect(controller.position.y).toBe(7);
    expect(controller.position.z).toBe(-25);
    expect(controller.velocity.length()).toBe(0);
    expect(controller.isGrounded).toBe(true);

    controller.setCameraMode('first');
    controller.teleportTo(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    expect(Number.isFinite(controller.position.x)).toBe(true);
    expect(Number.isFinite(controller.position.z)).toBe(true);
    expect(Number.isFinite(controller.characterYaw)).toBe(true);
    expect(Number.isFinite(controller.cameraPitch)).toBe(true);
    expect(controller.cameraMode).toBe('first');
  });
});

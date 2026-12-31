import * as THREE from 'three';
import { ProceduralHumanRig } from './humanRig.js';

function shortestAngleDiff(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const THIRD_PERSON_LOOK_HEIGHT = 1.68;
const FIRST_PERSON_EYE_HEIGHT = 1.62;
const THIRD_PERSON_DEFAULT_PITCH = 0.028;
const FIRST_PERSON_DEFAULT_PITCH = 0.05;
const THIRD_PERSON_SHOULDER_OFFSET = 0.62;

export class CharacterController {
  constructor(scene, camera, terrain, cityManager, audioSystem) {
    this.scene = scene;
    this.camera = camera;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.audio = audioSystem;

    this.rig = new ProceduralHumanRig();
    this.scene.add(this.rig.root);

    // World transform (+X=East, +Z=South; yaw=0 faces +Z)
    this.position = new THREE.Vector3(-4, 0, 22);
    this.velocity = new THREE.Vector3();
    this.characterYaw = 0;

    // Camera mode: 'third' (GTA IV horizon street cam) | 'first' (目線 1st-person) | 'pose'
    this.cameraMode = 'third';

    // Camera spherical orbit state
    // Camera sits at (+sin(cameraYaw), +cos(cameraYaw)) from target in 3rd-person,
    // so forward look direction in XZ is (-sin(cameraYaw), -cos(cameraYaw)).
    this.cameraYaw = Math.PI;
    this.cameraPitch = THIRD_PERSON_DEFAULT_PITCH;
    this.heroViewActive = false; // Kept in sync with cameraMode === 'pose'
    this.poseTimer = 0;

    // Input state (merged from Bottom-Left Mobile Lever + Desktop Keyboard)
    this.leverVector = { x: 0, y: 0 }; // x in [-1, 1] (right=+1), y in [-1, 1] (up=-1, down=+1)
    this.keys = { w: false, a: false, s: false, d: false, shift: false };
    this.sprintLocked = false;
    this.sprintHeld = false;
    this.isGrounded = true;
    this.verticalVel = 0;

    this._camTarget = new THREE.Vector3();
    this._desiredCamPos = new THREE.Vector3();
    this._currentLookAt = new THREE.Vector3();
    this._initializedCam = false;
    this._shoulderBlend = 1.0;
    this._camDistCurrent = null;
    this._walkBobPhase = 0;
    this._walkBobAmp = 0;

    // Optional callback fired when keyboard shortcut toggles 1st-person view
    this.onCameraModeChange = null;

    this._bindKeyboard();
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.keys.w = true;
      if (code === 'KeyS' || code === 'ArrowDown') this.keys.s = true;
      if (code === 'KeyA' || code === 'ArrowLeft') this.keys.a = true;
      if (code === 'KeyD' || code === 'ArrowRight') this.keys.d = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.keys.shift = true;
      if (code === 'KeyV' && !e.repeat) {
        this.toggleFirstPersonView();
        this.onCameraModeChange?.(this.cameraMode);
      }
      if (code === 'Space') {
        e.preventDefault();
        this.triggerJump();
      }
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.keys.w = false;
      if (code === 'KeyS' || code === 'ArrowDown') this.keys.s = false;
      if (code === 'KeyA' || code === 'ArrowLeft') this.keys.a = false;
      if (code === 'KeyD' || code === 'ArrowRight') this.keys.d = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.keys.shift = false;
    });
  }

  setLeverInput(nx, ny) {
    this.leverVector.x = Number.isFinite(nx) ? THREE.MathUtils.clamp(nx, -1, 1) : 0;
    this.leverVector.y = Number.isFinite(ny) ? THREE.MathUtils.clamp(ny, -1, 1) : 0;
  }

  rotateCamera(deltaYaw, deltaPitch) {
    if (!Number.isFinite(deltaYaw) || !Number.isFinite(deltaPitch)) return;
    this.cameraYaw -= deltaYaw;
    if (this.cameraMode === 'first') {
      // In 1st-person, positive pitch looks UP (up to +0.90 rad for tall gates/buildings)
      // and negative pitch looks DOWN (down to -0.65 rad). Dragging up (dy < 0) tilts view up.
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch - deltaPitch, -0.65, 0.9);
    } else if (this.cameraMode === 'pose') {
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + deltaPitch, -0.28, 0.55);
    } else {
      // GTA IV 3rd-person orbit: negative pitch tilts up toward roofs/sky, positive looks down
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + deltaPitch, -0.42, 0.55);
    }
  }

  triggerJump() {
    if (!this.isGrounded) return;
    this.isGrounded = false;
    this.verticalVel = 5.8;
    if (this.audio) this.audio.playJump();
  }

  toggleSprintLock() {
    this.sprintLocked = !this.sprintLocked;
    return this.sprintLocked;
  }

  setSprintHeld(held) {
    this.sprintHeld = held;
  }

  setCameraMode(mode) {
    if (mode !== 'third' && mode !== 'first' && mode !== 'pose') return this.cameraMode;
    const prev = this.cameraMode;
    this.cameraMode = mode;
    this.heroViewActive = mode === 'pose';
    this.rig.root.visible = mode !== 'first';

    if (mode === 'first') {
      this.poseTimer = 0;
      if (prev === 'pose') {
        this.cameraYaw = this.characterYaw + Math.PI;
      }
      this.cameraPitch = THREE.MathUtils.clamp(
        prev === 'third' ? -this.cameraPitch : FIRST_PERSON_DEFAULT_PITCH,
        -0.25,
        0.35,
      );
      this._initializedCam = false;
    } else if (mode === 'pose') {
      this.cameraYaw = this.characterYaw + 0.32;
      this.cameraPitch = 0.08;
      this.poseTimer = 6.0;
    } else {
      this.poseTimer = 0;
      if (prev === 'pose') {
        this.cameraYaw = this.characterYaw + Math.PI;
        this.cameraPitch = THIRD_PERSON_DEFAULT_PITCH;
      } else if (prev === 'first') {
        this.cameraPitch = THREE.MathUtils.clamp(-this.cameraPitch, -0.25, 0.25);
        this.characterYaw = this.cameraYaw + Math.PI;
        this._initializedCam = false;
      }
    }
    return this.cameraMode;
  }

  toggleFirstPersonView() {
    if (this.cameraMode === 'first') {
      this.setCameraMode('third');
      return false;
    }
    this.setCameraMode('first');
    return true;
  }

  toggleHeroPoseView() {
    if (this.cameraMode === 'pose') {
      this.setCameraMode('third');
      return false;
    }
    this.setCameraMode('pose');
    return true;
  }

  /**
   * Turns the camera smoothly (or immediately) toward a world XZ point (e.g., tapping a nearby shop card).
   */
  lookAtWorldPoint(targetX, targetZ, pitchOverride = null) {
    const dx = targetX - this.position.x;
    const dz = targetZ - this.position.z;
    if (Math.hypot(dx, dz) < 0.25) return;
    const facingYaw = Math.atan2(dx, dz);
    this.cameraYaw = facingYaw + Math.PI;
    if (this.cameraMode === 'pose') {
      this.setCameraMode('third');
    }
    if (this.cameraMode === 'first') {
      this.characterYaw = facingYaw;
      this.cameraPitch = pitchOverride !== null ? THREE.MathUtils.clamp(pitchOverride, -0.65, 0.9) : 0.06;
    } else {
      this.cameraPitch = pitchOverride !== null ? THREE.MathUtils.clamp(pitchOverride, -0.42, 0.55) : 0.02;
    }
  }

  _getWalkSurfaceY(x, z) {
    const baseY = this.terrain.getHeightAt(x, z);
    const store = this.cityManager?.chunkDataStore;
    if (!store || store.size === 0) return baseY;

    const cs = this.cityManager.chunkSize || 200;
    const cx0 = Math.floor(x / cs);
    const cz0 = Math.floor(z / cs);
    let maxRoadOff = -1;
    let maxSwOff = -1;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const data = store.get(`${cx0 + dx}_${cz0 + dz}`);
        if (!data || !data.roads) continue;
        for (const r of data.roads) {
          const pts = r.pts;
          if (!pts || pts.length < 2) continue;
          const fullW = r.width || 5.0;
          const hasSw = r.hasSidewalk ?? fullW >= 8.2;
          const swW = hasSw ? r.swWidth || (fullW >= 11.5 ? 2.35 : 1.85) : 0.0;
          const halfRoad = Math.max(1.5, (fullW - swW * 2) * 0.5);
          const totalHalf = halfRoad + swW;
          const yBias = 0.025 + Math.min(0.038, fullW * 0.002);

          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i];
            const p1 = pts[i + 1];
            const vx = p1[0] - p0[0];
            const vz = p1[1] - p0[1];
            const segSq = vx * vx + vz * vz;
            if (segSq < 1e-4) continue;
            const t = Math.max(0, Math.min(1, ((x - p0[0]) * vx + (z - p0[1]) * vz) / segSq));
            const px = p0[0] + vx * t;
            const pz = p0[1] + vz * t;
            const dist = Math.hypot(x - px, z - pz);
            if (dist <= halfRoad + 0.08) {
              if (yBias + 0.014 > maxRoadOff) maxRoadOff = yBias + 0.014;
            } else if (swW > 0 && dist <= totalHalf + 0.05) {
              if (yBias + 0.14 > maxSwOff) maxSwOff = yBias + 0.14;
            }
          }
        }
      }
    }

    const customY = this.cityManager?.customSurfaceHeightFn?.(x, z);
    if (Number.isFinite(customY)) {
      return Math.max(customY, maxRoadOff >= 0 ? baseY + maxRoadOff : -Infinity);
    }

    // Road openings take priority over neighboring sidewalks at intersections
    if (maxRoadOff >= 0) return baseY + maxRoadOff;
    if (maxSwOff >= 0) return baseY + maxSwOff;
    return baseY;
  }

  teleportTo(x, z, yaw = 0, pitch = null) {
    const safeX = Number.isFinite(x) ? x : this.position.x;
    const safeZ = Number.isFinite(z) ? z : this.position.z;
    const safeYaw = Number.isFinite(yaw) ? yaw : this.characterYaw;
    const hasPitch = pitch !== null && Number.isFinite(pitch);
    const gy = this._getWalkSurfaceY(safeX, safeZ);
    this.position.set(safeX, gy, safeZ);
    this.velocity.set(0, 0, 0);
    this.verticalVel = 0;
    this.isGrounded = true;
    this.characterYaw = safeYaw;

    // Exit pose view on warp; preserve 1st-person Street-View if currently enabled
    if (this.cameraMode === 'pose') {
      this.cameraMode = 'third';
    }
    this.heroViewActive = false;
    this.poseTimer = 0;
    this.rig.root.visible = this.cameraMode !== 'first';

    // Camera look-forward is (-sin(cameraYaw), -cos(cameraYaw)), so yaw + PI looks along (sin(yaw), cos(yaw))
    this.cameraYaw = safeYaw + Math.PI;
    if (this.cameraMode === 'first') {
      this.cameraPitch = hasPitch ? THREE.MathUtils.clamp(pitch, -0.65, 0.9) : FIRST_PERSON_DEFAULT_PITCH;
    } else {
      this.cameraPitch = hasPitch ? THREE.MathUtils.clamp(pitch, -0.42, 0.55) : THIRD_PERSON_DEFAULT_PITCH;
    }

    this._initializedCam = false;
    this._camDistCurrent = null;
    this._shoulderBlend = this.cameraMode === 'third' ? 1.0 : 0.0;
    this._walkBobAmp = 0;
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.characterYaw;
  }

  _resolveCameraRay(originX, originZ, desiredX, desiredZ, baseDist) {
    const dx = desiredX - originX;
    const dz = desiredZ - originZ;
    const rayLen = Math.hypot(dx, dz);
    if (rayLen < 0.05) {
      return { x: desiredX, z: desiredZ, hitDist: 0 };
    }

    const samples = 8;
    const wallRadius = 0.36;
    let maxSafeFrac = 1.0;

    for (let i = 1; i <= samples; i++) {
      const frac = i / samples;
      const sx = originX + dx * frac;
      const sz = originZ + dz * frac;
      const safe = this.cityManager.resolveCollision(sx, sz, wallRadius);
      const pushDist = Math.hypot(safe.x - sx, safe.z - sz);
      if (pushDist > 0.035) {
        // Pull camera slightly in front of the wall hit so it never clips
        maxSafeFrac = Math.max(0.16, (i - 0.65) / samples);
        break;
      }
    }

    const clampedDist = Math.max(0.62, Math.min(baseDist, rayLen * maxSafeFrac));
    const finalFrac = clampedDist / rayLen;
    let fx = originX + dx * finalFrac;
    let fz = originZ + dz * finalFrac;
    const endSafe = this.cityManager.resolveCollision(fx, fz, 0.42);
    fx = endSafe.x;
    fz = endSafe.z;

    return { x: fx, z: fz, hitDist: Math.hypot(fx - originX, fz - originZ) };
  }

  update(dt, aspect = 1.0) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    // 1. Combine Bottom-Left Analog Lever + Keyboard WASD
    let ix = this.leverVector.x;
    let iy = this.leverVector.y; // up/forward on lever is negative y

    if (this.keys.w) iy -= 1;
    if (this.keys.s) iy += 1;
    if (this.keys.a) ix -= 1;
    if (this.keys.d) ix += 1;

    const rawMag = Math.hypot(ix, iy);
    const inputMag = Math.min(1.0, rawMag);
    if (rawMag > 1e-4) {
      ix /= rawMag;
      iy /= rawMag;
    }

    // Auto-run if lever pushed past 88% rim OR sprint button/Shift active
    const isRunning =
      inputMag > 0.1 && (this.sprintLocked || this.sprintHeld || this.keys.shift || rawMag > 0.88);

    // 2. Camera-relative ground movement direction
    const fwdX = -Math.sin(this.cameraYaw);
    const fwdZ = -Math.cos(this.cameraYaw);
    // Right vector in right-handed (+X East, +Z South, +Y Up): fwd x Up -> (-fwdZ, +fwdX)
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const moveForward = -iy; // pushing lever UP (-y) moves forward
    const moveRight = ix;

    let worldDirX = fwdX * moveForward + rightX * moveRight;
    let worldDirZ = fwdZ * moveForward + rightZ * moveRight;
    const dirLen = Math.hypot(worldDirX, worldDirZ);

    const maxWalkSpeed = 3.45;
    const maxRunSpeed = 6.6;
    const targetSpeed =
      dirLen > 0.01 ? (isRunning ? maxRunSpeed : maxWalkSpeed * Math.max(0.35, inputMag)) : 0;

    if (this.cameraMode === 'first') {
      // Keep body orientation synced to exact camera gaze in 1st-person
      this.characterYaw = this.cameraYaw + Math.PI;
      if (dirLen > 0.01) {
        worldDirX /= dirLen;
        worldDirZ /= dirLen;
      }
    } else if (dirLen > 0.01) {
      worldDirX /= dirLen;
      worldDirZ /= dirLen;
      const desiredYaw = Math.atan2(worldDirX, worldDirZ);
      const diff = shortestAngleDiff(this.characterYaw, desiredYaw);
      this.characterYaw += diff * (1 - Math.exp(-dt * 12.5));

      // Gently auto-follow behind character when walking forward unless in pose view
      if (this.cameraMode === 'third' && moveForward > 0.45 && Math.abs(moveRight) < 0.6) {
        const targetCamYaw = this.characterYaw + Math.PI;
        const camDiff = shortestAngleDiff(this.cameraYaw, targetCamYaw);
        this.cameraYaw += camDiff * dt * 0.72;
      }
    }

    const accel = this.isGrounded ? 13.0 : 5.0;
    this.velocity.x = THREE.MathUtils.lerp(
      this.velocity.x,
      worldDirX * targetSpeed,
      1 - Math.exp(-dt * accel),
    );
    this.velocity.z = THREE.MathUtils.lerp(
      this.velocity.z,
      worldDirZ * targetSpeed,
      1 - Math.exp(-dt * accel),
    );

    // 3. Apply horizontal movement + building polygon collision slide
    const nextX = this.position.x + this.velocity.x * dt;
    const nextZ = this.position.z + this.velocity.z * dt;
    const resolved = this.cityManager.resolveCollision(nextX, nextZ, 0.44);
    this.position.x = resolved.x;
    this.position.z = resolved.z;

    // 4. Vertical gravity & road/sidewalk/terrain DEM grounding
    const groundY = this._getWalkSurfaceY(this.position.x, this.position.z);
    if (!this.isGrounded) {
      this.verticalVel -= 16.2 * dt;
      this.position.y += this.verticalVel * dt;
      if (this.position.y <= groundY) {
        this.position.y = groundY;
        this.verticalVel = 0;
        this.isGrounded = true;
        if (this.audio) this.audio.playLand();
      }
    } else {
      const dy = groundY - this.position.y;
      if (Math.abs(dy) < 0.25) {
        this.position.y = THREE.MathUtils.lerp(this.position.y, groundY, 1 - Math.exp(-dt * 22.0));
      } else {
        this.position.y = groundY;
      }
    }

    if (this.poseTimer > 0) this.poseTimer = Math.max(0, this.poseTimer - dt);

    // 5. Update 17-joint character rig animation & trigger procedural footstep audio
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const speedRatio = horizSpeed / maxWalkSpeed;
    const stepped = this.rig.update(dt, {
      speedRatio,
      isRunning: isRunning && horizSpeed > 3.8,
      isGrounded: this.isGrounded,
      verticalVel: this.verticalVel,
      heightAboveGround: this.isGrounded ? 0 : Math.max(0, this.position.y - groundY),
      isPosing: this.cameraMode === 'pose' || this.poseTimer > 0,
    });

    if (stepped && this.audio) {
      this.audio.playFootstep(isRunning);
    }

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.characterYaw;
    this.rig.root.visible = this.cameraMode !== 'first';

    // 6. Responsive Camera Framing (GTA IV Horizon 3rd-Person / 1st-Person 目線 / Pose)
    const isPortrait = aspect < 0.95;
    const targetFov = this.cameraMode === 'first' ? (isPortrait ? 72 : 62) : isPortrait ? 66 : 54;
    if (Math.abs(this.camera.fov - targetFov) > 0.15) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-dt * 9.0));
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'first') {
      // Subtle realistic walk stride bob (±2.6cm walk, ±4.0cm run)
      const targetBobAmp =
        this.isGrounded && horizSpeed > 0.25 ? Math.min(0.042, 0.024 * Math.min(1.75, speedRatio)) : 0;
      this._walkBobAmp = THREE.MathUtils.lerp(this._walkBobAmp, targetBobAmp, 1 - Math.exp(-dt * 10.0));
      if (this._walkBobAmp > 0.001) {
        this._walkBobPhase += dt * (isRunning ? 12.2 : 8.2) * Math.min(1.25, Math.max(0.55, speedRatio));
      }
      const bobY = Math.sin(this._walkBobPhase) * this._walkBobAmp;
      const eyeY = this.position.y + FIRST_PERSON_EYE_HEIGHT + bobY;

      this.camera.position.set(this.position.x, eyeY, this.position.z);

      const cosP = Math.cos(this.cameraPitch);
      const lookX = this.position.x + fwdX * cosP * 10.0;
      const lookY = eyeY + Math.sin(this.cameraPitch) * 10.0;
      const lookZ = this.position.z + fwdZ * cosP * 10.0;
      this.camera.lookAt(lookX, lookY, lookZ);
      this._shoulderBlend = 0.0;
      this._initializedCam = true;
      return;
    }

    // 3rd-person (GTA IV right-shoulder horizon framing) or pose view
    const targetShoulder = this.cameraMode === 'third' ? 1.0 : 0.0;
    this._shoulderBlend = THREE.MathUtils.lerp(this._shoulderBlend, targetShoulder, 1 - Math.exp(-dt * 8.0));
    const latOffset = THIRD_PERSON_SHOULDER_OFFSET * this._shoulderBlend;

    const baseDist = this.cameraMode === 'pose' ? (isPortrait ? 3.15 : 2.65) : isPortrait ? 4.35 : 3.85;
    const lookHeight = this.cameraMode === 'pose' ? 1.32 : THIRD_PERSON_LOOK_HEIGHT;

    const shoulderX = rightX * latOffset;
    const shoulderZ = rightZ * latOffset;

    const targetX = this.position.x + shoulderX;
    const targetY = this.position.y + lookHeight;
    const targetZ = this.position.z + shoulderZ;
    this._camTarget.set(targetX, targetY, targetZ);

    const horizDist = baseDist * Math.cos(this.cameraPitch);
    const rawCamX = targetX + Math.sin(this.cameraYaw) * horizDist;
    const rawCamZ = targetZ + Math.cos(this.cameraYaw) * horizDist;
    let camY = targetY + Math.sin(this.cameraPitch) * baseDist;

    // Multi-sample ray pull-in from player anchor to desired camera position so walls never clip
    const rayHit = this._resolveCameraRay(this.position.x, this.position.z, rawCamX, rawCamZ, baseDist);
    const targetDist = Math.max(0.65, rayHit.hitDist);
    if (this._camDistCurrent === null) {
      this._camDistCurrent = targetDist;
    } else {
      const rate = targetDist < this._camDistCurrent ? 18.0 : 5.5;
      this._camDistCurrent = THREE.MathUtils.lerp(this._camDistCurrent, targetDist, 1 - Math.exp(-dt * rate));
    }

    const distScale = rayHit.hitDist > 0.05 ? Math.min(1.0, this._camDistCurrent / rayHit.hitDist) : 1.0;
    const camX = this.position.x + (rayHit.x - this.position.x) * distScale;
    const camZ = this.position.z + (rayHit.z - this.position.z) * distScale;

    // Prevent camera from dipping below street/hill DEM terrain
    const camGroundY = this.terrain.getHeightAt(camX, camZ) + 0.44;
    if (camY < camGroundY) camY = camGroundY;

    this._desiredCamPos.set(camX, camY, camZ);
    if (!this._initializedCam) {
      this.camera.position.copy(this._desiredCamPos);
      this._currentLookAt.copy(this._camTarget);
      this._initializedCam = true;
    } else {
      const camLerp = 1 - Math.exp(-dt * 14.0);
      this.camera.position.lerp(this._desiredCamPos, camLerp);
      this._currentLookAt.lerp(this._camTarget, 1 - Math.exp(-dt * 16.0));
    }
    this.camera.lookAt(this._currentLookAt);
  }
}

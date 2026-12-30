import * as THREE from 'three';
import { ProceduralHumanRig } from './humanRig.js';

function shortestAngleDiff(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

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

    // Camera spherical orbit state
    this.cameraYaw = Math.PI; // Behind character when characterYaw = 0 -> camera sits at -Z looking +Z!
    this.cameraPitch = 0.14;
    this.heroViewActive = false; // "人物を見る / ポーズ" front-framing toggle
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
    this._initializedCam = false;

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
    this.leverVector.x = THREE.MathUtils.clamp(nx, -1, 1);
    this.leverVector.y = THREE.MathUtils.clamp(ny, -1, 1);
  }

  rotateCamera(deltaYaw, deltaPitch) {
    this.cameraYaw -= deltaYaw;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + deltaPitch, -0.32, 0.72);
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

  toggleHeroPoseView() {
    this.heroViewActive = !this.heroViewActive;
    if (this.heroViewActive) {
      // Swing camera smoothly in front of protagonist to admire character + street backdrop
      this.cameraYaw = this.characterYaw + 0.32;
      this.cameraPitch = 0.08;
      this.poseTimer = 6.0;
    } else {
      this.cameraYaw = this.characterYaw + Math.PI;
      this.cameraPitch = 0.14;
      this.poseTimer = 0;
    }
    return this.heroViewActive;
  }

  teleportTo(x, z, yaw = 0) {
    const gy = this.terrain.getHeightAt(x, z);
    this.position.set(x, gy, z);
    this.verticalVel = 0;
    this.isGrounded = true;
    this.characterYaw = yaw;
    this.heroViewActive = false;
    // Place camera directly behind character facing yaw direction
    this.cameraYaw = yaw + Math.PI;
    this.cameraPitch = 0.13;
    this._initializedCam = false;
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.characterYaw;
  }

  update(dt, aspect = 1.0) {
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
    // Camera sits at offset (sin(cameraYaw), cos(cameraYaw)) * dist from player,
    // so camera look-forward vector in XZ is (-sin(cameraYaw), -cos(cameraYaw))!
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
    const targetSpeed = dirLen > 0.01 ? (isRunning ? maxRunSpeed : maxWalkSpeed * Math.max(0.35, inputMag)) : 0;

    if (dirLen > 0.01) {
      worldDirX /= dirLen;
      worldDirZ /= dirLen;
      const desiredYaw = Math.atan2(worldDirX, worldDirZ);
      const diff = shortestAngleDiff(this.characterYaw, desiredYaw);
      this.characterYaw += diff * (1 - Math.exp(-dt * 12.5));

      // Gently auto-follow behind character when walking forward unless viewing hero front mode
      if (!this.heroViewActive && moveForward > 0.45 && Math.abs(moveRight) < 0.6) {
        const targetCamYaw = this.characterYaw + Math.PI;
        const camDiff = shortestAngleDiff(this.cameraYaw, targetCamYaw);
        this.cameraYaw += camDiff * dt * 0.85;
      }
    }

    const accel = this.isGrounded ? 13.0 : 5.0;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, worldDirX * targetSpeed, 1 - Math.exp(-dt * accel));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, worldDirZ * targetSpeed, 1 - Math.exp(-dt * accel));

    // 3. Apply horizontal movement + building polygon collision slide
    const nextX = this.position.x + this.velocity.x * dt;
    const nextZ = this.position.z + this.velocity.z * dt;
    const resolved = this.cityManager.resolveCollision(nextX, nextZ, 0.44);
    this.position.x = resolved.x;
    this.position.z = resolved.z;

    // 4. Vertical gravity & terrain DEM grounding
    const groundY = this.terrain.getHeightAt(this.position.x, this.position.z);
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
      this.position.y = groundY;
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
      heightAboveGround: Math.max(0, this.position.y - groundY),
      isPosing: this.heroViewActive || this.poseTimer > 0,
    });

    if (stepped && this.audio) {
      this.audio.playFootstep(isRunning);
    }

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.characterYaw;

    // 6. Responsive Smartphone Portrait & Desktop 3rd-Person Camera Framing
    const isPortrait = aspect < 0.95;
    const targetFov = isPortrait ? 68 : 54;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 0.25);
      this.camera.updateProjectionMatrix();
    }

    const baseDist = this.heroViewActive ? (isPortrait ? 3.05 : 2.55) : isPortrait ? 4.15 : 3.45;
    const lookHeight = this.heroViewActive ? 1.28 : 1.38;

    this._camTarget.set(this.position.x, this.position.y + lookHeight, this.position.z);

    const horizDist = baseDist * Math.cos(this.cameraPitch);
    let camX = this._camTarget.x + Math.sin(this.cameraYaw) * horizDist;
    let camZ = this._camTarget.z + Math.cos(this.cameraYaw) * horizDist;
    let camY = this._camTarget.y + Math.sin(this.cameraPitch) * baseDist;

    // Prevent camera from backing into adjacent building walls
    const camSafe = this.cityManager.resolveCollision(camX, camZ, 0.52);
    camX = camSafe.x;
    camZ = camSafe.z;

    // Prevent camera from dipping below street/hill DEM terrain
    const camGroundY = this.terrain.getHeightAt(camX, camZ) + 0.45;
    if (camY < camGroundY) camY = camGroundY;

    this._desiredCamPos.set(camX, camY, camZ);
    if (!this._initializedCam) {
      this.camera.position.copy(this._desiredCamPos);
      this._initializedCam = true;
    } else {
      this.camera.position.lerp(this._desiredCamPos, 1 - Math.exp(-dt * 14.0));
    }
    this.camera.lookAt(this._camTarget);
  }
}

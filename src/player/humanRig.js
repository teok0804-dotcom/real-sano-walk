import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const MODEL_URL = 'models/protagonist_gnm.glb';
const TWILL_NORMAL_URL = 'textures/mapsynth/twill_nor.webp';

/**
 * Real Google GNM + Blender 4.0 rigged urban protagonist ("Real Tenjin Walk" style),
 * featuring bone-roll-invariant skeletal locomotion (walk/run/jump/landing/idle/wave pose),
 * subtle MapSynth fabric micro-normal detail, and an instant lightweight fallback silhouette
 * displayed during the ~100ms async GLB load.
 */
export class ProceduralHumanRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'ProtagonistRig';

    this.animTime = 0;
    this.idleTime = 0;
    this.poseBlend = 0;
    this.runBlend = 0;
    this.airBlend = 0;
    this.landCompression = 0;
    this.wasGrounded = true;
    this.prevVerticalVel = 0;
    this.blinkTimer = 2.4;

    // Reusable math temporaries (zero per-frame allocations)
    this._tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
    this._tmpDelta = new THREE.Quaternion();
    this._tmpVec = new THREE.Vector3();

    // Bone-roll-invariant rig registry populated when protagonist_gnm.glb loads
    this.gnmModel = null;
    this.gnmReady = false;
    this.bones = new Map();
    this.hipsRecord = null;
    this.skinnedMaterials = [];
    this.twillNormalTex = null;

    this._buildContactShadow();
    this._buildFallbackSilhouette();
    this._loadGnmCharacter();
  }

  _buildContactShadow() {
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0.0, 'rgba(12, 15, 20, 0.52)');
    grad.addColorStop(0.45, 'rgba(12, 15, 20, 0.28)');
    grad.addColorStop(0.76, 'rgba(12, 15, 20, 0.10)');
    grad.addColorStop(1.0, 'rgba(12, 15, 20, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowGeom = new THREE.CircleGeometry(0.43, 24);
    shadowGeom.rotateX(-Math.PI / 2);

    this.contactShadow = new THREE.Mesh(
      shadowGeom,
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    this.contactShadow.name = 'ProtagonistContactShadow';
    this.contactShadow.position.y = 0.018;
    this.contactShadow.scale.set(1.0, 1.0, 0.86);
    this.contactShadow.renderOrder = 3;
    this.contactShadow.userData.skipGtao = true;
    this.root.add(this.contactShadow);
  }

  /**
   * Lightweight grounded brown-coat silhouette visible immediately on frame 0
   * while models/protagonist_gnm.glb finishes loading.
   */
  _buildFallbackSilhouette() {
    this.fallbackGroup = new THREE.Group();
    this.fallbackGroup.name = 'ProtagonistFallback';
    this.root.add(this.fallbackGroup);

    const coatMat = new THREE.MeshStandardMaterial({ color: '#5f4735', roughness: 0.72, metalness: 0.04 });
    const knitMat = new THREE.MeshStandardMaterial({ color: '#18191d', roughness: 0.85 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#4e3b2c', roughness: 0.76 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#161515', roughness: 0.38, metalness: 0.12 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#e2b696', roughness: 0.58 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#181615', roughness: 0.68 });

    const hips = new THREE.Group();
    hips.position.y = 0.92;
    this.fallbackGroup.add(hips);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.15, 0.20), pantsMat);
    hips.add(pelvis);

    const spine = new THREE.Group();
    spine.position.y = 0.08;
    hips.add(spine);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.22), coatMat);
    torso.position.y = 0.25;
    spine.add(torso);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.09, 10), knitMat);
    collar.position.y = 0.52;
    spine.add(collar);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.56, 0);
    spine.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 12, 10), skinMat);
    head.scale.set(0.92, 1.08, 0.98);
    head.position.set(0, 0.16, 0.01);
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat
    );
    hair.scale.set(0.95, 1.08, 1.02);
    hair.position.set(0, 0.17, 0.0);
    hair.rotation.x = -0.32;
    headGroup.add(head, hair);

    const buildArm = (x) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(x, 0.44, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.22, 3, 6), coatMat);
      upper.position.y = -0.14;
      const elbow = new THREE.Group();
      elbow.position.y = -0.26;
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.20, 3, 6), coatMat);
      fore.position.y = -0.12;
      elbow.add(fore);
      shoulder.add(upper, elbow);
      spine.add(shoulder);
      return { shoulder, elbow };
    };

    const buildLeg = (x) => {
      const hip = new THREE.Group();
      hip.position.set(x, -0.04, 0);
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.34, 3, 8), pantsMat);
      thigh.position.y = -0.21;
      const knee = new THREE.Group();
      knee.position.y = -0.43;
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.34, 3, 8), pantsMat);
      shin.position.y = -0.20;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.23), shoeMat);
      shoe.position.set(0, -0.42, 0.045);
      knee.add(shin, shoe);
      hip.add(thigh, knee);
      hips.add(hip);
      return { hip, knee };
    };

    this.fb = {
      hips,
      spine,
      headGroup,
      armL: buildArm(0.225),
      armR: buildArm(-0.225),
      legL: buildLeg(0.10),
      legR: buildLeg(-0.10),
    };

    this.fallbackGroup.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = false;
      }
    });
  }

  _disposeFallback() {
    if (!this.fallbackGroup) return;
    const disposedMats = new Set();
    this.fallbackGroup.traverse((child) => {
      if (child.isMesh) {
        if (child.geometry) child.geometry.dispose();
        if (child.material && !disposedMats.has(child.material)) {
          disposedMats.add(child.material);
          child.material.dispose();
        }
      }
    });
    this.root.remove(this.fallbackGroup);
    this.fallbackGroup = null;
    this.fb = null;
  }

  _loadTwillNormal() {
    const texLoader = new THREE.TextureLoader();
    texLoader.load(
      TWILL_NORMAL_URL,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(6, 6);
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        this.twillNormalTex = tex;

        // Apply lazily to any already-loaded UV-mapped skinned materials
        for (const entry of this.skinnedMaterials) {
          if (entry.hasUV && !entry.material.normalMap) {
            entry.material.normalMap = tex;
            entry.material.normalScale.set(0.15, 0.15);
            entry.material.needsUpdate = true;
          }
        }
      },
      undefined,
      () => {
        // Optional subtle fabric micro-normal; silently continue if unavailable
      }
    );
  }

  _loadGnmCharacter() {
    this._loadTwillNormal();

    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      (gltf) => {
        const model = gltf.scene;
        model.name = 'ProtagonistGNM';

        // Reset root transform locally so captured rest quaternions are strictly
        // in character space (+X = left, +Y = up, +Z = forward), unaffected by scene yaw.
        model.position.set(0, 0, 0);
        model.quaternion.identity();
        model.scale.set(1, 1, 1);
        model.updateMatrixWorld(true);

        // Capture bone-roll-invariant rest pose for every exported THREE.Bone
        this.bones.clear();
        const boneList = [];
        model.traverse((obj) => {
          if (obj.isBone) {
            const restLocalQuat = obj.quaternion.clone();
            const restWorldQuat = obj.getWorldQuaternion(new THREE.Quaternion());
            const restWorldQuatInv = restWorldQuat.clone().invert();
            const restPos = obj.position.clone();
            const rec = {
              bone: obj,
              restLocalQuat,
              restWorldQuat,
              restWorldQuatInv,
              restPos,
              currentDelta: new THREE.Quaternion(),
            };
            this.bones.set(obj.name, rec);
            boneList.push(rec);
          }
        });

        // Capture hips parent frame so root-space hip translations are invariant
        // to any Blender Armature node orientation/scale.
        const hipsRec = this.bones.get('hips');
        if (hipsRec && hipsRec.bone.parent) {
          const pWorldQ = hipsRec.bone.parent.getWorldQuaternion(new THREE.Quaternion());
          const pWorldS = hipsRec.bone.parent.getWorldScale(new THREE.Vector3());
          this.hipsRecord = {
            ...hipsRec,
            parentWorldQuatInv: pWorldQ.invert(),
            parentScaleInv: new THREE.Vector3(
              pWorldS.x !== 0 ? 1 / pWorldS.x : 1,
              pWorldS.y !== 0 ? 1 / pWorldS.y : 1,
              pWorldS.z !== 0 ? 1 / pWorldS.z : 1
            ),
          };
        } else if (hipsRec) {
          this.hipsRecord = {
            ...hipsRec,
            parentWorldQuatInv: new THREE.Quaternion(),
            parentScaleInv: new THREE.Vector3(1, 1, 1),
          };
        }

        // Configure SkinnedMesh / Mesh shadow, culling & PBR vertex-color materials
        this.skinnedMaterials = [];
        const configuredMats = new Set();
        model.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.castShadow = true;
          obj.receiveShadow = false;
          if (obj.isSkinnedMesh) {
            obj.frustumCulled = false;
          }

          const hasColor = Boolean(obj.geometry && obj.geometry.attributes && obj.geometry.attributes.color);
          const hasUV = Boolean(obj.geometry && obj.geometry.attributes && obj.geometry.attributes.uv);

          const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
          const outMats = rawMats.map((rawMat) => {
            let mat = rawMat;
            if (!mat || !mat.isMeshStandardMaterial) {
              mat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                roughness: 0.68,
                metalness: 0.04,
              });
            }
            if (!configuredMats.has(mat)) {
              configuredMats.add(mat);
              mat.vertexColors = hasColor;
              if (hasColor && !mat.map) {
                mat.color.setHex(0xffffff);
              }
              mat.roughness = 0.68;
              mat.metalness = 0.04;
              mat.envMapIntensity = 0.55;
              if (hasUV && this.twillNormalTex && !mat.normalMap) {
                mat.normalMap = this.twillNormalTex;
                mat.normalScale.set(0.15, 0.15);
              }
              mat.needsUpdate = true;
              this.skinnedMaterials.push({ material: mat, hasUV });
            }
            return mat;
          });
          obj.material = Array.isArray(obj.material) ? outMats : outMats[0];
        });

        // Swap cleanly from fallback silhouette to the real GNM rigged character
        this.gnmModel = model;
        this.root.add(model);
        this.gnmReady = boneList.length > 0;
        this._disposeFallback();
      },
      undefined,
      (err) => {
        console.warn('[ProceduralHumanRig] Failed to load protagonist_gnm.glb, keeping fallback:', err);
      }
    );
  }

  /**
   * Apply a bone-roll-invariant character-space rotation delta onto a bone,
   * smoothly slerping from the bone's previous delta for fluid state transitions.
   *
   * Character space: +X = left, +Y = up, +Z = forward.
   * Around +X: negative rx swings hanging thigh/arm FORWARD (+Z);
   *            positive rx bends knee/shin BACKWARD (-Z) or leans spine forward (+Z).
   * Around +Y: positive ry turns front toward character's left (+X).
   * Around +Z: positive rz swings left hanging arm outward (+X) / tilts spine right (-X).
   */
  _blendBoneCharRot(name, rx, ry, rz, blendAlpha, order = 'XYZ') {
    const rec = this.bones.get(name);
    if (!rec) return;

    this._tmpEuler.set(rx, ry, rz, order);
    this._tmpDelta.setFromEuler(this._tmpEuler);
    rec.currentDelta.slerp(this._tmpDelta, blendAlpha);

    // W_p * L_0 * W_0^-1 * Delta_C * W_0 = Delta_p * Delta_C * W_0
    rec.bone.quaternion
      .copy(rec.restLocalQuat)
      .multiply(rec.restWorldQuatInv)
      .multiply(rec.currentDelta)
      .multiply(rec.restWorldQuat);
  }

  /**
   * Apply a character-space translation offset (dx, dy, dz) to the hips bone,
   * invariant to parent Armature orientation or scale.
   */
  _setHipsOffset(dx, dy, dz) {
    if (!this.hipsRecord) return;
    this._tmpVec.set(dx, dy, dz);
    this._tmpVec.applyQuaternion(this.hipsRecord.parentWorldQuatInv);
    this._tmpVec.multiply(this.hipsRecord.parentScaleInv);
    this.hipsRecord.bone.position.copy(this.hipsRecord.restPos).add(this._tmpVec);
  }

  _updateFallback(moveAmt, isRunning, isGrounded, verticalVel, s, c) {
    if (!this.fb) return;
    const { hips, spine, headGroup, armL, armR, legL, legR } = this.fb;

    if (!isGrounded) {
      const rise = THREE.MathUtils.clamp(verticalVel * 0.1, -0.35, 0.35);
      hips.position.y = 0.94;
      spine.rotation.x = 0.12 - rise * 0.2;
      spine.rotation.y = 0;
      legL.hip.rotation.x = -0.45;
      legL.knee.rotation.x = 0.72;
      legR.hip.rotation.x = 0.18;
      legR.knee.rotation.x = 0.42;
      armL.shoulder.rotation.x = -0.35;
      armL.shoulder.rotation.z = 0.18;
      armL.elbow.rotation.x = -0.5;
      armR.shoulder.rotation.x = 0.22;
      armR.shoulder.rotation.z = -0.18;
      armR.elbow.rotation.x = -0.42;
    } else if (moveAmt > 0.05) {
      const strideAmp = isRunning ? 0.8 : 0.48 * moveAmt;
      const bounce = (isRunning ? 0.052 : 0.025) * Math.abs(c) * moveAmt;
      hips.position.y = 0.92 + bounce - (isRunning ? 0.028 : 0);
      hips.rotation.y = -s * 0.07 * moveAmt;
      spine.rotation.x = (isRunning ? 0.2 : 0.05) * moveAmt;
      spine.rotation.y = s * 0.1 * moveAmt;
      legL.hip.rotation.x = -s * strideAmp;
      legL.knee.rotation.x = 0.06 + Math.max(0, c) * (isRunning ? 1.05 : 0.58) * moveAmt;
      legR.hip.rotation.x = s * strideAmp;
      legR.knee.rotation.x = 0.06 + Math.max(0, -c) * (isRunning ? 1.05 : 0.58) * moveAmt;
      const armAmp = isRunning ? 0.72 : 0.38 * moveAmt;
      const elbowBase = isRunning ? -0.95 : -0.22;
      armL.shoulder.rotation.x = s * armAmp;
      armL.shoulder.rotation.z = 0.015;
      armL.elbow.rotation.x = elbowBase;
      armR.shoulder.rotation.x = -s * armAmp;
      armR.shoulder.rotation.z = -0.015;
      armR.elbow.rotation.x = elbowBase;
    } else {
      const breath = Math.sin(this.idleTime) * 0.012;
      hips.position.y = 0.92 + breath * 0.35;
      hips.rotation.y = 0;
      spine.rotation.x = breath;
      spine.rotation.y = Math.sin(this.idleTime * 0.5) * 0.03;
      headGroup.rotation.y = Math.sin(this.idleTime * 0.42) * 0.1;
      legL.hip.rotation.x = 0;
      legL.knee.rotation.x = 0.03;
      legR.hip.rotation.x = 0;
      legR.knee.rotation.x = 0.03;
      armL.shoulder.rotation.x = -0.03;
      armL.shoulder.rotation.z = 0.02;
      armL.elbow.rotation.x = -0.22;
      const wave = Math.sin(this.idleTime * 4.5) * 0.32;
      armR.shoulder.rotation.x = THREE.MathUtils.lerp(-0.03, 0.0, this.poseBlend);
      armR.shoulder.rotation.y = THREE.MathUtils.lerp(0.0, 0.45, this.poseBlend);
      armR.shoulder.rotation.z = THREE.MathUtils.lerp(-0.02, -1.55, this.poseBlend);
      armR.elbow.rotation.x = THREE.MathUtils.lerp(-0.22, 0.25, this.poseBlend);
      armR.elbow.rotation.z = THREE.MathUtils.lerp(0, -1.35 + wave, this.poseBlend);
    }
  }

  /**
   * @param {number} dt
   * @param {{ speedRatio: number, isRunning: boolean, isGrounded: boolean, verticalVel: number, heightAboveGround?: number, isPosing: boolean }} state
   * @returns {boolean} true when a foot strikes the ground this frame
   */
  update(dt, state) {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const {
      speedRatio = 0,
      isRunning = false,
      isGrounded = true,
      verticalVel = 0,
      heightAboveGround = 0,
      isPosing = false,
    } = state;

    let footstepTriggered = false;

    // Detect landing moment to drive natural knee-compression cushion
    if (!this.wasGrounded && isGrounded) {
      this.landCompression = Math.min(1.0, Math.abs(this.prevVerticalVel) / 6.2);
    }
    this.wasGrounded = isGrounded;
    this.prevVerticalVel = verticalVel;
    this.landCompression *= Math.exp(-safeDt * 9.5);

    // Smooth locomotion regime blends
    const targetRun = isGrounded && isRunning ? 1.0 : 0.0;
    const targetAir = isGrounded ? 0.0 : 1.0;
    const targetPose = isPosing && speedRatio < 0.08 && isGrounded ? 1.0 : 0.0;

    this.runBlend = THREE.MathUtils.lerp(this.runBlend, targetRun, 1 - Math.exp(-safeDt * 10));
    this.airBlend = THREE.MathUtils.lerp(this.airBlend, targetAir, 1 - Math.exp(-safeDt * 14));
    this.poseBlend = THREE.MathUtils.lerp(this.poseBlend, targetPose, 1 - Math.exp(-safeDt * 7.5));

    // Advance idle clock & stride phase
    this.idleTime += safeDt * 1.9;
    const prevPhase = this.animTime;

    // Note: CharacterController passes speedRatio = horizSpeed / maxWalkSpeed (3.45),
    // so normal walk ~1.0 and running (6.6) ~1.91.
    const isMoving = isGrounded && speedRatio > 0.04;
    if (isMoving) {
      const walkFreq = 6.7 * THREE.MathUtils.clamp(speedRatio, 0.42, 1.25);
      const runFreq = 10.6 * THREE.MathUtils.clamp(speedRatio / 1.85, 0.72, 1.24);
      const freq = THREE.MathUtils.lerp(walkFreq, runFreq, this.runBlend);
      this.animTime += safeDt * freq;

      // Foot strike occurs twice per 2*PI stride cycle (at PI/2 and 3*PI/2)
      const prevStep = Math.floor((prevPhase + Math.PI * 0.5) / Math.PI);
      const curStep = Math.floor((this.animTime + Math.PI * 0.5) / Math.PI);
      if (curStep !== prevStep) {
        footstepTriggered = true;
      }
    }

    const walkAmt = isGrounded ? THREE.MathUtils.clamp(speedRatio, 0, 1.0) : 0;
    const moveAmt = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(walkAmt, THREE.MathUtils.clamp(speedRatio / 1.75, 0, 1.05), this.runBlend),
      0,
      1.05
    );
    const s = Math.sin(this.animTime);
    const c = Math.cos(this.animTime);

    // Update fallback silhouette while GLB is loading
    if (!this.gnmReady) {
      this._updateFallback(moveAmt, isRunning, isGrounded, verticalVel, s, c);
    } else {
      this._updateGnmSkeleton(safeDt, moveAmt, verticalVel, s, c);
    }

    // Scale ground contact shadow subtly with jump height (keep oval proportions)
    const airH = Math.max(0, heightAboveGround || 0);
    const sScale = THREE.MathUtils.clamp(1.0 - airH * 0.22, 0.42, 1.0);
    this.contactShadow.scale.set(sScale, 1.0, sScale * 0.86);
    this.contactShadow.position.y = -airH + 0.018;

    return footstepTriggered;
  }

  _updateGnmSkeleton(dt, moveAmt, verticalVel, s, c) {
    // Responsive slerp keeps steady walk/run crisp while smoothing mode transitions
    const boneAlpha = 1 - Math.exp(-dt * (this.airBlend > 0.2 ? 14 : 18));
    const breath = Math.sin(this.idleTime) * 0.016;
    const weightShift = Math.sin(this.idleTime * 0.42);
    const land = this.landCompression;

    // ---------------------------------------------------------
    // 1. IDLE / STANDING BASE + FRIENDLY WAVE POSE
    // ---------------------------------------------------------
    let hipX = weightShift * 0.012;
    let hipY = breath * 0.28 - land * 0.085;
    let hipZ = 0;
    let hipRx = land * 0.08;
    let hipRy = THREE.MathUtils.lerp(weightShift * 0.028, -0.09, this.poseBlend);
    let hipRz = weightShift * 0.016;

    let spine1Rx = breath * 0.45 + land * 0.06;
    let spine2Rx = breath * 0.78 + land * 0.06;
    let spine3Rx = breath * 0.55 + land * 0.04;
    let spine1Ry = THREE.MathUtils.lerp(0, 0.04, this.poseBlend);
    let spine2Ry = THREE.MathUtils.lerp(Math.sin(this.idleTime * 0.5) * 0.018, 0.06, this.poseBlend);
    let spine3Ry = THREE.MathUtils.lerp(Math.sin(this.idleTime * 0.5) * 0.022, 0.06, this.poseBlend);
    let spine1Rz = -weightShift * 0.010;
    let spine2Rz = -weightShift * 0.008;
    let spine3Rz = 0;

    let neckRx = THREE.MathUtils.lerp(0, -0.03, this.poseBlend);
    let neckRy = THREE.MathUtils.lerp(Math.sin(this.idleTime * 0.36) * 0.055, 0.04, this.poseBlend);
    let headRx = THREE.MathUtils.lerp(-0.01 + breath * 0.35, -0.05, this.poseBlend);
    let headRy = THREE.MathUtils.lerp(Math.sin(this.idleTime * 0.36) * 0.09, 0.08, this.poseBlend);
    let headRz = THREE.MathUtils.lerp(0, -0.06, this.poseBlend);

    // Slight natural knee softness + landing compression
    let legLRx = -land * 0.28;
    let kneeLRx = 0.03 + land * 0.52;
    let footLRx = -land * 0.24;
    let legRRx = 0.015 - land * 0.28;
    let kneeRRx = 0.04 + land * 0.52;
    let footRRx = -0.01 - land * 0.24;

    // Relaxed natural standing arms (~0.18 rad closer to torso than A-pose, clears wool coat by ~2.7cm)
    let shLRx = 0;
    let shLRy = 0;
    let shLRz = -0.11 + breath * 0.28;
    let armLRx = -0.08 + breath * 0.20;
    let armLRy = 0;
    let armLRz = -0.11 + breath * 0.16;
    let elLRx = -0.34 - breath * 0.18;
    let elLRz = 0;
    let handLRx = -0.05;
    let handLRz = 0;

    // Right arm symmetric rest posture, blending smoothly into friendly wave when posing
    const waveCycle = Math.sin(this.idleTime * 3.2);
    const waveLag = Math.sin(this.idleTime * 3.2 - 0.55);
    let shRRx = 0;
    let shRRy = THREE.MathUtils.lerp(0, 0.14, this.poseBlend);
    let shRRz = THREE.MathUtils.lerp(0.11 - breath * 0.28, 0.02, this.poseBlend);
    let armRRx = THREE.MathUtils.lerp(-0.08 - breath * 0.16, 0.0, this.poseBlend);
    let armRRy = THREE.MathUtils.lerp(0.0, 0.45, this.poseBlend);
    let armRRz = THREE.MathUtils.lerp(0.11 - breath * 0.16, -0.72, this.poseBlend);
    let elRRx = THREE.MathUtils.lerp(-0.34 - breath * 0.16, 0.36, this.poseBlend);
    let elRRz = THREE.MathUtils.lerp(0, -1.78 + waveCycle * 0.26, this.poseBlend);
    let handRRx = -0.05;
    let handRRz = THREE.MathUtils.lerp(0, waveLag * 0.20, this.poseBlend);

    // ---------------------------------------------------------
    // 2. BIOMECHANICAL WALK / RUN CYCLE (blended by moveAmt)
    // ---------------------------------------------------------
    if (moveAmt > 0.01) {
      const r = this.runBlend;
      const m = moveAmt;

      // Positive leftSwing means LEFT leg swings forward (+Z -> negative rx)
      const leftSwing = s;
      const leftVel = c; // > 0 as left leg swings forward through mid-stance
      const rightSwing = -s;
      const rightVel = -c;

      const strideAmp = THREE.MathUtils.lerp(0.50, 0.84, r) * m;
      const forwardHipBias = THREE.MathUtils.lerp(0.01, -0.08, r) * m;
      const kneeSwingAmp = THREE.MathUtils.lerp(0.62, 1.18, r) * m;
      const kneeToeOffAmp = THREE.MathUtils.lerp(0.16, 0.30, r) * m;

      // Vertical double-bounce (high on mid-stance, low on heel-strike / toe-off)
      const bounceAmp = THREE.MathUtils.lerp(0.028, 0.058, r) * m;
      const baseDrop = THREE.MathUtils.lerp(-0.022, -0.045, r) * m;
      const gHipY = baseDrop + Math.abs(c) * bounceAmp - land * 0.08;
      const gHipX = -c * THREE.MathUtils.lerp(0.018, 0.022, r) * m;
      const gHipZ = THREE.MathUtils.lerp(0.0, 0.025, r) * m;

      // Pelvis counter-rotation & subtle swing-side hip drop
      const gHipRx = THREE.MathUtils.lerp(0.02, 0.10, r) * m + land * 0.06;
      const gHipRy = -leftSwing * THREE.MathUtils.lerp(0.075, 0.11, r) * m;
      const gHipRz = -c * THREE.MathUtils.lerp(0.026, 0.036, r) * m;

      // Distributed torso lean & counter-twist across spine_1..3
      const leanTotal = THREE.MathUtils.lerp(0.055, 0.24, r) * m + land * 0.12;
      const twistTotal = leftSwing * THREE.MathUtils.lerp(0.115, 0.18, r) * m;
      const sideTotal = c * THREE.MathUtils.lerp(0.025, 0.036, r) * m;

      const gSpine1Rx = leanTotal * 0.36;
      const gSpine2Rx = leanTotal * 0.36;
      const gSpine3Rx = leanTotal * 0.28;
      const gSpine1Ry = twistTotal * 0.30;
      const gSpine2Ry = twistTotal * 0.38;
      const gSpine3Ry = twistTotal * 0.32;
      const gSpine1Rz = sideTotal * 0.35;
      const gSpine2Rz = sideTotal * 0.35;
      const gSpine3Rz = sideTotal * 0.30;

      // Keep eyes calmly leveled forward down the street
      const gNeckRx = -leanTotal * 0.40;
      const gNeckRy = -twistTotal * 0.32;
      const gHeadRx = -leanTotal * 0.38 + Math.abs(c) * 0.015 * r;
      const gHeadRy = -twistTotal * 0.35;
      const gHeadRz = -sideTotal * 0.55;

      // Legs: hip swing, velocity-driven swing knee bend, crisp heel strike -> toe-off
      const gLegLRx = -leftSwing * strideAmp + forwardHipBias;
      const gKneeLRx =
        0.06 +
        Math.max(0, leftVel) * kneeSwingAmp +
        Math.max(0, -leftSwing) * kneeToeOffAmp +
        land * 0.38;
      const desiredFootL =
        (leftSwing > 0 ? -leftSwing * THREE.MathUtils.lerp(0.22, 0.16, r) : -leftSwing * 0.34) +
        Math.max(0, leftVel) * 0.10;
      const gFootLRx = -(gLegLRx + gKneeLRx) * 0.72 + desiredFootL * m;

      const gLegRRx = -rightSwing * strideAmp + forwardHipBias;
      const gKneeRRx =
        0.06 +
        Math.max(0, rightVel) * kneeSwingAmp +
        Math.max(0, -rightSwing) * kneeToeOffAmp +
        land * 0.38;
      const desiredFootR =
        (rightSwing > 0 ? -rightSwing * THREE.MathUtils.lerp(0.22, 0.16, r) : -rightSwing * 0.34) +
        Math.max(0, rightVel) * 0.10;
      const gFootRRx = -(gLegRRx + gKneeRRx) * 0.72 + desiredFootR * m;

      // Arms counter-swing opposite legs (left leg fwd -> right arm fwd!), tucked naturally beside coat
      const armAmp = THREE.MathUtils.lerp(0.36, 0.78, r) * m;
      const armBiasX = THREE.MathUtils.lerp(-0.06, 0.0, r) * m;
      const elbowBase = THREE.MathUtils.lerp(-0.30, -1.02, r);
      const elbowPump = THREE.MathUtils.lerp(0.22, 0.28, r);
      const armOutBase = THREE.MathUtils.lerp(-0.075, -0.015, r);
      const backClearL = Math.max(0, leftSwing) * THREE.MathUtils.lerp(0.055, 0.02, r) * m;
      const backClearR = Math.max(0, -leftSwing) * THREE.MathUtils.lerp(0.055, 0.02, r) * m;

      const gShLRx = leftSwing * 0.04 * m;
      const gShLRy = -leftSwing * 0.05 * m;
      const gShLRz = -0.10 + 0.015 * r;
      const gArmLRx = leftSwing * armAmp + armBiasX;
      const gArmLRy = 0;
      const gArmLRz = armOutBase + backClearL;
      const gElLRx = elbowBase - Math.max(0, -leftSwing) * elbowPump * m;
      const gHandLRx = -0.06;

      const gShRRx = -leftSwing * 0.04 * m;
      const gShRRy = -leftSwing * 0.05 * m;
      const gShRRz = 0.10 - 0.015 * r;
      const gArmRRx = -leftSwing * armAmp + armBiasX;
      const gArmRRy = 0;
      const gArmRRz = -(armOutBase + backClearR);
      const gElRRx = elbowBase - Math.max(0, leftSwing) * elbowPump * m;
      const gHandRRx = -0.06;

      // Blend idle -> walk/run by moveAmt
      const w = THREE.MathUtils.clamp(m, 0, 1);
      hipX = THREE.MathUtils.lerp(hipX, gHipX, w);
      hipY = THREE.MathUtils.lerp(hipY, gHipY, w);
      hipZ = THREE.MathUtils.lerp(hipZ, gHipZ, w);
      hipRx = THREE.MathUtils.lerp(hipRx, gHipRx, w);
      hipRy = THREE.MathUtils.lerp(hipRy, gHipRy, w);
      hipRz = THREE.MathUtils.lerp(hipRz, gHipRz, w);

      spine1Rx = THREE.MathUtils.lerp(spine1Rx, gSpine1Rx, w);
      spine2Rx = THREE.MathUtils.lerp(spine2Rx, gSpine2Rx, w);
      spine3Rx = THREE.MathUtils.lerp(spine3Rx, gSpine3Rx, w);
      spine1Ry = THREE.MathUtils.lerp(spine1Ry, gSpine1Ry, w);
      spine2Ry = THREE.MathUtils.lerp(spine2Ry, gSpine2Ry, w);
      spine3Ry = THREE.MathUtils.lerp(spine3Ry, gSpine3Ry, w);
      spine1Rz = THREE.MathUtils.lerp(spine1Rz, gSpine1Rz, w);
      spine2Rz = THREE.MathUtils.lerp(spine2Rz, gSpine2Rz, w);
      spine3Rz = THREE.MathUtils.lerp(spine3Rz, gSpine3Rz, w);

      neckRx = THREE.MathUtils.lerp(neckRx, gNeckRx, w);
      neckRy = THREE.MathUtils.lerp(neckRy, gNeckRy, w);
      headRx = THREE.MathUtils.lerp(headRx, gHeadRx, w);
      headRy = THREE.MathUtils.lerp(headRy, gHeadRy, w);
      headRz = THREE.MathUtils.lerp(headRz, gHeadRz, w);

      legLRx = THREE.MathUtils.lerp(legLRx, gLegLRx, w);
      kneeLRx = THREE.MathUtils.lerp(kneeLRx, gKneeLRx, w);
      footLRx = THREE.MathUtils.lerp(footLRx, gFootLRx, w);
      legRRx = THREE.MathUtils.lerp(legRRx, gLegRRx, w);
      kneeRRx = THREE.MathUtils.lerp(kneeRRx, gKneeRRx, w);
      footRRx = THREE.MathUtils.lerp(footRRx, gFootRRx, w);

      shLRx = THREE.MathUtils.lerp(shLRx, gShLRx, w);
      shLRy = THREE.MathUtils.lerp(shLRy, gShLRy, w);
      shLRz = THREE.MathUtils.lerp(shLRz, gShLRz, w);
      armLRx = THREE.MathUtils.lerp(armLRx, gArmLRx, w);
      armLRy = THREE.MathUtils.lerp(armLRy, gArmLRy, w);
      armLRz = THREE.MathUtils.lerp(armLRz, gArmLRz, w);
      elLRx = THREE.MathUtils.lerp(elLRx, gElLRx, w);
      elLRz = THREE.MathUtils.lerp(elLRz, 0, w);
      handLRx = THREE.MathUtils.lerp(handLRx, gHandLRx, w);

      shRRx = THREE.MathUtils.lerp(shRRx, gShRRx, w);
      shRRy = THREE.MathUtils.lerp(shRRy, gShRRy, w);
      shRRz = THREE.MathUtils.lerp(shRRz, gShRRz, w);
      armRRx = THREE.MathUtils.lerp(armRRx, gArmRRx, w);
      armRRy = THREE.MathUtils.lerp(armRRy, gArmRRy, w);
      armRRz = THREE.MathUtils.lerp(armRRz, gArmRRz, w);
      elRRx = THREE.MathUtils.lerp(elRRx, gElRRx, w);
      elRRz = THREE.MathUtils.lerp(elRRz, 0, w);
      handRRx = THREE.MathUtils.lerp(handRRx, gHandRRx, w);
      handRRz = THREE.MathUtils.lerp(handRRz, 0, w);
    }

    // ---------------------------------------------------------
    // 3. JUMP LAUNCH & MID-AIR TUCK (blended by airBlend)
    // ---------------------------------------------------------
    if (this.airBlend > 0.01) {
      const a = this.airBlend;
      const rise = THREE.MathUtils.clamp(verticalVel / 5.5, -1, 1);

      hipX = THREE.MathUtils.lerp(hipX, 0, a);
      hipY = THREE.MathUtils.lerp(hipY, 0.02 + rise * 0.02, a);
      hipRx = THREE.MathUtils.lerp(hipRx, 0.06 - rise * 0.05, a);
      hipRy = THREE.MathUtils.lerp(hipRy, 0, a);
      hipRz = THREE.MathUtils.lerp(hipRz, 0, a);

      spine1Rx = THREE.MathUtils.lerp(spine1Rx, 0.06 - rise * 0.05, a);
      spine2Rx = THREE.MathUtils.lerp(spine2Rx, 0.06 - rise * 0.05, a);
      spine3Rx = THREE.MathUtils.lerp(spine3Rx, 0.04, a);
      spine1Ry = THREE.MathUtils.lerp(spine1Ry, 0, a);
      spine2Ry = THREE.MathUtils.lerp(spine2Ry, 0, a);
      spine3Ry = THREE.MathUtils.lerp(spine3Ry, 0, a);
      spine1Rz = THREE.MathUtils.lerp(spine1Rz, 0, a);
      spine2Rz = THREE.MathUtils.lerp(spine2Rz, 0, a);
      spine3Rz = THREE.MathUtils.lerp(spine3Rz, 0, a);

      neckRx = THREE.MathUtils.lerp(neckRx, -0.05, a);
      headRx = THREE.MathUtils.lerp(headRx, -0.05 + rise * -0.04, a);

      // Lead left knee tucked forward, trailing right leg balanced
      legLRx = THREE.MathUtils.lerp(legLRx, -0.58 - rise * 0.14, a);
      kneeLRx = THREE.MathUtils.lerp(kneeLRx, 0.92, a);
      footLRx = THREE.MathUtils.lerp(footLRx, 0.22, a);

      legRRx = THREE.MathUtils.lerp(legRRx, 0.16 - rise * 0.08, a);
      kneeRRx = THREE.MathUtils.lerp(kneeRRx, 0.56, a);
      footRRx = THREE.MathUtils.lerp(footRRx, 0.28, a);

      // Balancing arms raised outward/forward
      armLRx = THREE.MathUtils.lerp(armLRx, -0.42 - rise * 0.25, a);
      armLRz = THREE.MathUtils.lerp(armLRz, 0.34, a);
      elLRx = THREE.MathUtils.lerp(elLRx, -0.68, a);
      elLRz = THREE.MathUtils.lerp(elLRz, 0, a);

      armRRx = THREE.MathUtils.lerp(armRRx, 0.24 - rise * 0.35, a);
      armRRz = THREE.MathUtils.lerp(armRRz, -0.34, a);
      elRRx = THREE.MathUtils.lerp(elRRx, -0.56, a);
      elRRz = THREE.MathUtils.lerp(elRRz, 0, a);
      handRRz = THREE.MathUtils.lerp(handRRz, 0, a);
    }

    // ---------------------------------------------------------
    // 4. COMMIT BONE-ROLL-INVARIANT TRANSFORMS
    // ---------------------------------------------------------
    this._setHipsOffset(hipX, hipY, hipZ);

    this._blendBoneCharRot('hips', hipRx, hipRy, hipRz, boneAlpha);
    this._blendBoneCharRot('spine_1', spine1Rx, spine1Ry, spine1Rz, boneAlpha);
    this._blendBoneCharRot('spine_2', spine2Rx, spine2Ry, spine2Rz, boneAlpha);
    this._blendBoneCharRot('spine_3', spine3Rx, spine3Ry, spine3Rz, boneAlpha);
    this._blendBoneCharRot('neck', neckRx, neckRy, 0, boneAlpha);
    this._blendBoneCharRot('head', headRx, headRy, headRz, boneAlpha);

    this._blendBoneCharRot('left_shoulder', shLRx, shLRy, shLRz, boneAlpha);
    this._blendBoneCharRot('left_arm', armLRx, armLRy, armLRz, boneAlpha);
    this._blendBoneCharRot('left_elbow', elLRx, 0, elLRz, boneAlpha);
    this._blendBoneCharRot('left_hand', handLRx, 0, handLRz, boneAlpha);

    this._blendBoneCharRot('right_shoulder', shRRx, shRRy, shRRz, boneAlpha);
    this._blendBoneCharRot('right_arm', armRRx, armRRy, armRRz, boneAlpha);
    this._blendBoneCharRot('right_elbow', elRRx, 0, elRRz, boneAlpha);
    this._blendBoneCharRot('right_hand', handRRx, 0, handRRz, boneAlpha);

    this._blendBoneCharRot('left_leg', legLRx, 0, -0.045, boneAlpha);
    this._blendBoneCharRot('left_knee', kneeLRx, 0, 0, boneAlpha);
    this._blendBoneCharRot('left_foot', footLRx, 0, 0.045, boneAlpha);

    this._blendBoneCharRot('right_leg', legRRx, 0, 0.045, boneAlpha);
    this._blendBoneCharRot('right_knee', kneeRRx, 0, 0, boneAlpha);
    this._blendBoneCharRot('right_foot', footRRx, 0, -0.045, boneAlpha);
  }
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpDeltaQ = new THREE.Quaternion();

function prepForMerge(geom, { withUV = true, withColor = false, colorHex = null } = {}) {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const count = g.attributes.position.count;
  if (withUV) {
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
  } else if (g.attributes.uv) {
    g.deleteAttribute('uv');
  }
  if (withColor) {
    if (!g.attributes.color) {
      const c = new THREE.Color(colorHex || '#ffffff');
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = c.r;
        arr[i * 3 + 1] = c.g;
        arr[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
  } else if (g.attributes.color) {
    g.deleteAttribute('color');
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && !(withUV && attr === 'uv') && !(withColor && attr === 'color')) {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function createHeadlightBeamTexture() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // flipY=true default: canvas y=0 -> v=1 (-Z near headlight lens), canvas y=h -> v=0 (+Z far road tip)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, 'rgba(255, 240, 198, 0.72)');
  grad.addColorStop(0.28, 'rgba(255, 232, 178, 0.36)');
  grad.addColorStop(0.68, 'rgba(255, 224, 160, 0.10)');
  grad.addColorStop(1.0, 'rgba(255, 220, 150, 0.0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(w * 0.42, 0);
  ctx.lineTo(w * 0.58, 0);
  ctx.lineTo(w * 0.98, h);
  ctx.lineTo(w * 0.02, h);
  ctx.closePath();
  ctx.fill();

  // Soft lateral vignette so beam edges blend naturally on asphalt
  ctx.globalCompositeOperation = 'destination-in';
  const sideGrad = ctx.createLinearGradient(0, 0, w, 0);
  sideGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  sideGrad.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  sideGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  sideGrad.addColorStop(0.78, 'rgba(255,255,255,0.85)');
  sideGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ultra-lightweight InstancedMesh street furniture (crosswalks, synchronized Japanese traffic signals
 * with pedestrian boxes, white guardrails, parked commuter bicycles, MapSynth bark zelkova/park trees
 * with organic multi-lobe canopies, streetlamps) and upgraded vehicles + Google GNM pedestrians.
 */
export class StreetPropsAndLife {
  constructor(scene, terrain, materials, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'SanoPropsAndLife';
    this.scene.add(this.group);

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff6e5',
      emissive: new THREE.Color('#ffcf86'),
      emissiveIntensity: 0.08,
      roughness: 0.25,
    });

    this.sigGreenMat = new THREE.MeshBasicMaterial({ color: '#1ed682' });
    this.sigYellowMat = new THREE.MeshBasicMaterial({ color: '#2b2514' });
    this.sigRedMat = new THREE.MeshBasicMaterial({ color: '#3b1515' });

    this.sigGreenMatEW = new THREE.MeshBasicMaterial({ color: '#123828' });
    this.sigYellowMatEW = new THREE.MeshBasicMaterial({ color: '#2b2514' });
    this.sigRedMatEW = new THREE.MeshBasicMaterial({ color: '#ff3b30' });

    this.pedGreenMatNS = new THREE.MeshBasicMaterial({ color: '#1ed682' });
    this.pedRedMatNS = new THREE.MeshBasicMaterial({ color: '#3b1515' });
    this.pedGreenMatEW = new THREE.MeshBasicMaterial({ color: '#123828' });
    this.pedRedMatEW = new THREE.MeshBasicMaterial({ color: '#ff3b30' });

    this.signalPhase = 0; // 0..24s full cycle
    this.nsIsGreen = true;
    this.ewIsGreen = false;

    this.crowdLevel = 'low'; // 'off' | 'low' (default per user preference) | 'normal'
    this.vehicles = [];
    this.npcWalkers = [];
    this.headlightBeamMats = [];
    this.taxiLanternMats = [];
    this.lifeGroup = new THREE.Group();
    this.group.add(this.lifeGroup);

    this._buildCrosswalksAndSignals();
    this._buildGuardrailsAndBicycles();
    this._buildTreesAndStreetLamps();
    this._buildAmbientLifePool();
    this._loadGnmPedestriansAsync();
    this.setCrowdLevel('low');
  }

  _buildCrosswalksAndSignals() {
    const intersections = (this.meta.intersections || []).slice(0, 22);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#646c75', metalness: 0.48, roughness: 0.42 });
    const hoodMat = new THREE.MeshStandardMaterial({
      color: '#23282e',
      roughness: 0.56,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });
    const boxAccentMat = new THREE.MeshStandardMaterial({ color: '#d7dde3', roughness: 0.5, metalness: 0.2 });
    const pushBtnMat = new THREE.MeshStandardMaterial({ color: '#e6b822', roughness: 0.42, metalness: 0.15 });

    const cwGeom = new THREE.PlaneGeometry(1, 1);
    cwGeom.rotateX(-Math.PI / 2);

    const dummy = new THREE.Object3D();
    const cwCount = intersections.length * 4;
    const cwInst = new THREE.InstancedMesh(cwGeom, this.materials.crosswalkMaterial, cwCount);
    cwInst.receiveShadow = true;

    // Collect signal pole transforms first so static hardware renders in minimal InstancedMesh draw calls
    const sigTransforms = [];
    let cwIdx = 0;
    for (const it of intersections) {
      const rOffset = Math.max(5.5, it.width * 0.52);
      const cwW = Math.min(11.0, Math.max(5.2, it.width * 0.68));
      const cwD = 3.4;

      for (let side = 0; side < 4; side++) {
        const ang = it.angle + side * (Math.PI * 0.5);
        const cx = it.x + Math.cos(ang) * rOffset;
        const cz = it.z + Math.sin(ang) * rOffset;
        const cy = this.terrain.getHeightAt(cx, cz) + 0.085;

        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
        dummy.scale.set(cwW, 1, cwD);
        dummy.updateMatrix();
        cwInst.setMatrixAt(cwIdx++, dummy.matrix);
      }

      if (Math.hypot(it.x, it.z - 160) < 520 || Math.hypot(it.x - (-588), it.z - 532) < 150) {
        for (let dir = 0; dir < 2; dir++) {
          const isEW = dir === 1;
          const ang = it.angle + (isEW ? Math.PI * 0.5 : 0);
          const px = it.x + Math.cos(ang) * (rOffset + 1.8) + Math.cos(ang + Math.PI * 0.5) * (cwW * 0.52);
          const pz = it.z + Math.sin(ang) * (rOffset + 1.8) + Math.sin(ang + Math.PI * 0.5) * (cwW * 0.52);
          const py = this.terrain.getHeightAt(px, pz);
          sigTransforms.push({ x: px, y: py, z: pz, yaw: -ang + Math.PI * 0.5, isEW });
        }
      }
    }

    cwInst.count = cwIdx;
    cwInst.instanceMatrix.needsUpdate = true;
    this.group.add(cwInst);

    if (sigTransforms.length === 0) return;

    // Merged static Japanese traffic signal pole + arm + brace + base collar (1 draw call)
    const poleParts = [];
    const post = new THREE.CylinderGeometry(0.095, 0.135, 5.55, 8);
    post.translate(0, 2.775, 0);
    poleParts.push(prepForMerge(post, { withUV: false }));

    const baseCollar = new THREE.CylinderGeometry(0.18, 0.22, 0.36, 8);
    baseCollar.translate(0, 0.18, 0);
    poleParts.push(prepForMerge(baseCollar, { withUV: false }));

    const arm = new THREE.BoxGeometry(2.55, 0.10, 0.10);
    arm.translate(-1.2, 5.2, 0);
    poleParts.push(prepForMerge(arm, { withUV: false }));

    const upperBrace = new THREE.BoxGeometry(2.15, 0.065, 0.065);
    upperBrace.translate(-1.02, 5.46, 0);
    poleParts.push(prepForMerge(upperBrace, { withUV: false }));

    const diag = new THREE.BoxGeometry(1.12, 0.055, 0.055);
    diag.rotateZ(0.46);
    diag.translate(-0.5, 4.94, 0);
    poleParts.push(prepForMerge(diag, { withUV: false }));

    // Pedestrian signal mounting bracket
    const pedBracketTop = new THREE.BoxGeometry(0.32, 0.055, 0.055);
    pedBracketTop.translate(0.16, 3.34, 0);
    poleParts.push(prepForMerge(pedBracketTop, { withUV: false }));
    const pedBracketBot = new THREE.BoxGeometry(0.32, 0.055, 0.055);
    pedBracketBot.translate(0.16, 2.74, 0);
    poleParts.push(prepForMerge(pedBracketBot, { withUV: false }));

    const poleMerged = mergeGeometries(poleParts, false);
    const poleInst = new THREE.InstancedMesh(poleMerged, poleMat, sigTransforms.length);

    // Merged dark housings + visors (vehicular + pedestrian signal box) (1 draw call)
    const hoodParts = [];
    const mainBox = new THREE.BoxGeometry(1.24, 0.39, 0.32);
    mainBox.translate(-1.92, 5.2, 0);
    hoodParts.push(prepForMerge(mainBox, { withUV: false }));

    // Horizontal visors (庇) over each of the 3 vehicular lights
    for (const lx of [-2.29, -1.92, -1.55]) {
      const visor = new THREE.CylinderGeometry(0.135, 0.135, 0.24, 8, 1, true, -Math.PI * 0.6, Math.PI * 1.2);
      visor.rotateX(Math.PI * 0.5);
      visor.rotateZ(Math.PI);
      visor.translate(lx, 5.21, 0.21);
      hoodParts.push(prepForMerge(visor, { withUV: false }));
    }

    // Pedestrian signal box (歩行者用信号) housing
    const pedBox = new THREE.BoxGeometry(0.32, 0.72, 0.26);
    pedBox.translate(0.32, 3.04, 0.04);
    hoodParts.push(prepForMerge(pedBox, { withUV: false }));

    // Pedestrian signal sun hoods
    for (const ly of [3.20, 2.88]) {
      const pVisor = new THREE.BoxGeometry(0.24, 0.03, 0.18);
      pVisor.translate(0.32, ly + 0.11, 0.21);
      hoodParts.push(prepForMerge(pVisor, { withUV: false }));
    }

    const hoodMerged = mergeGeometries(hoodParts, false);
    const hoodInst = new THREE.InstancedMesh(hoodMerged, hoodMat, sigTransforms.length);

    // White backing trim plate & yellow pedestrian crossing call plate (1 draw call each)
    const plateGeom = new THREE.BoxGeometry(1.32, 0.45, 0.04);
    plateGeom.translate(-1.92, 5.2, -0.17);
    const plateInst = new THREE.InstancedMesh(plateGeom, boxAccentMat, sigTransforms.length);

    const pushBoxGeom = new THREE.BoxGeometry(0.12, 0.22, 0.09);
    pushBoxGeom.translate(0.0, 1.15, 0.14);
    const pushInst = new THREE.InstancedMesh(pushBoxGeom, pushBtnMat, sigTransforms.length);

    // Separate NS & EW lens instanced meshes for synchronized lights (10 tiny draw calls total for ALL intersections)
    const nsList = sigTransforms.filter((s) => !s.isEW);
    const ewList = sigTransforms.filter((s) => s.isEW);

    const bulbGeom = new THREE.SphereGeometry(0.11, 8, 8);
    const pedLensGeom = new THREE.PlaneGeometry(0.20, 0.22);

    const makeLensInst = (geom, mat, list, ox, oy, oz) => {
      if (list.length === 0) return null;
      const g = geom.clone();
      g.translate(ox, oy, oz);
      const inst = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
      return inst;
    };

    sigTransforms.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      hoodInst.setMatrixAt(i, dummy.matrix);
      plateInst.setMatrixAt(i, dummy.matrix);
      pushInst.setMatrixAt(i, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    hoodInst.instanceMatrix.needsUpdate = true;
    plateInst.instanceMatrix.needsUpdate = true;
    pushInst.instanceMatrix.needsUpdate = true;
    this.group.add(poleInst, hoodInst, plateInst, pushInst);

    // Vehicular NS bulbs
    makeLensInst(bulbGeom, this.sigGreenMat, nsList, -2.29, 5.2, 0.16);
    makeLensInst(bulbGeom, this.sigYellowMat, nsList, -1.92, 5.2, 0.16);
    makeLensInst(bulbGeom, this.sigRedMat, nsList, -1.55, 5.2, 0.16);
    // Pedestrian NS lenses
    makeLensInst(pedLensGeom, this.pedRedMatNS, nsList, 0.32, 3.20, 0.175);
    makeLensInst(pedLensGeom, this.pedGreenMatNS, nsList, 0.32, 2.88, 0.175);

    // Vehicular EW bulbs
    makeLensInst(bulbGeom, this.sigGreenMatEW, ewList, -2.29, 5.2, 0.16);
    makeLensInst(bulbGeom, this.sigYellowMatEW, ewList, -1.92, 5.2, 0.16);
    makeLensInst(bulbGeom, this.sigRedMatEW, ewList, -1.55, 5.2, 0.16);
    // Pedestrian EW lenses
    makeLensInst(pedLensGeom, this.pedRedMatEW, ewList, 0.32, 3.20, 0.175);
    makeLensInst(pedLensGeom, this.pedGreenMatEW, ewList, 0.32, 2.88, 0.175);
  }

  _buildGuardrailsAndBicycles() {
    const dummy = new THREE.Object3D();

    // --- 1. Authentic Japanese white sidewalk guardrails (白いガードレール) ---
    // Single InstancedMesh draw call across Ekimae-dori, City Hall & Reiheishi Kaido corners
    const grParts = [];
    const postL = new THREE.CylinderGeometry(0.042, 0.048, 0.82, 8);
    postL.translate(-1.35, 0.41, 0);
    grParts.push(prepForMerge(postL, { withUV: false }));

    const postM = new THREE.CylinderGeometry(0.042, 0.048, 0.82, 8);
    postM.translate(0, 0.41, 0);
    grParts.push(prepForMerge(postM, { withUV: false }));

    const postR = new THREE.CylinderGeometry(0.042, 0.048, 0.82, 8);
    postR.translate(1.35, 0.41, 0);
    grParts.push(prepForMerge(postR, { withUV: false }));

    const topRail = new THREE.CylinderGeometry(0.038, 0.038, 3.0, 8);
    topRail.rotateZ(Math.PI * 0.5);
    topRail.translate(0, 0.74, 0);
    grParts.push(prepForMerge(topRail, { withUV: false }));

    const midRail = new THREE.BoxGeometry(2.96, 0.12, 0.045);
    midRail.translate(0, 0.44, 0);
    grParts.push(prepForMerge(midRail, { withUV: false }));

    const guardrailGeom = mergeGeometries(grParts, false);
    const guardrailMat = new THREE.MeshStandardMaterial({
      color: '#eceff2',
      roughness: 0.40,
      metalness: 0.28,
    });

    const grSpecs = [
      // Sano Station South Exit approaches (avoiding crosswalk at z~15..36)
      { x: -15.8, z: 40.5, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 43.7, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 46.9, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 40.5, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 43.7, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 46.9, yaw: Math.PI * 0.5 },
      // Mid-boulevard & City Hall intersection corners (around (-20, 198))
      { x: -15.8, z: 175.0, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 178.2, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 181.4, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 175.0, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 178.2, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 215.5, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 218.7, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 215.5, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 218.7, yaw: Math.PI * 0.5 },
      // City Hall EW side guardrails
      { x: -34.5, z: 190.2, yaw: 0 },
      { x: -37.7, z: 190.2, yaw: 0 },
      // Reiheishi Kaido / Ekimae-dori main intersection corners (around (-44.5, 310))
      { x: -15.8, z: 292.0, yaw: Math.PI * 0.5 },
      { x: -15.8, z: 295.2, yaw: Math.PI * 0.5 },
      { x: 1.8, z: 292.0, yaw: Math.PI * 0.5 },
      { x: -60.5, z: 319.2, yaw: 0 },
      { x: -63.7, z: 319.2, yaw: 0 },
      { x: -29.0, z: 319.2, yaw: 0 },
      { x: -25.8, z: 319.2, yaw: 0 },
    ];

    const grInst = new THREE.InstancedMesh(guardrailGeom, guardrailMat, grSpecs.length);
    grInst.castShadow = true;
    grInst.receiveShadow = true;
    grSpecs.forEach((sp, i) => {
      const gy = this.terrain.getHeightAt(sp.x, sp.z);
      dummy.position.set(sp.x, gy - 0.02, sp.z);
      dummy.rotation.set(0, sp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      grInst.setMatrixAt(i, dummy.matrix);
    });
    grInst.instanceMatrix.needsUpdate = true;
    this.group.add(grInst);

    // --- 2. Neat row of parked Japanese commuter bicycles (駐輪場・自転車) near Sano Station South Exit ---
    // Positioned cleanly along x ~ -16.5, z ~ 14..26 (slight diagonal rack angle, avoiding tree/crosswalk)
    const bikeCoords = [];
    for (let i = 0; i < 10; i++) {
      const bz = 14.3 + i * 1.18;
      // Leave a tiny natural walking gap around z ~ 20.2
      const bx = -16.6 + (i % 2 === 0 ? 0.0 : 0.08);
      bikeCoords.push({ x: bx, z: bz, yaw: 1.24 + ((i % 3) - 1) * 0.05 });
    }

    // Low metal wheel-rack bar anchoring the parked bicycle row (1 draw call)
    const rackBarMat = new THREE.MeshStandardMaterial({ color: '#707882', metalness: 0.65, roughness: 0.35 });
    const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 11.4), rackBarMat);
    const rackMidY = this.terrain.getHeightAt(-16.1, 19.6);
    rackBar.position.set(-16.12, rackMidY + 0.04, 19.6);
    this.group.add(rackBar);

    // Build merged commuter bicycle geometry in 3 instanced layers (Frame, Rubber Tires/Saddle, Chrome/Basket)
    const frameParts = [];
    const addTube = (p0, p1, r = 0.018, targetArr = frameParts) => {
      const v0 = new THREE.Vector3(...p0);
      const v1 = new THREE.Vector3(...p1);
      const dir = new THREE.Vector3().subVectors(v1, v0);
      const len = dir.length();
      const cyl = new THREE.CylinderGeometry(r, r, len, 6);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      cyl.applyQuaternion(quat);
      const mid = v0.addScaledVector(dir, len * 0.5);
      cyl.translate(mid.x, mid.y, mid.z);
      targetArr.push(prepForMerge(cyl, { withUV: false }));
    };

    // Classic Japanese mamachari step-through frame (local +Z forward, feet/tires at y = 0)
    addTube([0, 0.34, -0.54], [0, 0.72, -0.18], 0.017); // rear seat stay
    addTube([0, 0.34, -0.54], [0, 0.30, -0.10], 0.016); // chain stay
    addTube([0, 0.30, -0.10], [0, 0.80, -0.20], 0.020); // seat tube
    addTube([0, 0.32, -0.09], [0, 0.58, 0.36], 0.020);  // curved down tube
    addTube([0, 0.62, -0.17], [0, 0.72, 0.33], 0.017);  // step-through upper bar
    addTube([0, 0.34, 0.54], [0, 0.82, 0.33], 0.019);   // front fork
    // Fenders (half-torus hints)
    const rearFender = new THREE.TorusGeometry(0.36, 0.025, 5, 10, Math.PI * 1.05);
    rearFender.rotateY(Math.PI * 0.5);
    rearFender.rotateX(-0.08);
    rearFender.translate(0, 0.34, -0.54);
    frameParts.push(prepForMerge(rearFender, { withUV: false }));
    const frontFender = new THREE.TorusGeometry(0.36, 0.025, 5, 10, Math.PI * 0.85);
    frontFender.rotateY(Math.PI * 0.5);
    frontFender.rotateX(0.28);
    frontFender.translate(0, 0.34, 0.54);
    frameParts.push(prepForMerge(frontFender, { withUV: false }));

    const frameGeom = mergeGeometries(frameParts, false);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0.38 });
    const frameInst = new THREE.InstancedMesh(frameGeom, frameMat, bikeCoords.length);

    // Tires + saddle + handlebar grips (dark rubber)
    const darkParts = [];
    for (const wz of [-0.54, 0.54]) {
      const tire = new THREE.TorusGeometry(0.315, 0.028, 6, 14);
      tire.rotateY(Math.PI * 0.5);
      tire.translate(0, 0.34, wz);
      darkParts.push(prepForMerge(tire, { withUV: false }));
    }
    const saddle = new THREE.BoxGeometry(0.16, 0.06, 0.24);
    saddle.translate(0, 0.86, -0.22);
    darkParts.push(prepForMerge(saddle, { withUV: false }));
    const darkGeom = mergeGeometries(darkParts, false);
    const darkMat = new THREE.MeshStandardMaterial({ color: '#212428', roughness: 0.84, metalness: 0.08 });
    const darkInst = new THREE.InstancedMesh(darkGeom, darkMat, bikeCoords.length);

    // Silver handlebars, rims, rear carrier & front wire basket
    const metalParts = [];
    for (const wz of [-0.54, 0.54]) {
      const rim = new THREE.TorusGeometry(0.275, 0.011, 5, 12);
      rim.rotateY(Math.PI * 0.5);
      rim.translate(0, 0.34, wz);
      metalParts.push(prepForMerge(rim, { withUV: false }));
    }
    addTube([0, 0.82, 0.33], [0, 1.02, 0.30], 0.015, metalParts); // stem
    addTube([-0.24, 1.03, 0.22], [0.24, 1.03, 0.22], 0.013, metalParts); // handlebar
    // Front basket (box outline)
    const basket = new THREE.BoxGeometry(0.32, 0.22, 0.24);
    basket.translate(0, 0.83, 0.48);
    metalParts.push(prepForMerge(basket, { withUV: false }));
    // Rear rack
    const rearRack = new THREE.BoxGeometry(0.18, 0.028, 0.36);
    rearRack.translate(0, 0.72, -0.54);
    metalParts.push(prepForMerge(rearRack, { withUV: false }));
    // Kickstand
    addTube([-0.06, 0.30, -0.10], [-0.19, 0.02, -0.12], 0.010, metalParts);

    const metalGeom = mergeGeometries(metalParts, false);
    const metalMat = new THREE.MeshStandardMaterial({ color: '#adb6bf', roughness: 0.36, metalness: 0.68 });
    const metalInst = new THREE.InstancedMesh(metalGeom, metalMat, bikeCoords.length);

    const bikeColors = [
      '#24364a', '#cfd5db', '#7d2f2f', '#3c5442', '#d7ceb8',
      '#26292e', '#4c6580', '#b8b2a6', '#334d5c', '#8c5a3c',
    ];
    const tmpCol = new THREE.Color();

    bikeCoords.forEach((b, i) => {
      const by = this.terrain.getHeightAt(b.x, b.z);
      dummy.position.set(b.x, by, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInst.setMatrixAt(i, dummy.matrix);
      darkInst.setMatrixAt(i, dummy.matrix);
      metalInst.setMatrixAt(i, dummy.matrix);
      tmpCol.set(bikeColors[i % bikeColors.length]);
      frameInst.setColorAt(i, tmpCol);
    });
    frameInst.instanceMatrix.needsUpdate = true;
    darkInst.instanceMatrix.needsUpdate = true;
    metalInst.instanceMatrix.needsUpdate = true;
    if (frameInst.instanceColor) frameInst.instanceColor.needsUpdate = true;
    frameInst.castShadow = true;
    this.group.add(frameInst, darkInst, metalInst);
  }

  _buildTreesAndStreetLamps() {
    const treeCoords = [];
    const planterCoords = [];
    const lampCoords = [];

    // 1. Ekimae-dori Main Boulevard Zelkova Avenue (z = 12..325, x ~ -17.2 and +2.8)
    // Shift first west-side tree slightly north of the bicycle rack at z = 14.3..25
    for (let z = 16; z <= 320; z += 19) {
      if (z === 16) {
        treeCoords.push([-18.4, 11.4, 1.02]);
        planterCoords.push([-18.4, 11.4]);
      } else {
        treeCoords.push([-17.2, z, 0.96 + (z % 7) * 0.055]);
        planterCoords.push([-17.2, z]);
      }
      treeCoords.push([2.8, z, 0.94 + (z % 5) * 0.06]);
      planterCoords.push([2.8, z]);
      if (z % 38 === 16) {
        lampCoords.push([-16.8, z + 8, Math.PI * 0.5]);
        lampCoords.push([2.4, z + 8, -Math.PI * 0.5]);
      }
    }

    // 2. Reiheishi Kaido & Tonomachi-dori trees & streetlamps
    for (let x = -380; x <= 60; x += 28) {
      treeCoords.push([x, 319.5, 0.90]);
      planterCoords.push([x, 319.5]);
      if (Math.abs(x) % 56 < 28) {
        lampCoords.push([x + 10, 336.5, 0]);
      }
    }

    // 3. Yakuyoke Daishi & Tourism Center approach trees & lamps
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const ax = THREE.MathUtils.lerp(-520, -630, t);
      const az = THREE.MathUtils.lerp(470, 558, t);
      treeCoords.push([ax - 9, az + 6, 1.05]);
      treeCoords.push([ax + 9, az - 6, 0.98]);
      if (i % 2 === 0) lampCoords.push([ax - 6.5, az + 4.5, 0.6]);
    }

    // 4. Shiroyama Park (佐野城跡) lush hill grove (z = -345..-185, x = -75..+65)
    for (let i = 0; i < 72; i++) {
      const ang = i * 2.39996;
      const rad = 12 + Math.sqrt(i / 72) * 78;
      const tx = -4 + Math.cos(ang) * rad * 0.95;
      const tz = -275 + Math.sin(ang) * rad * 0.85;
      if (Math.hypot(tx - (-2), tz - (-275)) < 11) continue;
      treeCoords.push([tx, tz, 0.88 + (i % 6) * 0.11]);
    }

    // Load real MapSynth bark textures (relative URLs for GitHub Pages compatibility)
    const texLoader = new THREE.TextureLoader();
    const sharedTex = this.materials?.mapsynthTextures;
    const barkDiff = sharedTex?.barkDiff
      ? sharedTex.barkDiff
      : texLoader.load('textures/mapsynth/bark_diff.webp', (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(2, 3);
        });
    if (!sharedTex?.barkDiff) {
      barkDiff.colorSpace = THREE.SRGBColorSpace;
      barkDiff.wrapS = THREE.RepeatWrapping;
      barkDiff.wrapT = THREE.RepeatWrapping;
      barkDiff.repeat.set(2, 3);
    }

    const barkNor = sharedTex?.barkNor
      ? sharedTex.barkNor
      : texLoader.load('textures/mapsynth/bark_nor.webp', (t) => {
          t.colorSpace = THREE.NoColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(2, 3);
        });
    if (!sharedTex?.barkNor) {
      barkNor.colorSpace = THREE.NoColorSpace;
      barkNor.wrapS = THREE.RepeatWrapping;
      barkNor.wrapT = THREE.RepeatWrapping;
      barkNor.repeat.set(2, 3);
    }

    // Flared Zelkova trunk with forked upper branches (1 draw call for ALL ~150 trees!)
    const trunkParts = [];
    const mainTrunk = new THREE.CylinderGeometry(0.13, 0.27, 3.05, 8, 2);
    mainTrunk.translate(0, 1.525, 0);
    trunkParts.push(prepForMerge(mainTrunk, { withUV: true }));

    const branchDefs = [
      { pos: [0.36, 3.25, 0.14], rotX: 0.22, rotZ: -0.58, len: 1.55, rTop: 0.055, rBot: 0.10 },
      { pos: [-0.34, 3.32, 0.24], rotX: 0.34, rotZ: 0.52, len: 1.48, rTop: 0.052, rBot: 0.095 },
      { pos: [0.06, 3.30, -0.36], rotX: -0.55, rotZ: -0.10, len: 1.50, rTop: 0.052, rBot: 0.095 },
    ];
    for (const bd of branchDefs) {
      const br = new THREE.CylinderGeometry(bd.rTop, bd.rBot, bd.len, 6);
      br.rotateX(bd.rotX);
      br.rotateZ(bd.rotZ);
      br.translate(bd.pos[0], bd.pos[1], bd.pos[2]);
      trunkParts.push(prepForMerge(br, { withUV: true }));
    }

    const trunkGeom = mergeGeometries(trunkParts, false);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#cbb9a4',
      map: barkDiff,
      normalMap: barkNor,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.92,
      metalness: 0.02,
    });

    // Organic multi-lobe layered canopy geometry (7 overlapping displaced lobes + vertical AO vertex colors)
    const lobes = [
      { x: 0.0, y: 5.05, z: 0.0, sx: 1.45, sy: 0.95, sz: 1.38, r: 1.25 },
      { x: 1.05, y: 4.35, z: 0.45, sx: 1.15, sy: 0.82, sz: 1.08, r: 1.06 },
      { x: -1.02, y: 4.42, z: 0.52, sx: 1.12, sy: 0.80, sz: 1.10, r: 1.04 },
      { x: 0.15, y: 4.38, z: -1.02, sx: 1.16, sy: 0.82, sz: 1.08, r: 1.05 },
      { x: -0.62, y: 4.95, z: -0.58, sx: 1.04, sy: 0.78, sz: 1.04, r: 0.96 },
      { x: 0.72, y: 5.02, z: -0.35, sx: 1.02, sy: 0.76, sz: 1.02, r: 0.92 },
      { x: -0.08, y: 4.08, z: 0.96, sx: 1.08, sy: 0.72, sz: 0.96, r: 0.95 },
    ];
    const crownParts = [];
    const lobeColor = new THREE.Color();
    lobes.forEach((lb, li) => {
      const g = new THREE.IcosahedronGeometry(lb.r, 1);
      const pos = g.attributes.position;
      const nonIdx = g.index ? g.toNonIndexed() : g.clone();
      const nPos = nonIdx.attributes.position;
      const cols = new Float32Array(nPos.count * 3);
      for (let i = 0; i < nPos.count; i++) {
        let vx = nPos.getX(i);
        let vy = nPos.getY(i);
        let vz = nPos.getZ(i);
        // Subtle organic leaf-cluster bumpiness (consistent per vertex coords so seams stay closed)
        const bump = 1.0 + 0.13 * Math.sin(vx * 3.1 + li) * Math.cos(vz * 3.4 - li * 0.7) + 0.08 * Math.sin(vy * 4.2);
        vx = vx * lb.sx * bump + lb.x;
        vy = vy * lb.sy * bump + lb.y;
        vz = vz * lb.sz * bump + lb.z;
        nPos.setXYZ(i, vx, vy, vz);

        // Ambient occlusion gradient: darker olive underside, brighter sunlit top canopy tips
        const ao = THREE.MathUtils.clamp((vy - 3.35) / 2.75, 0.0, 1.0);
        const shade = THREE.MathUtils.lerp(0.56, 1.18, ao);
        lobeColor.setRGB(shade * 0.96, shade * 1.02, shade * 0.88);
        cols[i * 3] = lobeColor.r;
        cols[i * 3 + 1] = lobeColor.g;
        cols[i * 3 + 2] = lobeColor.b;
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      nonIdx.computeVertexNormals();
      crownParts.push(prepForMerge(nonIdx, { withUV: false, withColor: true }));
      g.dispose();
      void pos;
    });

    const crownGeom = mergeGeometries(crownParts, false);
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.0,
    });

    const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, treeCoords.length);
    const crownInst = new THREE.InstancedMesh(crownGeom, crownMat, treeCoords.length);
    trunkInst.castShadow = true;
    crownInst.castShadow = true;
    crownInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const cColor = new THREE.Color();

    treeCoords.forEach(([tx, tz, sc], i) => {
      const ty = this.terrain.getHeightAt(tx, tz);
      dummy.position.set(tx, ty - 0.1, tz);
      dummy.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
      dummy.scale.set(sc, sc * (0.94 + (i % 4) * 0.07), sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);

      // Rich natural foliage variation (deep zelkova green, olive-gold late afternoon tint)
      const hue = 0.255 + (i % 5) * 0.017;
      const sat = 0.34 + (i % 3) * 0.04;
      const lit = 0.27 + (i % 4) * 0.032;
      cColor.setHSL(hue, sat, lit);
      crownInst.setColorAt(i, cColor);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    this.group.add(trunkInst, crownInst);

    // Sidewalk stone tree-pit curbs (根鉢枠) for boulevard trees (1 draw call)
    if (planterCoords.length > 0) {
      const curbGeom = new THREE.BoxGeometry(1.52, 0.14, 1.52);
      curbGeom.translate(0, 0.06, 0);
      const curbMat = new THREE.MeshStandardMaterial({ color: '#787570', roughness: 0.9 });
      const curbInst = new THREE.InstancedMesh(curbGeom, curbMat, planterCoords.length);
      curbInst.receiveShadow = true;
      planterCoords.forEach(([px, pz], i) => {
        const py = this.terrain.getHeightAt(px, pz);
        dummy.position.set(px, py - 0.03, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        curbInst.setMatrixAt(i, dummy.matrix);
      });
      curbInst.instanceMatrix.needsUpdate = true;
      this.group.add(curbInst);
    }

    // Instanced Streetlamps (2 draw calls total)
    const lampPoleGeom = new THREE.CylinderGeometry(0.075, 0.12, 5.85, 8);
    lampPoleGeom.translate(0, 2.925, 0);
    const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#4c545e', metalness: 0.55, roughness: 0.4 });
    const lampHeadGeom = new THREE.BoxGeometry(0.68, 0.15, 0.30);
    lampHeadGeom.translate(0.28, 5.84, 0);

    const poleInst = new THREE.InstancedMesh(lampPoleGeom, lampPoleMat, lampCoords.length);
    const headInst = new THREE.InstancedMesh(lampHeadGeom, this.lampBulbMat, lampCoords.length);

    lampCoords.forEach(([lx, lz, lyaw], i) => {
      const ly = this.terrain.getHeightAt(lx, lz);
      dummy.position.set(lx, ly - 0.05, lz);
      dummy.rotation.set(0, lyaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      headInst.setMatrixAt(i, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    this.group.add(poleInst, headInst);
  }

  _buildVehicleMesh(sp, shared) {
    const car = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: sp.color,
      roughness: 0.22,
      metalness: 0.35,
      envMapIntensity: 1.05,
    });
    const isVan = sp.kind === 'kei_van';
    const isTaxi = Boolean(sp.taxi);

    if (isVan) {
      // Japanese Kei Delivery Van (tall boxy Suzuki Every / Hijet silhouette)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.72, 3.42), bodyMat);
      lower.position.y = 0.56;
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.88, 2.52), bodyMat);
      cargo.position.set(0, 1.32, -0.44);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.08, 3.22), bodyMat);
      roof.position.set(0, 1.78, -0.06);
      const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.62, 0.88), shared.glassMat);
      cabinGlass.position.set(0, 1.34, 1.18);
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.50, 2.15), shared.glassMat);
      sideGlass.position.set(0, 1.36, -0.35);
      const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.20, 0.14), shared.trimMat);
      bumperF.position.set(0, 0.34, 1.70);
      const bumperR = bumperF.clone();
      bumperR.position.z = -1.70;
      const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.03), shared.keiPlateMat);
      plateF.position.set(0, 0.42, 1.74);
      const plateR = plateF.clone();
      plateR.position.z = -1.74;
      car.add(lower, cargo, roof, cabinGlass, sideGlass, bumperF, bumperR, plateF, plateR);

      for (const wx of [-0.71, 0.71]) {
        for (const wz of [-1.08, 1.08]) {
          const wh = new THREE.Mesh(shared.wheelGeom, shared.wheelMat);
          wh.rotation.z = Math.PI * 0.5;
          wh.position.set(wx, 0.28, wz);
          wh.scale.setScalar(0.88);
          const hub = new THREE.Mesh(shared.hubGeom, shared.chromeMat);
          hub.rotation.z = Math.PI * 0.5;
          hub.position.set(wx + (wx > 0 ? 0.095 : -0.095), 0.28, wz);
          hub.scale.setScalar(0.88);
          car.add(wh, hub);
        }
      }

      // Headlights & Taillights
      for (const hx of [-0.52, 0.52]) {
        const hl = new THREE.Mesh(shared.hlGeom, shared.headlightMat);
        hl.position.set(hx, 0.66, 1.72);
        const tl = new THREE.Mesh(shared.tlGeom, shared.taillightMat);
        tl.position.set(hx, 0.72, -1.72);
        car.add(hl, tl);
      }
      // Subtle roof accent rail
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 1.8), shared.chromeMat);
      rail.position.set(0, 1.84, -0.3);
      car.add(rail);
    } else {
      // Sedan / Yellow Sano Station Taxi / Compact Hatchback
      const length = isTaxi ? 4.42 : 4.02;
      const halfL = length * 0.5;
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.62, length), bodyMat);
      chassis.position.y = 0.54;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.16, 1.18), bodyMat);
      hood.position.set(0, 0.87, halfL - 0.74);
      hood.rotation.x = 0.08;

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.54, isTaxi ? 2.22 : 2.02), shared.glassMat);
      cabin.position.set(0, 1.09, -0.14);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.09, isTaxi ? 1.86 : 1.72), bodyMat);
      roof.position.set(0, 1.38, -0.18);

      // Sloped windshield / rear glass pillar hints
      const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.18, 0.16), shared.trimMat);
      bumperF.position.set(0, 0.34, halfL - 0.02);
      const bumperR = bumperF.clone();
      bumperR.position.z = -halfL + 0.02;
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.19, 0.05), shared.chromeMat);
      grille.position.set(0, 0.56, halfL + 0.01);
      const plateMat = isTaxi ? shared.greenPlateMat : shared.whitePlateMat;
      const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.03), plateMat);
      plateF.position.set(0, 0.38, halfL + 0.06);
      const plateR = plateF.clone();
      plateR.position.z = -halfL - 0.06;

      // Side mirrors
      for (const mx of [-0.90, 0.90]) {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.11), bodyMat);
        mir.position.set(mx, 0.93, 0.58);
        car.add(mir);
      }
      car.add(chassis, hood, cabin, roof, bumperF, bumperR, grille, plateF, plateR);

      if (isTaxi) {
        // Glowing yellow Sano Station taxi roof lantern (行灯) + lower chrome accent stripe
        const lanternMat = new THREE.MeshStandardMaterial({
          color: '#fff4c2',
          emissive: new THREE.Color('#ffcf5c'),
          emissiveIntensity: 0.38,
          roughness: 0.25,
        });
        this.taxiLanternMats.push(lanternMat);
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.19, 0.22), lanternMat);
        lantern.position.set(0, 1.51, -0.06);
        const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(1.77, 0.07, length - 0.3), shared.chromeMat);
        sideTrim.position.set(0, 0.62, 0);
        // Subtle glowing "空車" red indicator inside windshield
        const vacantSign = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.04), shared.taillightMat);
        vacantSign.position.set(0.38, 1.01, 0.95);
        car.add(lantern, sideTrim, vacantSign);
      }

      const wOffZ = isTaxi ? 1.38 : 1.24;
      for (const wx of [-0.82, 0.82]) {
        for (const wz of [-wOffZ, wOffZ]) {
          const wh = new THREE.Mesh(shared.wheelGeom, shared.wheelMat);
          wh.rotation.z = Math.PI * 0.5;
          wh.position.set(wx, 0.31, wz);
          const hub = new THREE.Mesh(shared.hubGeom, shared.chromeMat);
          hub.rotation.z = Math.PI * 0.5;
          hub.position.set(wx + (wx > 0 ? 0.105 : -0.105), 0.31, wz);
          car.add(wh, hub);
        }
      }

      for (const hx of [-0.58, 0.58]) {
        const hl = new THREE.Mesh(shared.hlGeom, shared.headlightMat);
        hl.position.set(hx, 0.60, halfL + 0.01);
        const tl = new THREE.Mesh(shared.tlGeom, shared.taillightMat);
        tl.position.set(hx, 0.66, -halfL - 0.01);
        car.add(hl, tl);
      }
    }

    // Warm night headlight beams projected forward onto the road (+Z)
    const beamMat = new THREE.MeshBasicMaterial({
      map: shared.beamTex,
      color: '#ffe8b8',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.headlightBeamMats.push(beamMat);
    const beamZ = (isVan ? 1.72 : isTaxi ? 2.21 : 2.01) + 4.4;
    for (const bx of [-0.54, 0.54]) {
      const beam = new THREE.Mesh(shared.beamGeom, beamMat);
      beam.position.set(bx, 0.14, beamZ);
      car.add(beam);
    }

    return car;
  }

  _buildAmbientLifePool() {
    // Upgraded Japanese vehicles: yellow Sano Station taxi, pearl compact, kei delivery van, silver sedan, crimson compact
    const carSpecs = [
      { kind: 'taxi', color: '#e6b822', taxi: true, laneX: -10.5, zStart: 35, zEnd: 305, dir: 1, speed: 7.4, axis: 'z' },
      { kind: 'compact', color: '#f2f4f7', taxi: false, laneX: -5.2, zStart: 305, zEnd: 28, dir: -1, speed: 8.1, axis: 'z' },
      { kind: 'kei_van', color: '#eef0f2', taxi: false, laneZ: 308.2, xStart: -150, xEnd: 65, dir: 1, speed: 7.2, axis: 'x' },
      { kind: 'compact', color: '#cbd3dc', taxi: false, laneX: -10.5, zStart: 165, zEnd: 305, dir: 1, speed: 6.9, axis: 'z' },
      { kind: 'compact', color: '#b9362b', taxi: false, laneZ: 311.2, xStart: 65, xEnd: -150, dir: -1, speed: 8.0, axis: 'x' },
    ];

    const beamGeom = new THREE.PlaneGeometry(2.1, 8.8);
    beamGeom.rotateX(-Math.PI * 0.5);

    const sharedCar = {
      wheelGeom: new THREE.CylinderGeometry(0.31, 0.31, 0.22, 12),
      hubGeom: new THREE.CylinderGeometry(0.18, 0.18, 0.03, 10),
      hlGeom: new THREE.BoxGeometry(0.32, 0.14, 0.06),
      tlGeom: new THREE.BoxGeometry(0.32, 0.13, 0.06),
      wheelMat: new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.85 }),
      chromeMat: new THREE.MeshStandardMaterial({ color: '#d0d7de', roughness: 0.18, metalness: 0.82 }),
      trimMat: new THREE.MeshStandardMaterial({ color: '#272b30', roughness: 0.55, metalness: 0.2 }),
      glassMat: new THREE.MeshStandardMaterial({ color: '#1e2c3a', roughness: 0.10, metalness: 0.65, envMapIntensity: 1.2 }),
      whitePlateMat: new THREE.MeshBasicMaterial({ color: '#f2f4ef' }),
      greenPlateMat: new THREE.MeshBasicMaterial({ color: '#1b5e36' }),
      keiPlateMat: new THREE.MeshBasicMaterial({ color: '#e8b91e' }),
      headlightMat: new THREE.MeshBasicMaterial({ color: '#fff3c4' }),
      taillightMat: new THREE.MeshBasicMaterial({ color: '#ff2e2e' }),
      beamTex: createHeadlightBeamTexture(),
      beamGeom,
    };
    this.carHeadlightMat = sharedCar.headlightMat;
    this.carTaillightMat = sharedCar.taillightMat;

    carSpecs.forEach((sp, i) => {
      const car = this._buildVehicleMesh(sp, sharedCar);
      this.lifeGroup.add(car);
      this.vehicles.push({
        mesh: car,
        ...sp,
        t: (i * 0.23 + 0.11) % 1.0,
      });
    });

    // Background pedestrians (instant primitive fallback swapped smoothly once models/pedestrian_gnm.glb loads)
    const walkerSpecs = [
      { jacket: '#c4b8a3', tint: '#ffffff', pants: '#22252a', x0: -15.4, z0: 28, x1: -15.4, z1: 185, speed: 1.22, model: 'ped' },
      { jacket: '#313d4f', tint: '#ccd8e6', pants: '#1f2126', x0: 1.2, z0: 195, x1: 1.2, z1: 28, speed: 1.31, model: 'pro' },
      { jacket: '#594a3c', tint: '#aec0d4', pants: '#2b2d33', x0: -32, z0: 323.5, x1: -95, z1: 323.5, speed: 1.18, model: 'ped' },
      { jacket: '#8c4336', tint: '#d4a39a', pants: '#23262b', x0: -592, z0: 536, x1: -644, z1: 576, speed: 1.08, model: 'ped' },
      { jacket: '#4d5c4e', tint: '#becab4', pants: '#25282e', x0: -6, z0: -268, x1: -12, z1: -298, speed: 1.05, model: 'pro' },
      { jacket: '#d4cab8', tint: '#ede2d0', pants: '#20242c', x0: -15.2, z0: 210, x1: -15.2, z1: 322, speed: 1.26, model: 'ped' },
      { jacket: '#38383d', tint: '#a4aeb8', pants: '#1b1d22', x0: 1.4, z0: 315, x1: 1.4, z1: 205, speed: 1.20, model: 'ped' },
    ];

    const skinMat = new THREE.MeshStandardMaterial({ color: '#e2b99b', roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1e1b1a', roughness: 0.75 });

    walkerSpecs.forEach((wp, idx) => {
      const container = new THREE.Group();
      const fallback = new THREE.Group();
      const jMat = new THREE.MeshStandardMaterial({ color: wp.jacket, roughness: 0.72 });
      const pMat = new THREE.MeshStandardMaterial({ color: wp.pants, roughness: 0.8 });

      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.44, 4, 8), jMat);
      torso.position.y = 1.12;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), skinMat);
      head.position.y = 1.56;
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.142, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), hairMat);
      hair.position.set(0, 1.58, -0.01);
      hair.rotation.x = -0.18;

      const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 3, 6), pMat);
      legL.geometry.translate(0, -0.28, 0);
      legL.position.set(-0.1, 0.84, 0);
      const legR = legL.clone();
      legR.position.x = 0.1;

      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.44, 3, 6), jMat);
      armL.geometry.translate(0, -0.22, 0);
      armL.position.set(-0.26, 1.34, 0);
      const armR = armL.clone();
      armR.position.x = 0.26;

      fallback.add(torso, head, hair, legL, legR, armL, armR);
      container.add(fallback);
      this.lifeGroup.add(container);

      this.npcWalkers.push({
        mesh: container,
        fallback,
        gnmRig: null,
        legL,
        legR,
        armL,
        armR,
        ...wp,
        phase: (idx * 0.29) % 1.0,
        dir: 1,
        strideTime: idx * 1.7,
      });
    });
  }

  _extractGnmRig(model, tintHex) {
    model.updateMatrixWorld(true);
    const bones = {};
    const tint = new THREE.Color(tintHex || '#ffffff');
    const isNeutralTint = Math.abs(tint.r - 1) < 0.01 && Math.abs(tint.g - 1) < 0.01 && Math.abs(tint.b - 1) < 0.01;
    const worldQ = new THREE.Quaternion();
    const jacketBoneNames = new Set([
      'spine_1', 'spine_2', 'spine_3',
      'left_shoulder', 'left_arm', 'left_elbow',
      'right_shoulder', 'right_arm', 'right_elbow',
    ]);
    const skinGuardBoneNames = new Set(['head', 'neck', 'left_hand', 'right_hand']);

    model.traverse((obj) => {
      if (obj.isBone && obj.name) {
        obj.getWorldQuaternion(worldQ);
        bones[obj.name] = {
          bone: obj,
          restLocalQuat: obj.quaternion.clone(),
          restWorldQuat: worldQ.clone(),
          restWorldQuatInv: worldQ.clone().invert(),
          restPos: obj.position.clone(),
        };
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
        }

        // Apply per-pedestrian coat tint strictly to torso/sleeve jacket vertices via skin weights
        // so GNM face, eyes, lips, hair, bare hands, pants, and boots remain 100% untouched.
        if (
          !isNeutralTint &&
          obj.isSkinnedMesh &&
          obj.geometry?.attributes?.color &&
          obj.geometry?.attributes?.skinIndex &&
          obj.geometry?.attributes?.skinWeight &&
          obj.skeleton?.bones
        ) {
          const g = obj.geometry.clone();
          const colAttr = g.attributes.color;
          const posAttr = g.attributes.position;
          const si = g.attributes.skinIndex;
          const sw = g.attributes.skinWeight;
          const boneList = obj.skeleton.bones;
          const coatIdx = new Set();
          const guardIdx = new Set();
          boneList.forEach((b, bi) => {
            if (jacketBoneNames.has(b.name)) coatIdx.add(bi);
            if (skinGuardBoneNames.has(b.name)) guardIdx.add(bi);
          });

          for (let i = 0; i < colAttr.count; i++) {
            let cw = 0;
            let gw = 0;
            const i0 = si.getX(i);
            const i1 = si.getY(i);
            const i2 = si.getZ(i);
            const i3 = si.getW(i);
            const w0 = sw.getX(i);
            const w1 = sw.getY(i);
            const w2 = sw.getZ(i);
            const w3 = sw.getW(i);
            if (coatIdx.has(i0)) cw += w0;
            if (coatIdx.has(i1)) cw += w1;
            if (coatIdx.has(i2)) cw += w2;
            if (coatIdx.has(i3)) cw += w3;
            if (skinGuardBoneNames.size) {
              if (guardIdx.has(i0)) gw += w0;
              if (guardIdx.has(i1)) gw += w1;
              if (guardIdx.has(i2)) gw += w2;
              if (guardIdx.has(i3)) gw += w3;
            }
            const vy = posAttr.getY(i);
            const r = colAttr.getX(i);
            const gr = colAttr.getY(i);
            const bl = colAttr.getZ(i);
            const lum = r * 0.2126 + gr * 0.7152 + bl * 0.0722;
            if (cw > 0.65 && gw < 0.04 && vy > 0.78 && vy < 1.44 && lum > 0.08) {
              const mix = THREE.MathUtils.clamp((cw - 0.65) / 0.3, 0, 1);
              colAttr.setXYZ(
                i,
                r * THREE.MathUtils.lerp(1, tint.r, mix),
                gr * THREE.MathUtils.lerp(1, tint.g, mix),
                bl * THREE.MathUtils.lerp(1, tint.b, mix)
              );
            }
          }
          colAttr.needsUpdate = true;
          obj.geometry = g;
        }

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = mats.map((m) => {
          if (!m) return m;
          const cm = m.clone();
          if (obj.geometry?.attributes?.color) {
            cm.vertexColors = true;
          }
          cm.roughness = Math.max(cm.roughness ?? 0.68, 0.62);
          cm.envMapIntensity = 0.52;
          return cm;
        });
        obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
      }
    });

    return { model, bones };
  }

  _applyCharBoneRot(entry, rx, ry, rz) {
    if (!entry) return;
    _tmpEuler.set(rx, ry, rz, 'YXZ');
    _tmpDeltaQ.setFromEuler(_tmpEuler);
    entry.bone.quaternion
      .copy(entry.restLocalQuat)
      .multiply(entry.restWorldQuatInv)
      .multiply(_tmpDeltaQ)
      .multiply(entry.restWorldQuat);
  }

  _loadGnmPedestriansAsync() {
    const loader = new GLTFLoader();

    const attachModel = (gltf, targetKind) => {
      this.npcWalkers.forEach((ped) => {
        if (ped.gnmRig) return;
        if (targetKind !== 'any' && ped.model !== targetKind) return;
        const clone = SkeletonUtils.clone(gltf.scene);
        const rig = this._extractGnmRig(clone, ped.tint);
        // Subtle natural height variance per pedestrian
        const hScale = targetKind === 'pro' ? 0.98 : 0.97 + (ped.phase * 0.08);
        clone.scale.setScalar(hScale);
        ped.mesh.add(clone);
        ped.fallback.visible = false;
        ped.gnmRig = rig;
      });
    };

    // Primary pedestrian GNM model (horizontal-quilted beige puffer jacket)
    loader.load(
      'models/pedestrian_gnm.glb',
      (gltf) => {
        attachModel(gltf, 'ped');
        // Fallback fill for any walker that requested protagonist if protagonist fails/slow
        this._pedGltf = gltf;
      },
      undefined,
      () => {
        // Keep lightweight fallback pedestrians gracefully if GLB is unavailable
      }
    );

    // Optional protagonist GNM model for variety among background pedestrians
    loader.load(
      'models/protagonist_gnm.glb',
      (gltf) => {
        attachModel(gltf, 'pro');
      },
      undefined,
      () => {
        if (this._pedGltf) attachModel(this._pedGltf, 'any');
      }
    );
  }

  setCrowdLevel(level) {
    this.crowdLevel = level;
    const carLimit = level === 'off' ? 0 : level === 'low' ? 3 : this.vehicles.length;
    const pedLimit = level === 'off' ? 0 : level === 'low' ? 4 : this.npcWalkers.length;

    this.vehicles.forEach((v, i) => {
      v.mesh.visible = i < carLimit;
    });
    this.npcWalkers.forEach((p, i) => {
      p.mesh.visible = i < pedLimit;
    });
  }

  update(dt, nightMix, playerPos) {
    // 1. Streetlamp, taxi lantern & headlight beam night glow
    this.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.06, 2.35, nightMix);
    const lanternGlow = THREE.MathUtils.lerp(0.28, 1.85, nightMix);
    for (const lm of this.taxiLanternMats) {
      lm.emissiveIntensity = lanternGlow;
    }
    const beamOpacity = THREE.MathUtils.lerp(0.0, 0.36, Math.max(0, (nightMix - 0.15) / 0.85));
    for (const bm of this.headlightBeamMats) {
      bm.opacity = beamOpacity;
      bm.visible = beamOpacity > 0.01;
    }

    // 2. Synchronized Japanese traffic signal cycle (24s period)
    this.signalPhase = (this.signalPhase + dt) % 24.0;
    const p = this.signalPhase;
    this.nsIsGreen = p < 9.5;
    const nsYellow = p >= 9.5 && p < 11.5;
    const nsRed = p >= 11.5;

    this.ewIsGreen = p >= 12.0 && p < 21.5;
    const ewYellow = p >= 21.5 && p < 23.5;
    const ewRed = p < 12.0 || p >= 23.5;

    this.sigGreenMat.color.setHex(this.nsIsGreen ? 0x18e28c : 0x113325);
    this.sigYellowMat.color.setHex(nsYellow ? 0xffbe2e : 0x2c2512);
    this.sigRedMat.color.setHex(nsRed ? 0xff3b30 : 0x381515);

    this.sigGreenMatEW.color.setHex(this.ewIsGreen ? 0x18e28c : 0x113325);
    this.sigYellowMatEW.color.setHex(ewYellow ? 0xffbe2e : 0x2c2512);
    this.sigRedMatEW.color.setHex(ewRed ? 0xff3b30 : 0x381515);

    // Pedestrian crossing signals sync cleanly with vehicular phase (blink gently on yellow)
    const blinkOn = Math.floor(p * 4) % 2 === 0;
    this.pedGreenMatNS.color.setHex(this.nsIsGreen || (nsYellow && blinkOn) ? 0x18e28c : 0x113325);
    this.pedRedMatNS.color.setHex(nsRed ? 0xff3b30 : 0x381515);
    this.pedGreenMatEW.color.setHex(this.ewIsGreen || (ewYellow && blinkOn) ? 0x18e28c : 0x113325);
    this.pedRedMatEW.color.setHex(ewRed ? 0xff3b30 : 0x381515);

    if (this.crowdLevel === 'off') return;

    // 3. Update active vehicles (respecting traffic lights & player proximity)
    for (const v of this.vehicles) {
      if (!v.mesh.visible) continue;
      let cx = 0;
      let cz = 0;
      let span = 1;
      if (v.axis === 'z') {
        span = Math.abs(v.zEnd - v.zStart);
        cz = THREE.MathUtils.lerp(v.zStart, v.zEnd, v.t);
        cx = v.laneX;
      } else {
        span = Math.abs(v.xEnd - v.xStart);
        cx = THREE.MathUtils.lerp(v.xStart, v.xEnd, v.t);
        cz = v.laneZ;
      }

      let canMove = true;
      if (playerPos && Math.hypot(playerPos.x - cx, playerPos.z - cz) < 8.5) {
        canMove = false;
      }
      if (v.axis === 'z' && !this.nsIsGreen && Math.abs(cz - 190) < 9.0) {
        canMove = false;
      }
      if (v.axis === 'x' && !this.ewIsGreen && Math.abs(cx - (-40)) < 10.0) {
        canMove = false;
      }

      if (canMove) {
        v.t = (v.t + (v.speed * dt) / span) % 1.0;
      }

      if (v.axis === 'z') {
        cz = THREE.MathUtils.lerp(v.zStart, v.zEnd, v.t);
        v.mesh.rotation.y = v.dir > 0 ? 0 : Math.PI;
      } else {
        cx = THREE.MathUtils.lerp(v.xStart, v.xEnd, v.t);
        v.mesh.rotation.y = v.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }
      v.mesh.position.set(cx, this.terrain.getHeightAt(cx, cz) + 0.04, cz);
    }

    // 4. Update active background pedestrians (GNM skeletal walk or primitive fallback)
    for (const ped of this.npcWalkers) {
      if (!ped.mesh.visible) continue;
      const dist = Math.hypot(ped.x1 - ped.x0, ped.z1 - ped.z0) || 1;
      ped.phase += (ped.dir * ped.speed * dt) / dist;
      if (ped.phase >= 1.0) {
        ped.phase = 1.0;
        ped.dir = -1;
      } else if (ped.phase <= 0.0) {
        ped.phase = 0.0;
        ped.dir = 1;
      }
      const px = THREE.MathUtils.lerp(ped.x0, ped.x1, ped.phase);
      const pz = THREE.MathUtils.lerp(ped.z0, ped.z1, ped.phase);
      const py = this.terrain.getHeightAt(px, pz);
      ped.mesh.position.set(px, py + 0.02, pz);

      const dx = (ped.x1 - ped.x0) * ped.dir;
      const dz = (ped.z1 - ped.z0) * ped.dir;
      ped.mesh.rotation.y = Math.atan2(dx, dz);

      ped.strideTime += dt * ped.speed * 4.9;
      const s = Math.sin(ped.strideTime);
      const c = Math.cos(ped.strideTime);

      if (ped.gnmRig) {
        const b = ped.gnmRig.bones;
        // Double-frequency natural hip vertical bounce + subtle pelvis twist
        if (b.hips) {
          b.hips.bone.position.y = b.hips.restPos.y + Math.abs(s) * 0.022;
        }
        this._applyCharBoneRot(b.hips, 0.02, s * 0.05, -s * 0.022);
        this._applyCharBoneRot(b.spine_1, 0.025, -s * 0.032, s * 0.01);
        this._applyCharBoneRot(b.spine_2, 0.015, -s * 0.03, 0);
        this._applyCharBoneRot(b.head, -0.02, s * 0.018, 0);

        // Roll-invariant legs (+X left: negative rx swings thigh forward +Z, positive rx bends knee backward -Z)
        this._applyCharBoneRot(b.left_leg, -s * 0.36, 0, 0);
        this._applyCharBoneRot(b.right_leg, s * 0.36, 0, 0);
        this._applyCharBoneRot(b.left_knee, Math.max(0, c) * 0.44 + 0.05, 0, 0);
        this._applyCharBoneRot(b.right_knee, Math.max(0, -c) * 0.44 + 0.05, 0, 0);
        this._applyCharBoneRot(b.left_foot, -Math.max(0, Math.sin(ped.strideTime + 0.45)) * 0.14 + Math.max(0, -s) * 0.12, 0, 0);
        this._applyCharBoneRot(b.right_foot, -Math.max(0, Math.sin(ped.strideTime + Math.PI + 0.45)) * 0.14 + Math.max(0, s) * 0.12, 0, 0);

        // Relaxed arm counter-swing & gentle elbow flexion
        this._applyCharBoneRot(b.left_arm, s * 0.28, 0, 0.055);
        this._applyCharBoneRot(b.right_arm, -s * 0.28, 0, -0.055);
        this._applyCharBoneRot(b.left_elbow, -0.18 - Math.max(0, -s) * 0.16, 0, 0);
        this._applyCharBoneRot(b.right_elbow, -0.18 - Math.max(0, s) * 0.16, 0, 0);
      } else {
        const sw = s * 0.45;
        ped.legL.rotation.x = sw;
        ped.legR.rotation.x = -sw;
        ped.armL.rotation.x = -sw * 0.7;
        ped.armR.rotation.x = sw * 0.7;
      }
    }
  }
}

import * as THREE from 'three';

function loadTiledTexture(relPath, repeatX = 1, repeatY = 1, isColor = false) {
  const tex = new THREE.TextureLoader().load(relPath);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function createSignCanvasTexture(bg, fg, borderCol, title, subtitle, w = 512, h = 160) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural vertical sheen
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = Math.max(5, Math.round(h * 0.045));
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.strokeStyle = borderCol;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, w - 32, h - 32);
  ctx.globalAlpha = 1.0;

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(h * 0.34)}px "Noto Sans JP", sans-serif`;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.41 : h * 0.51, w - 56);

  if (subtitle) {
    ctx.globalAlpha = 0.9;
    ctx.font = `700 ${Math.round(h * 0.175)}px "Noto Sans JP", sans-serif`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 56);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createClockFaceTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  // Porcelain dial gradient
  const grad = ctx.createRadialGradient(cx, cy * 0.85, size * 0.04, cx, cy, r);
  grad.addColorStop(0, '#fffdf7');
  grad.addColorStop(0.88, '#f1ecde');
  grad.addColorStop(1, '#dfd6be');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Outer brass ring
  ctx.strokeStyle = '#9c7834';
  ctx.lineWidth = size * 0.032;
  ctx.stroke();

  // Inner minute ring
  ctx.strokeStyle = 'rgba(29,39,51,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.87, 0, Math.PI * 2);
  ctx.stroke();

  // 60 tick marks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
    const isHour = i % 5 === 0;
    const r0 = isHour ? r * 0.72 : r * 0.81;
    const r1 = r * 0.87;
    ctx.strokeStyle = isHour ? '#1c2633' : '#505b68';
    ctx.lineWidth = isHour ? size * 0.022 : size * 0.008;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Bold cardinal numerals
  ctx.fillStyle = '#1b2633';
  ctx.font = `800 ${Math.round(size * 0.125)}px "Noto Sans JP", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', cx, cy - r * 0.56);
  ctx.fillText('3', cx + r * 0.58, cy + 2);
  ctx.fillText('6', cx, cy + r * 0.58);
  ctx.fillText('9', cx - r * 0.58, cy + 2);

  // Subtle station label
  ctx.fillStyle = '#7a5c24';
  ctx.font = `700 ${Math.round(size * 0.072)}px "Noto Sans JP", sans-serif`;
  ctx.fillText('SANO', cx, cy - r * 0.25, size * 0.45);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNamakoWallTexture(w = 256, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep Edo charcoal slate tiles
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, w, h);

  // Raised white lime-plaster diagonal grid (なまこ壁)
  const step = 32;
  ctx.strokeStyle = '#ebe6da';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  for (let x = -h; x <= w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
    ctx.stroke();
  }

  // Subtle tile specular edge inside diamonds
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  for (let x = -h; x <= w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 4, 0);
    ctx.lineTo(x + h + 4, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 0.85);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCeremonialCurtainTexture(w = 512, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Traditional red-and-white vertical striped Kohaku-maku (紅白幕)
  const stripes = 12;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#a8221b' : '#f4efe6';
    ctx.fillRect(i * sw, 0, sw + 1, h);

    // Subtle fabric pleat shading
    const pleat = ctx.createLinearGradient(i * sw, 0, (i + 1) * sw, 0);
    pleat.addColorStop(0, 'rgba(0,0,0,0.16)');
    pleat.addColorStop(0.5, 'rgba(255,255,255,0.08)');
    pleat.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = pleat;
    ctx.fillRect(i * sw, 0, sw, h);
  }

  // Deep royal purple top valance trim with gold border (水引幕)
  ctx.fillStyle = '#3c1e4a';
  ctx.fillRect(0, 0, w, h * 0.24);
  ctx.fillStyle = '#e5be53';
  ctx.fillRect(0, h * 0.21, w, h * 0.045);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createChouchinTexture(bg = '#c62820', stripe = '#3a1412', kanji = '佐野') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 128);

  // Horizontal bamboo ribs
  ctx.strokeStyle = stripe;
  ctx.globalAlpha = 0.26;
  ctx.lineWidth = 2;
  for (let y = 10; y < 128; y += 11) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1.0;

  // Vertical crisp kanji band on front and back
  ctx.fillStyle = '#fff8ea';
  ctx.font = '900 28px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const cx of [32, 96]) {
    for (let i = 0; i < kanji.length; i++) {
      ctx.fillText(kanji[i], cx, 46 + i * 34, 42);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCorrugatedSteelNormal(w = 64, h = 128) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    // Subtle horizontal brushed stainless corrugation ribs on 211-series sides
    const rib = Math.cos((y / h) * Math.PI * 36);
    const ny = THREE.MathUtils.clamp(rib * 0.28, -1, 1);
    const nz = Math.sqrt(Math.max(0.01, 1 - ny * ny));
    const gy = Math.round((ny * 0.5 + 0.5) * 255);
    const gz = Math.round((nz * 0.5 + 0.5) * 255);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i + 0] = 128;
      data[i + 1] = gy;
      data[i + 2] = gz;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an authentic concave curved Japanese kawara hipped roof (寄棟/入母屋 silhouette)
 * with upturned eaves corners (反り) and a flat central ridge line.
 */
function createCurvedJapaneseRoofGeometry(width, depth, height, flair = 0.28, segU = 10, segV = 6) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const ridgeHalfX = Math.max(0.18, halfW - halfD * 0.72);

  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPoint = (side, u, v) => {
    // v: 0 at ridge, 1 at eave edge; u: 0..1 along span
    const curveY = height * Math.pow(1 - v, 1.48);
    let x = 0;
    let z = 0;
    let cornerFactor = 0;

    if (side === 0) {
      // +Z front slope
      const rx = THREE.MathUtils.lerp(-ridgeHalfX, ridgeHalfX, u);
      const ex = THREE.MathUtils.lerp(-halfW, halfW, u);
      x = THREE.MathUtils.lerp(rx, ex, v);
      z = v * halfD;
      cornerFactor = Math.pow(Math.abs(u * 2 - 1), 2.4) * Math.pow(v, 2.0);
    } else if (side === 1) {
      // -Z back slope
      const rx = THREE.MathUtils.lerp(ridgeHalfX, -ridgeHalfX, u);
      const ex = THREE.MathUtils.lerp(halfW, -halfW, u);
      x = THREE.MathUtils.lerp(rx, ex, v);
      z = -v * halfD;
      cornerFactor = Math.pow(Math.abs(u * 2 - 1), 2.4) * Math.pow(v, 2.0);
    } else if (side === 2) {
      // +X right hip slope
      const ez = THREE.MathUtils.lerp(halfD, -halfD, u);
      x = THREE.MathUtils.lerp(ridgeHalfX, halfW, v);
      z = THREE.MathUtils.lerp(0, ez, v);
      cornerFactor = Math.pow(Math.abs(u * 2 - 1), 2.4) * Math.pow(v, 2.0);
    } else {
      // -X left hip slope
      const ez = THREE.MathUtils.lerp(-halfD, halfD, u);
      x = THREE.MathUtils.lerp(-ridgeHalfX, -halfW, v);
      z = THREE.MathUtils.lerp(0, ez, v);
      cornerFactor = Math.pow(Math.abs(u * 2 - 1), 2.4) * Math.pow(v, 2.0);
    }

    const y = curveY + flair * cornerFactor;
    return [x, y, z];
  };

  let vOffset = 0;
  for (let side = 0; side < 4; side++) {
    const uSteps = side < 2 ? segU : Math.max(6, Math.round(segU * 0.7));
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      for (let iu = 0; iu <= uSteps; iu++) {
        const u = iu / uSteps;
        const [x, y, z] = evalPoint(side, u, v);
        positions.push(x, y, z);
        uvs.push(u * (side < 2 ? width * 0.35 : depth * 0.35), v * depth * 0.35);
      }
    }
    const stride = uSteps + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < uSteps; iu++) {
        const a = vOffset + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    vOffset += (segV + 1) * stride;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Adds a row of traditional projecting roof rafters (垂木) along the underside eaves of a Japanese roof.
 */
function addRafterEaves(parent, width, depth, yPos, mat, spacing = 0.72, rafterH = 0.11, rafterW = 0.09) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const countX = Math.max(4, Math.floor(width / spacing));
  const countZ = Math.max(4, Math.floor(depth / spacing));

  const geomFB = new THREE.BoxGeometry(rafterW, rafterH, 1.05);
  const geomLR = new THREE.BoxGeometry(1.05, rafterH, rafterW);

  for (let i = 0; i <= countX; i++) {
    const x = -halfW + (i / countX) * width;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(geomFB, mat);
      r.position.set(x, yPos, s * (halfD - 0.35));
      r.rotation.x = s * 0.22;
      parent.add(r);
    }
  }
  for (let i = 1; i < countZ; i++) {
    const z = -halfD + (i / countZ) * depth;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(geomLR, mat);
      r.position.set(s * (halfW - 0.35), yPos, z);
      r.rotation.z = -s * 0.22;
      parent.add(r);
    }
  }
}

export class SanoLandmarks {
  constructor(scene, terrain, cityManager, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'SanoHeroLandmarks';
    this.scene.add(this.group);

    this.emissiveMaterials = [];
    this.lanternSwayGroups = [];
    this.flagMeshes = [];
    this.clockHands = [];
    this.trainGroup = null;
    this.trainPhase = 0;
    this.animTime = 0;

    // Shared real MapSynth micro-surface PBR normal/roughness maps (relative URLs for GH Pages!)
    this.texPaverNor = loadTiledTexture('textures/mapsynth/paver_nor.webp', 3, 3);
    this.texPaverNorFine = loadTiledTexture('textures/mapsynth/paver_nor.webp', 6, 4);
    this.texPaverRough = loadTiledTexture('textures/mapsynth/paver_rough.webp', 3, 3);
    this.texFacadeNor = loadTiledTexture('textures/mapsynth/facade_nor.webp', 4, 2);
    this.texBarkNor = loadTiledTexture('textures/mapsynth/bark_nor.webp', 1.5, 3);
    this.texGrassNor = loadTiledTexture('textures/mapsynth/grass_nor.webp', 4, 4);
    this.texAsphaltNor = loadTiledTexture('textures/mapsynth/asphalt_nor.webp', 2, 12);

    this._buildAll();
  }

  _makeLitSignMat(bg, fg, border, title, sub, w = 512, h = 160) {
    const tex = createSignCanvasTexture(bg, fg, border, title, sub, w, h);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.22,
      roughness: 0.34,
      metalness: 0.06,
    });
    this.emissiveMaterials.push({ mat, day: 0.16, night: 0.96 });
    return mat;
  }

  _buildAll() {
    this._buildRailwaysAndTrain();
    this._buildSanoStation();
    this._buildSanoCityHall();
    this._buildReiheishiRamenCorner();
    this._buildSanoYakuyokeDaishi();
    this._buildShiroyamaPark();
  }

  _buildRailwaysAndTrain() {
    const railGroup = new THREE.Group();
    const ballastMat = new THREE.MeshStandardMaterial({
      color: '#5b564f',
      roughness: 0.94,
      normalMap: this.texAsphaltNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const tieMat = new THREE.MeshStandardMaterial({
      color: '#473629',
      roughness: 0.88,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#9ca5ad', metalness: 0.84, roughness: 0.26 });

    const railways = this.meta.railways || [];
    for (const path of railways) {
      for (let i = 0; i < path.length - 1; i++) {
        const [x0, z0] = path[i];
        const [x1, z1] = path[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1.0) continue;
        const mx = 0.5 * (x0 + x1);
        const mz = 0.5 * (z0 + z1);
        const my = this.terrain.getHeightAt(mx, mz) + 0.08;
        const yaw = Math.atan2(x1 - x0, z1 - z0);

        const bed = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.16, len + 0.35), ballastMat);
        bed.position.set(mx, my, mz);
        bed.rotation.y = yaw;
        railGroup.add(bed);

        for (const offset of [-0.54, 0.54]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, len + 0.25), steelMat);
          rail.position.set(mx + Math.cos(yaw) * offset, my + 0.125, mz - Math.sin(yaw) * offset);
          rail.rotation.y = yaw;
          railGroup.add(rail);
        }
      }
    }

    // Wooden railroad ties near Sano Station track segment (x: -76..72, z = -58)
    const tieGeom = new THREE.BoxGeometry(0.24, 0.09, 2.05);
    const tieCount = Math.floor(148 / 0.85);
    const ties = new THREE.InstancedMesh(tieGeom, tieMat, tieCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tieCount; i++) {
      const tx = -74 + i * 0.85;
      dummy.position.set(tx, this.terrain.getHeightAt(tx, -58) + 0.15, -58);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ties.setMatrixAt(i, dummy.matrix);
    }
    ties.instanceMatrix.needsUpdate = true;
    railGroup.add(ties);

    // Detailed 2-car JR Ryomo 211-Series Shonan-stripe commuter train
    const train = new THREE.Group();
    const corrugatedNor = createCorrugatedSteelNormal();
    corrugatedNor.repeat.set(6, 1);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#d8dee4',
      metalness: 0.72,
      roughness: 0.26,
      normalMap: corrugatedNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#2b3138', metalness: 0.55, roughness: 0.42 });
    const greenBand = new THREE.MeshStandardMaterial({ color: '#1b6b42', roughness: 0.34, metalness: 0.18 });
    const orangeBand = new THREE.MeshStandardMaterial({ color: '#e66a17', roughness: 0.34, metalness: 0.18 });
    const roofAcMat = new THREE.MeshStandardMaterial({ color: '#aeb5bc', metalness: 0.35, roughness: 0.52 });
    const doorMat = new THREE.MeshStandardMaterial({ color: '#c8d0d8', metalness: 0.68, roughness: 0.3 });
    const winMat = new THREE.MeshStandardMaterial({
      color: '#203242',
      emissive: new THREE.Color('#ffe0a3'),
      emissiveIntensity: 0.25,
      roughness: 0.1,
      metalness: 0.58,
    });
    const headLightMat = new THREE.MeshStandardMaterial({
      color: '#fff9e6',
      emissive: new THREE.Color('#fff1bd'),
      emissiveIntensity: 0.9,
      roughness: 0.1,
    });
    const tailLightMat = new THREE.MeshStandardMaterial({
      color: '#a31c1c',
      emissive: new THREE.Color('#ff3322'),
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    this.emissiveMaterials.push({ mat: winMat, day: 0.18, night: 1.25 });
    this.emissiveMaterials.push({ mat: headLightMat, day: 0.55, night: 1.8 });
    this.emissiveMaterials.push({ mat: tailLightMat, day: 0.25, night: 1.35 });

    const destSignMat = this._makeLitSignMat('#11161c', '#ffe28a', '#303942', '小 山  OYAMA', 'JR両毛線', 256, 72);

    for (let c = 0; c < 2; c++) {
      const carX = (c - 0.5) * 19.2;
      const carGroup = new THREE.Group();
      carGroup.position.set(carX, 0, 0);

      // Lower chassis skirt / underbody equipment
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.56, 2.52), darkMetalMat);
      chassis.position.set(0, 0.64, 0);
      carGroup.add(chassis);

      // 2 Bogies (台車) & steel wheels
      for (const bx of [-5.8, 5.8]) {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 2.2), darkMetalMat);
        bogie.position.set(bx, 0.46, 0);
        carGroup.add(bogie);
        for (const wx of [-0.88, 0.88]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.56, 12), steelMat);
          wheel.rotation.x = Math.PI * 0.5;
          wheel.position.set(bx + wx, 0.38, 0);
          carGroup.add(wheel);
        }
      }

      // Main corrugated stainless body
      const carBody = new THREE.Mesh(new THREE.BoxGeometry(18.4, 2.95, 2.86), bodyMat);
      carBody.position.set(0, 2.24, 0);
      carGroup.add(carBody);

      // Rounded roof cap crown
      const roof = new THREE.Mesh(new THREE.BoxGeometry(18.46, 0.34, 2.66), darkMetalMat);
      roof.position.set(0, 3.82, 0);
      carGroup.add(roof);

      // Iconic Shonan Green / Orange wrap-around waist & upper cantrail stripes
      const stripeG = new THREE.Mesh(new THREE.BoxGeometry(18.46, 0.44, 2.91), greenBand);
      stripeG.position.set(0, 1.58, 0);
      const stripeO = new THREE.Mesh(new THREE.BoxGeometry(18.48, 0.24, 2.93), orangeBand);
      stripeO.position.set(0, 1.88, 0);
      const topStripeG = new THREE.Mesh(new THREE.BoxGeometry(18.44, 0.14, 2.90), greenBand);
      topStripeG.position.set(0, 3.36, 0);
      carGroup.add(stripeG, stripeO, topStripeG);

      // Alternating recessed passenger window bays & 3 sliding door panels per side
      const doorXs = [-5.4, 0, 5.4];
      for (const sideZ of [-1.45, 1.45]) {
        for (const dx of doorXs) {
          const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.15, 0.06), doorMat);
          doorFrame.position.set(dx, 2.02, sideZ);
          carGroup.add(doorFrame);
          for (const paneOff of [-0.3, 0.3]) {
            const dPane = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.08), winMat);
            dPane.position.set(dx + paneOff, 2.48, sideZ);
            carGroup.add(dPane);
          }
        }
        // Long passenger windows between doors
        for (const wx of [-7.55, -2.7, 2.7, 7.55]) {
          const wLen = Math.abs(wx) > 6 ? 2.1 : 3.2;
          const wFrame = new THREE.Mesh(new THREE.BoxGeometry(wLen + 0.12, 0.96, 0.05), darkMetalMat);
          wFrame.position.set(wx, 2.52, sideZ);
          const wGlass = new THREE.Mesh(new THREE.BoxGeometry(wLen, 0.84, 0.08), winMat);
          wGlass.position.set(wx, 2.52, sideZ);
          carGroup.add(wFrame, wGlass);
        }
        // Side destination roll-sign
        const sideDest = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.32, 0.06), destSignMat);
        sideDest.position.set(c === 0 ? -4.1 : 4.1, 3.22, sideZ);
        carGroup.add(sideDest);
      }

      // Rooftop AC units (クーラー)
      for (const ax of [-3.6, 3.6]) {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.42, 1.55), roofAcMat);
        ac.position.set(ax, 4.15, 0);
        carGroup.add(ac);
        const grille = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.05), darkMetalMat);
        grille.position.set(ax, 4.38, 0);
        carGroup.add(grille);
      }

      // Single-arm pantograph on lead car
      if (c === 0) {
        const pBase = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 1.2), darkMetalMat);
        pBase.position.set(-0.2, 4.02, 0);
        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), steelMat);
        arm1.position.set(0.15, 4.55, 0);
        arm1.rotation.z = -0.58;
        const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), steelMat);
        arm2.position.set(-0.15, 5.25, 0);
        arm2.rotation.z = 0.62;
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 1.65), steelMat);
        shoe.position.set(0.28, 5.75, 0);
        carGroup.add(pBase, arm1, arm2, shoe);
      }

      // Front/rear cab mask on outer ends
      const isOuterRight = c === 1;
      const cabDir = isOuterRight ? 1 : -1;
      const endX = cabDir * 9.22;
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.78, 2.78), darkMetalMat);
      mask.position.set(endX, 2.26, 0);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 2.38), winMat);
      windshield.position.set(endX + cabDir * 0.02, 2.66, 0);
      const frontDest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 1.15), destSignMat);
      frontDest.position.set(endX + cabDir * 0.03, 3.36, 0);
      const fGreen = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 2.76), greenBand);
      fGreen.position.set(endX + cabDir * 0.02, 1.56, 0);
      const fOrange = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 2.76), orangeBand);
      fOrange.position.set(endX + cabDir * 0.02, 1.88, 0);
      carGroup.add(mask, windshield, frontDest, fGreen, fOrange);

      // Headlights (+X front) or red taillights (-X rear)
      const lampMat = isOuterRight ? headLightMat : tailLightMat;
      for (const lz of [-0.95, 0.95]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.32), lampMat);
        lamp.position.set(endX + cabDir * 0.04, 1.18, lz);
        carGroup.add(lamp);
      }

      train.add(carGroup);
    }

    // Inter-car rubber gangway bellows (幌)
    const bellows = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.35, 1.92), darkMetalMat);
    bellows.position.set(0, 2.18, 0);
    train.add(bellows);

    const railY = this.terrain.getHeightAt(0, -58);
    train.position.set(0, railY + 0.15, -58);
    this.trainGroup = train;
    railGroup.add(train);
    this.group.add(railGroup);
  }

  _buildSanoStation() {
    const st = new THREE.Group();
    const baseY = this.terrain.getHeightAt(-2, -32);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#dedcd5',
      roughness: 0.72,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const deckPaveMat = new THREE.MeshStandardMaterial({
      color: '#cfcdc6',
      roughness: 0.82,
      normalMap: this.texPaverNorFine,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#2b3542', metalness: 0.58, roughness: 0.34 });
    const brushedSteelMat = new THREE.MeshStandardMaterial({ color: '#c4cdd6', metalness: 0.82, roughness: 0.24 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#5a7ea0',
      emissive: new THREE.Color('#ffdea8'),
      emissiveIntensity: 0.14,
      roughness: 0.12,
      metalness: 0.55,
    });
    const railGlassMat = new THREE.MeshStandardMaterial({
      color: '#88b2d4',
      roughness: 0.1,
      metalness: 0.55,
      transparent: true,
      opacity: 0.68,
    });
    const warmSoffitMat = new THREE.MeshStandardMaterial({
      color: '#fff4dc',
      emissive: new THREE.Color('#ffd38c'),
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    this.emissiveMaterials.push({ mat: glassMat, day: 0.08, night: 0.92 });
    this.emissiveMaterials.push({ mat: warmSoffitMat, day: 0.25, night: 1.55 });

    // Elevated bridge station hall spanning tracks (z = -72 to -24)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(26, 6.5, 48), concreteMat);
    hall.position.set(-2, baseY + 7.8, -48);
    st.add(hall);

    // Architectural roof parapet cornice bands
    for (const sideX of [-15.1, 11.1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.8, 48.2), darkTrimMat);
      fin.position.set(sideX, baseY + 7.8, -48);
      st.add(fin);
    }

    // South glass curtain wall with crisp aluminum mullions catching PMREM sky reflections
    const glassFront = new THREE.Mesh(new THREE.BoxGeometry(23.6, 5.4, 0.45), glassMat);
    glassFront.position.set(-2, baseY + 7.65, -23.95);
    st.add(glassFront);

    // Vertical & horizontal mullions across glass curtain wall
    for (let mx = -13.5; mx <= 9.5; mx += 2.3) {
      const vMul = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.55, 0.62), darkTrimMat);
      vMul.position.set(mx, baseY + 7.65, -23.9);
      st.add(vMul);
    }
    for (const my of [5.85, 7.65, 9.45, 10.35]) {
      const hMul = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.16, 0.64), darkTrimMat);
      hMul.position.set(-2, baseY + my, -23.88);
      st.add(hMul);
    }

    // Sweeping curved station roof canopy & metallic fascia
    const roofMain = new THREE.Mesh(new THREE.BoxGeometry(30.6, 0.75, 52), darkTrimMat);
    roofMain.position.set(-2, baseY + 11.35, -48);
    st.add(roofMain);

    const archShape = new THREE.Shape();
    archShape.moveTo(-16.0, 0);
    archShape.quadraticCurveTo(0, 2.85, 16.0, 0);
    archShape.lineTo(16.0, -0.58);
    archShape.quadraticCurveTo(0, 2.05, -16.0, -0.58);
    archShape.closePath();
    const archGeom = new THREE.ExtrudeGeometry(archShape, {
      depth: 8.6,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.08,
      bevelSegments: 2,
    });
    const archRoof = new THREE.Mesh(archGeom, brushedSteelMat);
    archRoof.position.set(-2, baseY + 11.15, -29.2);
    st.add(archRoof);

    // Underside warm soffit LED light strips on south canopy
    for (const lx of [-10, -2, 6]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 0.35), warmSoffitMat);
      strip.position.set(lx, baseY + 11.08, -22.2);
      st.add(strip);
    }

    // Ground lobby & recessed glazed sliding entrance doors
    const groundLobby = new THREE.Mesh(new THREE.BoxGeometry(18, 4.6, 12), concreteMat);
    groundLobby.position.set(-2, baseY + 2.3, -29);
    st.add(groundLobby);

    const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.3, 0.3), glassMat);
    lobbyGlass.position.set(-2, baseY + 1.65, -22.92);
    st.add(lobbyGlass);
    for (const dx of [-7.6, -3.8, 0, 3.8]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.45, 0.42), darkTrimMat);
      frame.position.set(dx - 0.1, baseY + 1.72, -22.88);
      st.add(frame);
    }
    this.cityManager.addCustomBoxCollider(-2, -29, 9.2, 6.2);

    // Pedestrian Deck (南口ペデストリアンデッキ) with stone fascia & glass balustrades
    const deck = new THREE.Mesh(new THREE.BoxGeometry(28.4, 0.72, 13.0), deckPaveMat);
    deck.position.set(-2, baseY + 4.8, -18.0);
    st.add(deck);

    const deckFascia = new THREE.Mesh(new THREE.BoxGeometry(28.7, 0.34, 13.3), brushedSteelMat);
    deckFascia.position.set(-2, baseY + 5.02, -18.0);
    st.add(deckFascia);

    // Glass balustrades & stainless handrails along South, East, West edges
    const southBalustrade = new THREE.Mesh(new THREE.BoxGeometry(28.2, 1.05, 0.12), railGlassMat);
    southBalustrade.position.set(-2, baseY + 5.68, -11.62);
    const southRailTop = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.1, 0.16), brushedSteelMat);
    southRailTop.position.set(-2, baseY + 6.24, -11.62);
    st.add(southBalustrade, southRailTop);

    for (let sx = -16.0; sx <= 12.0; sx += 2.8) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.15, 0.14), darkTrimMat);
      post.position.set(sx, baseY + 5.68, -11.62);
      st.add(post);
    }
    for (const sideX of [-16.1, 12.1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 12.6), railGlassMat);
      sideGlass.position.set(sideX, baseY + 5.68, -18.0);
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 12.8), brushedSteelMat);
      sideRail.position.set(sideX, baseY + 6.24, -18.0);
      st.add(sideGlass, sideRail);
    }

    // Flared architectural columns supporting pedestrian deck
    for (const px of [-13, -2, 9]) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.45, 14), deckPaveMat);
      plinth.position.set(px, baseY + 0.22, -14.5);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.58, 4.7, 14), concreteMat);
      col.position.set(px, baseY + 2.45, -14.5);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.54, 0.45, 14), darkTrimMat);
      cap.position.set(px, baseY + 4.35, -14.5);
      st.add(plinth, col, cap);
      this.cityManager.addCustomBoxCollider(px, -14.5, 0.85, 0.85);
    }

    // Pedestrian Staircase descending neatly along West north sidewalk (-16.2 -> -24.5 at z = -22.2)
    const stairGroup = new THREE.Group();
    const stairSteps = 14;
    const stairLen = 8.4;
    const stairTopY = baseY + 4.8;
    const stairBotY = this.terrain.getHeightAt(-24.6, -22.2);
    for (let i = 0; i < stairSteps; i++) {
      const t = i / (stairSteps - 1);
      const sx = THREE.MathUtils.lerp(-16.4, -24.4, t);
      const sy = THREE.MathUtils.lerp(stairTopY - 0.15, stairBotY + 0.12, t);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 2.3), deckPaveMat);
      tread.position.set(sx, sy, -22.2);
      stairGroup.add(tread);
    }
    const slopeAngle = Math.atan2(stairTopY - stairBotY, stairLen);
    const stringerLen = Math.hypot(stairLen, stairTopY - stairBotY);
    for (const sz of [-23.4, -21.0]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(stringerLen + 0.4, 0.32, 0.18), darkTrimMat);
      stringer.position.set(-20.4, 0.5 * (stairTopY + stairBotY) - 0.1, sz);
      stringer.rotation.z = slopeAngle;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(stringerLen + 0.4, 0.08, 0.12), brushedSteelMat);
      rail.position.set(-20.4, 0.5 * (stairTopY + stairBotY) + 0.96, sz);
      rail.rotation.z = slopeAngle;
      stairGroup.add(stringer, rail);
    }
    st.add(stairGroup);

    // Station Name Signboard ("佐野駅 / JR両毛線・東武佐野線")
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(12.1, 3.55, 0.32), darkTrimMat);
    signFrame.position.set(-2, baseY + 9.45, -23.58);
    const signMat = this._makeLitSignMat('#132c4a', '#ffffff', '#7bc4ff', '佐 野 駅  SANO STATION', 'JR両毛線 ・ 東武佐野線');
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 3.1), signMat);
    signBoard.position.set(-2, baseY + 9.45, -23.4);
    st.add(signFrame, signBoard);

    // Rotary Taxi / Bus Shelter Canopy on east rotary apron (16.0, 2.5) — clear of road & spawn view
    const shX = 16.0;
    const shZ = 2.5;
    const shY = this.terrain.getHeightAt(shX, shZ);
    const shelter = new THREE.Group();
    shelter.position.set(shX, shY, shZ);
    shelter.rotation.y = -0.18;

    const shelterRoof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 9.2), railGlassMat);
    shelterRoof.position.set(0, 3.05, 0);
    const shelterFascia = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.22, 9.4), darkTrimMat);
    shelterFascia.position.set(0, 3.02, 0);
    shelter.add(shelterRoof, shelterFascia);

    for (const pz of [-3.6, 0, 3.6]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.05, 10), brushedSteelMat);
      sp.position.set(1.05, 1.52, pz);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.14), darkTrimMat);
      beam.position.set(0.1, 2.95, pz);
      shelter.add(sp, beam);
    }
    const backWind = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.1, 8.6), railGlassMat);
    backWind.position.set(1.12, 1.45, 0);
    shelter.add(backWind);

    const stopSignMat = this._makeLitSignMat('#1d4b82', '#ffffff', '#7cc4ff', 'タクシー・バス乗場', 'TAXI / BUS STOP', 384, 112);
    const stopSign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 2.6), stopSignMat);
    stopSign.position.set(-1.55, 3.05, 0);
    shelter.add(stopSign);
    this.cityManager.addCustomBoxCollider(shX, shZ, 1.8, 4.7, -0.18);
    st.add(shelter);

    // Rotary Clock Tower & Multi-Tier Flower Planter Island at South Plaza (8.5, 4)
    const plazaY = this.terrain.getHeightAt(8.5, 4);
    const planterBase = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 0.52, 24), deckPaveMat);
    planterBase.position.set(8.5, plazaY + 0.26, 4);
    const planterRim = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.7, 0.16, 24), concreteMat);
    planterRim.position.set(8.5, plazaY + 0.56, 4);
    st.add(planterBase, planterRim);

    const bushMat = new THREE.MeshStandardMaterial({
      color: '#3c6e3b',
      roughness: 0.88,
      normalMap: this.texGrassNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const bushMain = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.2, 0.42, 20), bushMat);
    bushMain.position.set(8.5, plazaY + 0.74, 4);
    st.add(bushMain);

    // Seasonal flower accents around planter ring
    const flowerCols = ['#e8688c', '#f5c542', '#ebe6f5', '#e35555'];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const fMat = new THREE.MeshStandardMaterial({ color: flowerCols[i % flowerCols.length], roughness: 0.78 });
      const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), fMat);
      tuft.scale.set(1.2, 0.65, 1.2);
      tuft.position.set(8.5 + Math.cos(a) * 2.25, plazaY + 0.98, 4 + Math.sin(a) * 2.25);
      st.add(tuft);
    }

    // Fluted dark-bronze Clock Tower Pole with decorative collar bands
    const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 1.15, 14), darkTrimMat);
    towerBase.position.set(8.5, plazaY + 1.1, 4);
    const clockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 5.4, 14), darkTrimMat);
    clockPole.position.set(8.5, plazaY + 4.1, 4);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14), brushedSteelMat);
    collar.position.set(8.5, plazaY + 5.75, 4);
    st.add(towerBase, clockPole, collar);

    // Dual-sided Station Clock Head with porcelain dial & real animated 3D hands
    const clockHeadY = plazaY + 6.9;
    const clockHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.42, 24), darkTrimMat);
    clockHousing.rotation.x = Math.PI * 0.5;
    clockHousing.position.set(8.5, clockHeadY, 4);
    st.add(clockHousing);

    const dialTex = createClockFaceTexture(256);
    const dialMat = new THREE.MeshStandardMaterial({
      map: dialTex,
      emissiveMap: dialTex,
      emissive: new THREE.Color('#fff6dd'),
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    this.emissiveMaterials.push({ mat: dialMat, day: 0.16, night: 0.92 });

    const handMat = new THREE.MeshStandardMaterial({ color: '#1b222a', roughness: 0.35, metalness: 0.6 });
    const pinMat = new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.25, metalness: 0.85 });

    for (const faceDir of [1, -1]) {
      const faceZ = 4 + faceDir * 0.22;
      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.86, 24), dialMat);
      dial.position.set(8.5, clockHeadY, faceZ);
      if (faceDir < 0) dial.rotation.y = Math.PI;
      st.add(dial);

      // Hour & Minute pivots
      const hPivot = new THREE.Group();
      hPivot.position.set(8.5, clockHeadY, faceZ + faceDir * 0.025);
      const hHand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 0.02), handMat);
      hHand.position.y = 0.2;
      hPivot.add(hHand);

      const mPivot = new THREE.Group();
      mPivot.position.set(8.5, clockHeadY, faceZ + faceDir * 0.04);
      const mHand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.64, 0.02), handMat);
      mHand.position.y = 0.28;
      mPivot.add(mHand);

      const capPin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), pinMat);
      capPin.rotation.x = Math.PI * 0.5;
      capPin.position.set(8.5, clockHeadY, faceZ + faceDir * 0.045);

      st.add(hPivot, mPivot, capPin);
      this.clockHands.push({ hPivot, mPivot, faceDir });
    }

    // Welcome banner plaque under clock
    const welMat = this._makeLitSignMat('#19334d', '#fff8e8', '#c89d46', 'ようこそ佐野市へ', 'WELCOME TO SANO', 320, 96);
    const welBox = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.62, 0.16), welMat);
    welBox.position.set(8.5, plazaY + 5.15, 4);
    st.add(welBox);

    this.cityManager.addCustomBoxCollider(8.5, 4, 3.8, 3.8);
    this.group.add(st);
  }

  _buildSanoCityHall() {
    const ch = new THREE.Group();
    const cx = -52.5;
    const cz = 204.5;
    const y0 = this.terrain.getHeightAt(cx, cz);

    const frameMat = new THREE.MeshStandardMaterial({
      color: '#e5e8ec',
      roughness: 0.56,
      metalness: 0.12,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.28, 0.28),
    });
    const stonePlinthMat = new THREE.MeshStandardMaterial({
      color: '#9c9e9f',
      roughness: 0.82,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: this.texPaverRough,
    });
    const accentMat = new THREE.MeshStandardMaterial({ color: '#6f7e8d', roughness: 0.36, metalness: 0.52 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#345878',
      emissive: new THREE.Color('#d8ecff'),
      emissiveIntensity: 0.12,
      roughness: 0.12,
      metalness: 0.55,
    });
    const canopyGlassMat = new THREE.MeshStandardMaterial({
      color: '#7da8cc',
      roughness: 0.12,
      metalness: 0.55,
      transparent: true,
      opacity: 0.72,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d0d7de', metalness: 0.82, roughness: 0.24 });
    const goldFinialMat = new THREE.MeshStandardMaterial({ color: '#e5b842', metalness: 0.86, roughness: 0.2 });

    this.emissiveMaterials.push({ mat: glassMat, day: 0.08, night: 0.88 });

    // Lower 2-story citizen service podium with stone plinth base
    const podiumBase = new THREE.Mesh(new THREE.BoxGeometry(45.2, 1.1, 35.2), stonePlinthMat);
    podiumBase.position.set(cx + 3, y0 + 0.45, cz);
    ch.add(podiumBase);

    const podium = new THREE.Mesh(new THREE.BoxGeometry(44, 8.2, 34), frameMat);
    podium.position.set(cx + 3, y0 + 4.2, cz);
    ch.add(podium);

    // Recessed podium glass curtain bays on East (+X) and North (-Z) facades
    const eastLobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 24.0), glassMat);
    eastLobbyGlass.position.set(cx + 25.05, y0 + 3.4, cz);
    const northLobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(30.0, 5.4, 0.45), glassMat);
    northLobbyGlass.position.set(cx + 3, y0 + 3.4, cz - 17.05);
    ch.add(eastLobbyGlass, northLobbyGlass);

    // Main 7-story stepped glass & louver municipal tower
    const tower = new THREE.Mesh(new THREE.BoxGeometry(36, 27.6, 24), glassMat);
    tower.position.set(cx - 1, y0 + 13.8, cz);
    ch.add(tower);

    // Horizontal sun-shading louver fins along all 7 floors
    for (let fl = 1; fl <= 7; fl++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(37.4, 0.68, 25.4), frameMat);
      band.position.set(cx - 1, y0 + fl * 3.78, cz);
      ch.add(band);

      const slimLouver = new THREE.Mesh(new THREE.BoxGeometry(37.0, 0.16, 25.0), accentMat);
      slimLouver.position.set(cx - 1, y0 + fl * 3.78 - 1.15, cz);
      ch.add(slimLouver);
    }

    // Crisp vertical architectural mullions on North, South, East, and West tower facades
    for (let mx = -16.5; mx <= 14.5; mx += 3.1) {
      for (const sz of [-12.18, 12.18]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.24, 26.8, 0.42), frameMat);
        mullion.position.set(cx - 1 + mx, y0 + 14.0, cz + sz);
        ch.add(mullion);
      }
    }
    for (let mz = -10.5; mz <= 10.5; mz += 3.0) {
      for (const sx of [-19.18, 17.18]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 26.8, 0.24), frameMat);
        mullion.position.set(cx - 1 + sx, y0 + 14.0, cz + mz);
        ch.add(mullion);
      }
    }

    // Stepped upper parapet crown & dual-tier rooftop mechanical penthouse
    const crown = new THREE.Mesh(new THREE.BoxGeometry(38.0, 1.15, 26.0), accentMat);
    crown.position.set(cx - 1, y0 + 27.6, cz);
    ch.add(crown);

    const pent = new THREE.Mesh(new THREE.BoxGeometry(16.5, 3.6, 11.4), frameMat);
    pent.position.set(cx - 2, y0 + 29.8, cz);
    const pentCap = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.45, 12.0), accentMat);
    pentCap.position.set(cx - 2, y0 + 31.7, cz);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 5.2, 8), poleMat);
    spire.position.set(cx + 3.5, y0 + 34.1, cz - 2.0);
    ch.add(pent, pentCap, spire);

    // East Entrance Glass Atrium Canopy facing Ekimae-dori (+X)
    const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 15.2), accentMat);
    canopyFrame.position.set(cx + 28.0, y0 + 4.85, cz - 2);
    const canopyGlass = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.12, 14.2), canopyGlassMat);
    canopyGlass.position.set(cx + 28.0, y0 + 5.05, cz - 2);
    ch.add(canopyFrame, canopyGlass);
    for (const czOff of [-8.2, 4.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 4.85, 12), poleMat);
      col.position.set(cx + 31.6, y0 + 2.42, cz + czOff);
      ch.add(col);
    }

    // Three Ceremonial Flagpoles on East forecourt plinth (clear of entrance canopy)
    const flagCols = ['#1b5e43', '#1c4f91', '#c82b2e'];
    for (let i = 0; i < 3; i++) {
      const fz = cz + 10.6 + i * 2.55;
      const fx = cx + 27.2;
      const fPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.5, 10), stonePlinthMat);
      fPlinth.position.set(fx, y0 + 0.25, fz);
      const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 9.6, 8), poleMat);
      fPole.position.set(fx, y0 + 5.0, fz);
      const fBall = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), goldFinialMat);
      fBall.position.set(fx, y0 + 9.88, fz);

      const fMat = new THREE.MeshStandardMaterial({
        color: flagCols[i],
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.05, 4, 1), fMat);
      flag.position.set(fx + 0.92, y0 + 8.95, fz);
      ch.add(fPlinth, fPole, fBall, flag);
      this.flagMeshes.push({ mesh: flag, phase: i * 1.4 });
    }

    // Crisp granite Monument Sign ("佐野市役所 SANO CITY HALL")
    const monPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 6.2), stonePlinthMat);
    monPlinth.position.set(cx + 29.5, y0 + 0.26, cz - 10.2);
    const monFrame = new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.35, 5.6), accentMat);
    monFrame.position.set(cx + 29.5, y0 + 1.55, cz - 10.2);
    const signMat = this._makeLitSignMat('#f4f6f8', '#152940', '#2b6cb0', '佐野市役所', 'SANO CITY HALL', 512, 160);
    const signFaceE = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.0), signMat);
    signFaceE.rotation.y = Math.PI * 0.5;
    signFaceE.position.set(cx + 29.81, y0 + 1.55, cz - 10.2);
    const signFaceW = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.0), signMat);
    signFaceW.rotation.y = -Math.PI * 0.5;
    signFaceW.position.set(cx + 29.19, y0 + 1.55, cz - 10.2);
    ch.add(monPlinth, monFrame, signFaceE, signFaceW);

    this.cityManager.addCustomBoxCollider(cx + 2, cz, 23.0, 17.5);
    this.group.add(ch);
  }

  _buildReiheishiRamenCorner() {
    const rg = new THREE.Group();

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#2b201b',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#efeae0',
      roughness: 0.82,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#88857d',
      roughness: 0.86,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const kawaraMat = new THREE.MeshStandardMaterial({
      color: '#2c3139',
      metalness: 0.28,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const kuraDarkMat = new THREE.MeshStandardMaterial({ color: '#242222', roughness: 0.56, metalness: 0.22 });
    const shojiMat = new THREE.MeshStandardMaterial({
      color: '#fff2d8',
      emissive: new THREE.Color('#ffbe6b'),
      emissiveIntensity: 0.32,
      roughness: 0.42,
    });
    const namakoTex = createNamakoWallTexture(256, 128);
    const namakoMat = new THREE.MeshStandardMaterial({ map: namakoTex, roughness: 0.78 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#e2b544', metalness: 0.78, roughness: 0.28 });

    this.emissiveMaterials.push({ mat: shojiMat, day: 0.14, night: 1.25 });

    // Traditional Kura-zukuri (蔵造り・なまこ壁) heritage ramen shop facade on clear North corner (-64.0, 294.2)
    // Road centerline runs (-41.6, 309.8) -> (-137.8, 304.5), width 12.77m -> North curb ~ z=301.8 at x=-64
    const kx = -64.0;
    const kz = 294.2;
    const ky = this.terrain.getHeightAt(kx, kz);
    const roadYaw = -Math.atan2(304.5 - 309.8, -137.8 - (-41.6));

    const kura = new THREE.Group();
    kura.position.set(kx, ky, kz);
    kura.rotation.y = roadYaw;

    // Dressed stone foundation plinth
    const kBase = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.58, 7.6), stoneBaseMat);
    kBase.position.y = 0.29;
    kura.add(kBase);

    // First-floor namako-kabe (なまこ壁) waist wainscot & warm cedar shopfront
    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.9, 7.0), namakoMat);
    lowerWall.position.y = 2.0;
    kura.add(lowerWall);

    // Upper-floor thick white lime-plaster Edo kura body
    const upperWall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.35, 7.0), plasterMat);
    upperWall.position.y = 5.1;
    kura.add(upperWall);

    // Projecting upper-floor cornice eaves fascia (出桁造り) & lower storefront awning (庇)
    const lowerEave = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.26, 1.55), kawaraMat);
    lowerEave.position.set(0, 3.38, 4.1);
    lowerEave.rotation.x = 0.28;
    kura.add(lowerEave);

    // Warm glowing shoji windows & wooden latticework (格子戸) across ground facade (+Z)
    const shojiPanel = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.15, 0.14), shojiMat);
    shojiPanel.position.set(0, 1.72, 3.52);
    kura.add(shojiPanel);
    for (let lx = -4.8; lx <= 4.8; lx += 0.55) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.22, 0.22), poleMat);
      slat.position.set(lx, 1.72, 3.55);
      kura.add(slat);
    }

    // Hanging crimson ramen noren curtain (暖簾)
    const norenMat = this._makeLitSignMat('#961e1a', '#fff6e3', '#e8b948', '佐野らーめん', '蔵造り本店', 384, 112);
    const noren = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.78, 0.08), norenMat);
    noren.position.set(0, 2.75, 4.45);
    kura.add(noren);

    // Heavy black kura-shuttered second-floor windows (観音開きの土蔵窓)
    for (const wx of [-3.3, 0, 3.3]) {
      const wInner = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.32, 0.16), shojiMat);
      wInner.position.set(wx, 5.18, 3.52);
      kura.add(wInner);
      for (const sd of [-1, 1]) {
        const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.42, 0.14), kuraDarkMat);
        shutter.position.set(wx + sd * 1.02, 5.18, 3.62);
        shutter.rotation.y = sd * 0.45;
        kura.add(shutter);
      }
    }

    // Fire-wall side brackets (うだつ)
    for (const sx of [-6.15, 6.15]) {
      const udatsu = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.6, 7.6), plasterMat);
      udatsu.position.set(sx, 5.8, 0);
      const udatsuCap = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.35, 8.0), kawaraMat);
      udatsuCap.position.set(sx, 7.15, 0);
      kura.add(udatsu, udatsuCap);
    }

    // Curved kawara roof with raised ridge & ornamental oni-gawara caps (鬼瓦)
    const kuraRoofGeom = createCurvedJapaneseRoofGeometry(14.4, 9.6, 2.85, 0.24, 10, 6);
    const kuraRoof = new THREE.Mesh(kuraRoofGeom, kawaraMat);
    kuraRoof.position.y = 6.55;
    kura.add(kuraRoof);
    addRafterEaves(kura, 13.8, 9.0, 6.48, poleMat, 0.85);

    const kRidge = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.42, 0.44), kawaraMat);
    kRidge.position.y = 9.48;
    kura.add(kRidge);
    for (const rx of [-3.95, 3.95]) {
      const oni = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.56), kuraDarkMat);
      oni.position.set(rx, 9.62, 0);
      kura.add(oni);
    }

    this.cityManager.addCustomBoxCollider(kx, kz, 6.4, 3.8, roadYaw);
    rg.add(kura);

    // Festive glowing red & amber chouchin lanterns along Ramen Street sidewalk
    const redTex = createChouchinTexture('#c9261d', '#3e0e0c', '佐野');
    const amberTex = createChouchinTexture('#f2a230', '#5a2e0a', '拉麺');
    const redLanternMat = new THREE.MeshStandardMaterial({
      map: redTex,
      emissiveMap: redTex,
      emissive: new THREE.Color('#ff5a2a'),
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const amberLanternMat = new THREE.MeshStandardMaterial({
      map: amberTex,
      emissiveMap: amberTex,
      emissive: new THREE.Color('#ffab38'),
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    this.emissiveMaterials.push({ mat: redLanternMat, day: 0.22, night: 1.55 });
    this.emissiveMaterials.push({ mat: amberLanternMat, day: 0.22, night: 1.65 });

    const spots = [
      [-57, 304.2],
      [-57, 313.8],
      [-71, 303.5],
      [-71, 313.1],
      [-86, 302.7],
      [-86, 312.3],
      [-101, 302.0],
      [-101, 311.6],
    ];
    spots.forEach(([lx, lz], idx) => {
      const ly = this.terrain.getHeightAt(lx, lz);
      const isNorth = idx % 2 === 0;
      const armDir = isNorth ? 1 : -1;

      const postBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.35, 8), stoneBaseMat);
      postBase.position.set(lx, ly + 0.17, lz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.65, 8), poleMat);
      post.position.set(lx, ly + 1.85, lz);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.56), poleMat);
      arm.position.set(lx, ly + 3.55, lz + armDir * 0.24);
      rg.add(postBase, post, arm);

      const swingPivot = new THREE.Group();
      swingPivot.position.set(lx, ly + 3.52, lz + armDir * 0.45);
      const lMat = idx % 2 === 0 ? redLanternMat : amberLanternMat;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), lMat);
      bulb.scale.set(1.0, 1.32, 1.0);
      bulb.position.y = -0.45;
      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.08, 10), kuraDarkMat);
      topCap.position.y = -0.04;
      const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.08, 10), kuraDarkMat);
      botCap.position.y = -0.87;
      swingPivot.add(bulb, topCap, botCap);
      rg.add(swingPivot);
      this.lanternSwayGroups.push({ group: swingPivot, phase: idx * 0.9 });
    });

    // Overhead Welcome Archway spanning surveyed Reiheishi Kaido at (-50.0, 309.3)
    const archX = -50.0;
    const archZ = 309.3;
    const archY = this.terrain.getHeightAt(archX, archZ);
    const archBannerMat = this._makeLitSignMat('#8c1d18', '#fff8e7', '#f1c24b', '佐野らーめん・歴史街道', '例幣使街道 大町通り', 512, 160);

    for (const side of [-1, 1]) {
      const pz = archZ + side * 5.2;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 0.75), stoneBaseMat);
      plinth.position.set(archX, archY + 0.32, pz);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 5.8, 12), poleMat);
      pillar.position.set(archX, archY + 3.05, pz);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.35, 0.16), poleMat);
      brace.position.set(archX, archY + 4.35, pz - side * 0.55);
      brace.rotation.x = side * 0.72;
      rg.add(plinth, pillar, brace);

      // Decorative glowing gold cap finial
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), goldMat);
      cap.position.set(archX, archY + 6.05, pz);
      rg.add(cap);
    }

    const bannerBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.56, 10.6), archBannerMat);
    bannerBox.position.set(archX, archY + 5.05, archZ);
    const bannerRoof = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 11.4), kawaraMat);
    bannerRoof.position.set(archX, archY + 5.95, archZ);
    rg.add(bannerBox, bannerRoof);

    // Pair of festive corner hanging lanterns flanking archway banner
    for (const side of [-1, 1]) {
      const swing = new THREE.Group();
      swing.position.set(archX + 0.15, archY + 4.25, archZ + side * 4.55);
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), redLanternMat);
      l.scale.set(1.0, 1.32, 1.0);
      l.position.y = -0.38;
      swing.add(l);
      rg.add(swing);
      this.lanternSwayGroups.push({ group: swing, phase: 3.1 + side });
    }

    this.group.add(rg);
  }

  _buildSanoYakuyokeDaishi() {
    const tg = new THREE.Group();

    const vermilionMat = new THREE.MeshStandardMaterial({
      color: '#a8261a',
      roughness: 0.46,
      metalness: 0.08,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.22, 0.22),
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: '#342117',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#f2ece1',
      roughness: 0.8,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#8a8882',
      roughness: 0.86,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: this.texPaverRough,
    });
    const kawaraMat = new THREE.MeshStandardMaterial({
      color: '#282d35',
      metalness: 0.28,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#f0c038',
      metalness: 0.9,
      roughness: 0.18,
      emissive: new THREE.Color('#7a5006'),
      emissiveIntensity: 0.16,
    });
    this.emissiveMaterials.push({ mat: goldMat, day: 0.1, night: 0.55 });

    // Orient temple complex facing Northeast toward approach plaza (-598, 540)
    const gateX = -628.0;
    const gateZ = 564.0;
    const gateY = this.terrain.getHeightAt(gateX, gateZ);
    const templeYaw = Math.atan2(40.0, -32.0);

    // 1. Multi-tiered Vermilion Sanmon Gate (山門) — wide walkable center bay
    const sanmon = new THREE.Group();
    sanmon.position.set(gateX, gateY, gateZ);
    sanmon.rotation.y = templeYaw;

    for (const px of [-4.4, -2.0, 2.0, 4.4]) {
      for (const pz of [-1.7, 1.7]) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.32, 10), stoneBaseMat);
        pad.position.set(px, 0.16, pz);
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 5.5, 14), vermilionMat);
        col.position.set(px, 2.85, pz);
        sanmon.add(pad, col);
      }
    }

    // Lower side guard enclosures with timber lattice screens (連子格子)
    for (const side of [-3.2, 3.2]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.55, 2.7), vermilionMat);
      wing.position.set(side, 1.85, 0);
      sanmon.add(wing);
      for (let gx = -0.8; gx <= 0.8; gx += 0.32) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 2.85), darkWoodMat);
        bar.position.set(side + gx, 2.25, 0);
        sanmon.add(bar);
      }
    }

    // Lower bracket beam lintel & flanking skirt roofs (裳階)
    const lowerLintel = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.92, 4.3), vermilionMat);
    lowerLintel.position.set(0, 5.45, 0);
    sanmon.add(lowerLintel);
    addRafterEaves(sanmon, 12.2, 5.6, 5.65, darkWoodMat, 0.68);

    const skirtGeom = createCurvedJapaneseRoofGeometry(13.2, 6.6, 1.35, 0.24, 10, 4);
    const skirtRoof = new THREE.Mesh(skirtGeom, kawaraMat);
    skirtRoof.position.y = 5.68;
    sanmon.add(skirtRoof);

    // Upper second-story gallery with vermilion balustrade (高欄)
    const upperCore = new THREE.Mesh(new THREE.BoxGeometry(8.6, 2.35, 3.4), vermilionMat);
    upperCore.position.set(0, 7.2, 0);
    sanmon.add(upperCore);
    const balconyTop = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.16, 4.5), vermilionMat);
    balconyTop.position.set(0, 7.05, 0);
    const balconyRail = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.58, 4.4), darkWoodMat);
    balconyRail.position.set(0, 6.55, 0);
    sanmon.add(balconyRail, balconyTop);
    addRafterEaves(sanmon, 10.6, 5.4, 8.22, darkWoodMat, 0.65);

    // Grand upper curved kawara roof with raised golden ridge & 鬼瓦 finials
    const topRoofGeom = createCurvedJapaneseRoofGeometry(12.2, 7.2, 2.95, 0.34, 12, 6);
    const topRoof = new THREE.Mesh(topRoofGeom, kawaraMat);
    topRoof.position.y = 8.28;
    sanmon.add(topRoof);

    const gateRidge = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.44, 0.46), kawaraMat);
    gateRidge.position.y = 11.28;
    const gateRidgeGold = new THREE.Mesh(new THREE.BoxGeometry(7.05, 0.18, 0.5), goldMat);
    gateRidgeGold.position.y = 11.5;
    sanmon.add(gateRidge, gateRidgeGold);
    for (const rx of [-3.55, 3.55]) {
      const shibi = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 0.85, 8), goldMat);
      shibi.position.set(rx, 11.75, 0);
      sanmon.add(shibi);
    }

    // Giant iconic hanging temple lantern (厄除大師) — bottom kept high (> 3.45m) for walkable clearance!
    const bigLanternMat = this._makeLitSignMat('#bd1f18', '#fff8eb', '#f0c451', '厄除大師', '春日岡山', 256, 256);
    const bigLantern = new THREE.Mesh(new THREE.SphereGeometry(0.92, 18, 14), bigLanternMat);
    bigLantern.scale.set(0.95, 1.05, 0.95);
    bigLantern.position.set(0, 4.42, 0);
    const lCapTop = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.16, 14), darkWoodMat);
    lCapTop.position.set(0, 5.32, 0);
    const lCapBot = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.52, 0.16, 14), darkWoodMat);
    lCapBot.position.set(0, 3.52, 0);
    sanmon.add(bigLantern, lCapTop, lCapBot);

    const gatePlaqueMat = this._makeLitSignMat('#221610', '#f6cf65', '#d4a237', '春日岡山 惣宗寺', '佐野厄除け大師', 512, 160);
    for (const fz of [2.25, -2.25]) {
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.1, 0.18), gatePlaqueMat);
      plaque.position.set(0, 7.35, fz);
      sanmon.add(plaque);
    }
    tg.add(sanmon);

    // 2. Gleaming Metallic Gold Golden Bell Pavilion (黄金の鐘楼)
    const bellX = -631.0;
    const bellZ = 553.0;
    const bellY = this.terrain.getHeightAt(bellX, bellZ);
    const shoro = new THREE.Group();
    shoro.position.set(bellX, bellY, bellZ);
    shoro.rotation.y = templeYaw;

    // Tiered stone ishigaki-style foundation
    const stBaseLow = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.9, 6.8), stoneBaseMat);
    stBaseLow.position.y = 0.45;
    const stBaseTop = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.85, 5.9), stoneBaseMat);
    stBaseTop.position.y = 1.28;
    const stCap = new THREE.Mesh(new THREE.BoxGeometry(6.25, 0.18, 6.25), darkWoodMat);
    stCap.position.y = 1.72;
    shoro.add(stBaseLow, stBaseTop, stCap);

    // Inward-canted gleaming metallic gold columns & balcony railing
    for (const sx of [-2.05, 2.05]) {
      for (const sz of [-2.05, 2.05]) {
        const gCol = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 4.1, 14), goldMat);
        gCol.position.set(sx, 3.7, sz);
        gCol.rotation.z = sx > 0 ? 0.06 : -0.06;
        gCol.rotation.x = sz > 0 ? -0.06 : 0.06;
        shoro.add(gCol);
      }
    }
    const gLintel = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.46, 4.55), goldMat);
    gLintel.position.y = 5.6;
    shoro.add(gLintel);
    addRafterEaves(shoro, 5.8, 5.8, 5.75, goldMat, 0.62, 0.1, 0.09);

    // Sculpted Golden Temple Bell (梵鐘) using LatheGeometry
    const bellPts = [
      new THREE.Vector2(0.0, 1.05),
      new THREE.Vector2(0.35, 1.0),
      new THREE.Vector2(0.62, 0.82),
      new THREE.Vector2(0.72, 0.42),
      new THREE.Vector2(0.84, -0.35),
      new THREE.Vector2(0.95, -0.82),
      new THREE.Vector2(0.98, -0.92),
    ];
    const bellGeom = new THREE.LatheGeometry(bellPts, 24);
    const goldenBell = new THREE.Mesh(bellGeom, goldMat);
    goldenBell.position.y = 3.95;
    shoro.add(goldenBell);

    // Hanging wooden striking log (撞木)
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.15, 10), darkWoodMat);
    log.rotation.x = Math.PI * 0.5;
    log.position.set(0, 3.42, 1.75);
    shoro.add(log);

    // Curved dark kawara hipped roof with gleaming gold finial (宝珠)
    const bellRoofGeom = createCurvedJapaneseRoofGeometry(7.2, 7.2, 2.55, 0.36, 10, 6);
    const bellRoof = new THREE.Mesh(bellRoofGeom, kawaraMat);
    bellRoof.position.y = 5.8;
    shoro.add(bellRoof);

    const finialBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 0.32, 14), goldMat);
    finialBase.position.y = 8.42;
    const finialSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.22, 1.15, 12), goldMat);
    finialSpire.position.y = 9.05;
    const finialOrb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), goldMat);
    finialOrb.position.y = 9.7;
    shoro.add(finialBase, finialSpire, finialOrb);

    this.cityManager.addCustomBoxCollider(bellX, bellZ, 3.5, 3.5, templeYaw);
    tg.add(shoro);

    // 3. Grand Main Hall (本堂) at (-674, 604)
    const hx = -674.0;
    const hz = 604.0;
    const hy = this.terrain.getHeightAt(hx, hz);
    const hondo = new THREE.Group();
    hondo.position.set(hx, hy, hz);
    hondo.rotation.y = templeYaw;

    // Broad stepped granite podium & approach grand staircase
    const podiumStone = new THREE.Mesh(new THREE.BoxGeometry(27.0, 2.0, 21.0), stoneBaseMat);
    podiumStone.position.y = 0.95;
    hondo.add(podiumStone);

    for (let s = 0; s < 6; s++) {
      const stp = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.34, 4.6 - s * 0.55), stoneBaseMat);
      stp.position.set(0, 0.17 + s * 0.31, 10.6 + (5 - s) * 0.22);
      hondo.add(stp);
    }

    // Lime-plaster hall body & dark cedar pillars
    const hallWalls = new THREE.Mesh(new THREE.BoxGeometry(22.6, 7.2, 16.4), plasterMat);
    hallWalls.position.y = 5.55;
    hondo.add(hallWalls);

    for (let px = -9.6; px <= 9.6; px += 3.84) {
      const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 7.2, 12), darkWoodMat);
      pCol.position.set(px, 5.55, 8.35);
      hondo.add(pCol);
    }

    // Red-and-white ceremonial curtain band (紅白幕 & 水引幕)
    const curtainTex = createCeremonialCurtainTexture(512, 128);
    const curtainMat = new THREE.MeshStandardMaterial({ map: curtainTex, roughness: 0.72 });
    const curtainMesh = new THREE.Mesh(new THREE.PlaneGeometry(19.6, 1.95), curtainMat);
    curtainMesh.position.set(0, 7.35, 8.58);
    hondo.add(curtainMesh);

    const kohakuMat = this._makeLitSignMat('#8c1e18', '#fff8eb', '#e8c15a', '厄除開運 ・ 方位除祈願', '佐野厄除け大師 本堂', 512, 160);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 1.85), kohakuMat);
    banner.position.set(0, 7.45, 8.66);
    hondo.add(banner);

    // Grand Offering Box (賽銭箱) & hanging bell rope (鈴緒)
    const saisen = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.25, 1.45), darkWoodMat);
    saisen.position.set(0, 2.55, 9.6);
    const saisenGold = new THREE.Mesh(new THREE.BoxGeometry(4.28, 0.14, 1.52), goldMat);
    saisenGold.position.set(0, 3.16, 9.6);
    for (let bx = -1.6; bx <= 1.6; bx += 0.45) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 1.25), darkWoodMat);
      bar.position.set(bx, 3.24, 9.6);
      hondo.add(bar);
    }
    const bellRope = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 3.8, 10), plasterMat);
    bellRope.position.set(0, 5.15, 9.5);
    const waniguchi = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), goldMat);
    waniguchi.scale.set(1.0, 1.0, 0.55);
    waniguchi.position.set(0, 7.15, 9.5);
    hondo.add(saisen, saisenGold, bellRope, waniguchi);

    // Protruding front portico gable canopy (向拝屋根)
    const porticoGeom = createCurvedJapaneseRoofGeometry(10.8, 4.4, 1.65, 0.24, 8, 4);
    const porticoRoof = new THREE.Mesh(porticoGeom, kawaraMat);
    porticoRoof.position.set(0, 8.45, 9.7);
    hondo.add(porticoRoof);
    for (const px of [-3.9, 3.9]) {
      const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 6.4, 12), darkWoodMat);
      pPost.position.set(px, 5.15, 10.65);
      hondo.add(pPost);
    }

    // Sweeping grand curved Main Hall roof with golden ridge beam & 鬼瓦
    addRafterEaves(hondo, 27.6, 20.4, 9.05, darkWoodMat, 0.92, 0.14, 0.12);
    const mainRoofGeom = createCurvedJapaneseRoofGeometry(30.2, 23.2, 6.8, 0.58, 12, 7);
    const mainRoof = new THREE.Mesh(mainRoofGeom, kawaraMat);
    mainRoof.position.y = 9.15;
    hondo.add(mainRoof);

    const ridgeBase = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.65, 0.65), kawaraMat);
    ridgeBase.position.y = 16.0;
    const ridgeGold = new THREE.Mesh(new THREE.BoxGeometry(14.1, 0.26, 0.72), goldMat);
    ridgeGold.position.y = 16.38;
    hondo.add(ridgeBase, ridgeGold);
    for (const rx of [-7.0, 7.0]) {
      const shibi = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 1.15, 10), goldMat);
      shibi.position.set(rx, 16.65, 0);
      hondo.add(shibi);
    }

    this.cityManager.addCustomBoxCollider(hx, hz, 13.8, 10.8, templeYaw);
    tg.add(hondo);

    // 4. Traditional Kasuga-doro Stone Lanterns (石灯籠) lining the approach avenue
    const glowBoxMat = new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: new THREE.Color('#ffaa42'),
      emissiveIntensity: 0.28,
      roughness: 0.32,
    });
    this.emissiveMaterials.push({ mat: glowBoxMat, day: 0.18, night: 1.65 });

    for (let s = 0; s < 6; s++) {
      const t = s / 5;
      const cxPath = THREE.MathUtils.lerp(-602, -654, t);
      const czPath = THREE.MathUtils.lerp(544, 586, t);
      for (const side of [-4.8, 4.8]) {
        const lx = cxPath + Math.cos(templeYaw) * side;
        const lz = czPath - Math.sin(templeYaw) * side;
        const ly = this.terrain.getHeightAt(lx, lz);

        const baseHex = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.28, 6), stoneBaseMat);
        baseHex.position.set(lx, ly + 0.14, lz);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.25, 8), stoneBaseMat);
        shaft.position.set(lx, ly + 0.9, lz);
        const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.32, 0.22, 6), stoneBaseMat);
        platform.position.set(lx, ly + 1.56, lz);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.46, 6), glowBoxMat);
        lamp.position.set(lx, ly + 1.9, lz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.42, 6), stoneBaseMat);
        cap.position.set(lx, ly + 2.34, lz);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), stoneBaseMat);
        orb.position.set(lx, ly + 2.6, lz);
        tg.add(baseHex, shaft, platform, lamp, cap, orb);
      }
    }

    this.group.add(tg);
  }

  _buildShiroyamaPark() {
    const pg = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({
      color: '#5b3c27',
      roughness: 0.78,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.48, 0.48),
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#2e4439',
      roughness: 0.58,
      metalness: 0.18,
      side: THREE.DoubleSide,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#8f723b', metalness: 0.75, roughness: 0.28 });
    const darkIronMat = new THREE.MeshStandardMaterial({ color: '#272a2e', metalness: 0.55, roughness: 0.42 });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#7c7b74',
      roughness: 0.9,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: this.texPaverRough,
    });
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: '#fff6de',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.15,
      roughness: 0.22,
    });
    this.emissiveMaterials.push({ mat: lampGlowMat, day: 0.1, night: 1.55 });

    // Japanese castle-ruin sloped stone wall (石垣) accents flanking the summit rim
    // Positioned clear of spawn (-1.5, -270) looking North (-Z)
    const ishigakiSpecs = [
      { x: -24.5, z: -297.5, w: 12.0, h: 3.4, d: 3.2, yaw: 0.45 },
      { x: 12.5, z: -288.5, w: 9.5, h: 2.8, d: 2.8, yaw: -0.52 },
    ];
    for (const wCfg of ishigakiSpecs) {
      const wy = this.terrain.getHeightAt(wCfg.x, wCfg.z);
      const wallGroup = new THREE.Group();
      wallGroup.position.set(wCfg.x, wy - 0.5, wCfg.z);
      wallGroup.rotation.y = wCfg.yaw;

      // Battered (sloped inward) stone retaining wall profile
      const shape = new THREE.Shape();
      shape.moveTo(-wCfg.d * 0.5, 0);
      shape.lineTo(wCfg.d * 0.5, 0);
      shape.lineTo(wCfg.d * 0.5 - 0.72, wCfg.h);
      shape.lineTo(-wCfg.d * 0.5 + 0.18, wCfg.h);
      shape.closePath();
      const wGeom = new THREE.ExtrudeGeometry(shape, { depth: wCfg.w, bevelEnabled: false });
      wGeom.translate(0, 0, -wCfg.w * 0.5);
      wGeom.rotateY(Math.PI * 0.5);
      const wallMesh = new THREE.Mesh(wGeom, stoneMat);
      wallGroup.add(wallMesh);

      // Capstone lip coping aligned to battered top face center (+0.27 after PI/2 Y rotation)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(wCfg.w + 0.15, 0.24, wCfg.d - 0.8), stoneMat);
      cap.position.set(0, wCfg.h + 0.1, 0.27);
      wallGroup.add(cap);

      pg.add(wallGroup);
    }

    // Detailed Wooden Observation Gazebo (東屋) at (-14, -292)
    const gx = -14.0;
    const gz = -292.0;
    const gy = this.terrain.getHeightAt(gx, gz);

    const gBaseLow = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.75, 0.34, 8), stoneMat);
    gBaseLow.position.set(gx, gy + 0.14, gz);
    const gBaseTop = new THREE.Mesh(new THREE.CylinderGeometry(4.05, 4.18, 0.24, 8), stoneMat);
    gBaseTop.position.set(gx, gy + 0.42, gz);
    pg.add(gBaseLow, gBaseTop);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const aNext = ((i + 1) / 6) * Math.PI * 2;
      const px = gx + Math.cos(a) * 3.15;
      const pz = gz + Math.sin(a) * 3.15;

      // Stone pillar shoe (礎石) & cedar column
      const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.18, 8), stoneMat);
      shoe.position.set(px, gy + 0.58, pz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 3.1, 10), woodMat);
      post.position.set(px, gy + 2.1, pz);
      pg.add(shoe, post);

      // Horizontal top ring beam connecting posts
      const midX = gx + 0.5 * (Math.cos(a) + Math.cos(aNext)) * 3.15;
      const midZ = gz + 0.5 * (Math.sin(a) + Math.sin(aNext)) * 3.15;
      const edgeYaw = Math.atan2(Math.cos(aNext) - Math.cos(a), Math.sin(aNext) - Math.sin(a));
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 3.22), woodMat);
      beam.position.set(midX, gy + 3.56, midZ);
      beam.rotation.y = edgeYaw;
      pg.add(beam);

      // Radial roof rafters (垂木) visible from underneath
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 4.4), woodMat);
      rafter.position.set(gx + Math.cos(a) * 2.1, gy + 4.28, gz + Math.sin(a) * 2.1);
      rafter.rotation.y = -a + Math.PI * 0.5;
      rafter.rotation.x = 0.42;
      pg.add(rafter);

      // Perimeter built-in wooden bench slats along 4 sides (leaving entrance open facing South-East!)
      if (i !== 1 && i !== 0) {
        const bMidX = gx + 0.5 * (Math.cos(a) + Math.cos(aNext)) * 2.8;
        const bMidZ = gz + 0.5 * (Math.sin(a) + Math.sin(aNext)) * 2.8;
        const bSeat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 2.7), woodMat);
        bSeat.position.set(bMidX, gy + 0.96, bMidZ);
        bSeat.rotation.y = edgeYaw;
        pg.add(bSeat);
      }
    }

    // Tiered hexagonal pagoda roof + bronze finial (宝珠)
    const lowerRoof = new THREE.Mesh(new THREE.ConeGeometry(5.1, 1.55, 6), roofMat);
    lowerRoof.position.set(gx, gy + 4.28, gz);
    const upperRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.45, 6), roofMat);
    upperRoof.position.set(gx, gy + 5.15, gz);
    const fin = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), bronzeMat);
    fin.position.set(gx, gy + 5.95, gz);
    pg.add(lowerRoof, upperRoof, fin);

    // Classic Park Lamps near gazebo & monument sign
    for (const [lx, lz] of [
      [-6.8, -284.5],
      [7.8, -278.0],
      [-19.5, -283.5],
    ]) {
      const ly = this.terrain.getHeightAt(lx, lz);
      const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.35, 8), stoneMat);
      lBase.position.set(lx, ly + 0.17, lz);
      const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.25, 8), darkIronMat);
      lPost.position.set(lx, ly + 1.85, lz);
      const lGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.42, 6), lampGlowMat);
      lGlass.position.set(lx, ly + 3.55, lz);
      const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.22, 6), darkIronMat);
      lCap.position.set(lx, ly + 3.86, lz);
      pg.add(lBase, lPost, lGlass, lCap);
    }

    // Crisp unclipped Park Monument Sign ("史跡 佐野城跡 城山公園") at (4.5, -281)
    const mx = 4.5;
    const mz = -281.0;
    const my = this.terrain.getHeightAt(mx, mz);
    const mPlinth = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 0.72), stoneMat);
    mPlinth.position.set(mx, my + 0.18, mz);
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(3.96, 1.48, 0.28), woodMat);
    signFrame.position.set(mx, my + 1.5, mz);
    const signMat = this._makeLitSignMat('#243b2d', '#f7f4ea', '#c8a962', '史跡 佐野城跡  城山公園', 'SHIROYAMA PARK', 512, 160);
    const faceN = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.26), signMat);
    faceN.position.set(mx, my + 1.5, mz + 0.15);
    const faceS = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.26), signMat);
    faceS.rotation.y = Math.PI;
    faceS.position.set(mx, my + 1.5, mz - 0.15);
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.35, 10), woodMat);
    legL.position.set(mx - 1.92, my + 1.2, mz);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.35, 10), woodMat);
    legR.position.set(mx + 1.92, my + 1.2, mz);
    const signCap = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.18, 0.68), roofMat);
    signCap.position.set(mx, my + 2.42, mz);
    pg.add(mPlinth, signFrame, faceN, faceS, legL, legR, signCap);

    // Detailed Park Benches (slatted cedar planks + cast iron side legs)
    for (const [bx, bz, byaw] of [
      [-8.5, -278, 0.4],
      [7.0, -270, -0.5],
      [-5.0, -304, 0.0],
    ]) {
      const by = this.terrain.getHeightAt(bx, bz);
      const bench = new THREE.Group();
      bench.position.set(bx, by, bz);
      bench.rotation.y = byaw;
      for (const lz of [-0.18, 0.02, 0.22]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.07, 0.15), woodMat);
        slat.position.set(0, 0.46, lz);
        bench.add(slat);
      }
      for (const ly of [0.68, 0.88]) {
        const bSlat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.14, 0.06), woodMat);
        bSlat.position.set(0, ly, -0.25);
        bSlat.rotation.x = -0.14;
        bench.add(bSlat);
      }
      for (const lx of [-0.88, 0.88]) {
        const legF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.08), darkIronMat);
        legF.position.set(lx, 0.22, 0.18);
        const legB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), darkIronMat);
        legB.position.set(lx, 0.46, -0.24);
        bench.add(legF, legB);
      }
      pg.add(bench);
    }

    this.group.add(pg);
  }

  update(dt, nightMix) {
    this.animTime += dt;

    for (const item of this.emissiveMaterials) {
      item.mat.emissiveIntensity = THREE.MathUtils.lerp(item.day, item.night, nightMix);
    }

    // Subtle real-time clock hand progression anchored around afternoon/dusk/night mood
    const virtualHours = THREE.MathUtils.lerp(16.33, 19.75, nightMix) + this.animTime * 0.002;
    const hAngle = -((virtualHours % 12) / 12) * Math.PI * 2;
    const mAngle = -((virtualHours % 1) * Math.PI * 2);
    for (const ch of this.clockHands) {
      ch.hPivot.rotation.z = ch.faceDir > 0 ? hAngle : -hAngle;
      ch.mPivot.rotation.z = ch.faceDir > 0 ? mAngle : -mAngle;
    }

    // Gentle wind sway on hanging Ramen Street chouchin lanterns
    for (const s of this.lanternSwayGroups) {
      s.group.rotation.z = Math.sin(this.animTime * 1.45 + s.phase) * 0.055;
      s.group.rotation.x = Math.cos(this.animTime * 1.05 + s.phase * 1.3) * 0.035;
    }

    // Gentle breeze ripple on City Hall flags
    for (const f of this.flagMeshes) {
      f.mesh.rotation.y = Math.sin(this.animTime * 2.1 + f.phase) * 0.14;
    }

    // Gently glide the 2-car JR Ryomo 211-series train along the East-West track with station dwell
    if (this.trainGroup) {
      this.trainPhase = (this.trainPhase + dt * 0.045) % 1.0;
      let xPos = 0;
      if (this.trainPhase < 0.35) {
        const t = this.trainPhase / 0.35;
        const ease = 1 - Math.pow(1 - t, 2.2);
        xPos = THREE.MathUtils.lerp(-360, -4, ease);
      } else if (this.trainPhase < 0.58) {
        xPos = -4; // Dwelling at Sano Station platform
      } else {
        const t = (this.trainPhase - 0.58) / 0.42;
        const ease = Math.pow(t, 2.0);
        xPos = THREE.MathUtils.lerp(-4, 380, ease);
      }
      this.trainGroup.position.x = xPos;
      this.trainGroup.position.y = this.terrain.getHeightAt(xPos, -58) + 0.15;
    }
  }
}

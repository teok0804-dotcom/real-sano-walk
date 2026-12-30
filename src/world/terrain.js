import * as THREE from 'three';

function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z) {
  return (
    smoothNoise2D(x, z) * 0.56 +
    smoothNoise2D(x * 2.07 + 13.1, z * 2.03 + 7.4) * 0.29 +
    smoothNoise2D(x * 4.13 - 5.2, z * 4.21 + 19.7) * 0.15
  );
}

/**
 * Bilinearly samples the GSI 5m/10m DEM grid for Sano Central and builds
 * both the city ground surface and layered Ashio/Karasawayama/Mikamo mountain horizon.
 */
export class TerrainSystem {
  constructor(terrainData) {
    this.data = terrainData;
    this.xMin = terrainData.xMin;
    this.xMax = terrainData.xMax;
    this.zMin = terrainData.zMin;
    this.zMax = terrainData.zMax;
    this.cols = terrainData.cols;
    this.rows = terrainData.rows;
    this.heights = terrainData.heights;
    this.spanX = this.xMax - this.xMin;
    this.spanZ = this.zMax - this.zMin;
  }

  getHeightAt(x, z) {
    const u = THREE.MathUtils.clamp((x - this.xMin) / this.spanX, 0, 1) * (this.cols - 1);
    const v = THREE.MathUtils.clamp((z - this.zMin) / this.spanZ, 0, 1) * (this.rows - 1);
    const c0 = Math.min(this.cols - 2, Math.floor(u));
    const r0 = Math.min(this.rows - 2, Math.floor(v));
    const du = u - c0;
    const dv = v - r0;
    const row0 = this.heights[r0];
    const row1 = this.heights[r0 + 1];
    const h00 = row0[c0];
    const h10 = row0[c0 + 1];
    const h01 = row1[c0];
    const h11 = row1[c0 + 1];
    return (h00 * (1 - du) + h10 * du) * (1 - dv) + (h01 * (1 - du) + h11 * du) * dv;
  }

  buildGroundMesh(groundMaterial) {
    const segX = this.cols - 1;
    const segZ = this.rows - 1;
    const geom = new THREE.PlaneGeometry(this.spanX, this.spanZ, segX, segZ);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cxMid = 0.5 * (this.xMin + this.xMax);
    const czMid = 0.5 * (this.zMin + this.zMax);

    // Pre-allocated linear colors (Three.js converts hex strings from sRGB -> linear automatically)
    const cUrbanCool = new THREE.Color('#6b7075');
    const cUrbanWarm = new THREE.Color('#746f68');
    const cPlazaPave = new THREE.Color('#8e8b84');
    const cTempleGravel = new THREE.Color('#a49c8d');
    const cTempleBorder = new THREE.Color('#6f6a5f');
    const cParkGrass = new THREE.Color('#4c6b3b');
    const cParkMoss = new THREE.Color('#2f4f2b');
    const cParkSunGrass = new THREE.Color('#647e42');
    const cSlopeStone = new THREE.Color('#5a584f');
    const cParkPath = new THREE.Color('#8f8470');
    const cTmp = new THREE.Color();
    const cParkTmp = new THREE.Color();

    const stepSample = 6.0;

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + cxMid;
      const wz = pos.getZ(i) + czMid;
      const wy = this.getHeightAt(wx, wz);
      pos.setXYZ(i, wx, wy - 0.06, wz);

      // Finite-difference slope for hillside mossy earth / rock shading
      const hxP = this.getHeightAt(wx + stepSample, wz);
      const hxM = this.getHeightAt(wx - stepSample, wz);
      const hzP = this.getHeightAt(wx, wz + stepSample);
      const hzM = this.getHeightAt(wx, wz - stepSample);
      const dhdx = (hxP - hxM) / (stepSample * 2);
      const dhdz = (hzP - hzM) / (stepSample * 2);
      const slope = Math.hypot(dhdx, dhdz);

      const macro = fbm2D(wx * 0.018, wz * 0.018);
      const micro = fbm2D(wx * 0.075 + 4.1, wz * 0.075 - 2.7);
      const patch = fbm2D(wx * 0.0085 + 11.3, wz * 0.0085 - 7.9);

      // Base urban concrete/asphalt tone with subtle warm/cool block weathering
      const oldTownMix = THREE.MathUtils.smoothstep(wz, 210, 340) * (1.0 - THREE.MathUtils.smoothstep(wx, 40, 180));
      cTmp.copy(cUrbanCool).lerp(cUrbanWarm, THREE.MathUtils.clamp(oldTownMix * 0.68 + (macro - 0.5) * 0.34 + (patch - 0.5) * 0.22, 0, 1));
      // Subtle weathered concrete/soil patch modulation on open city lots
      const urbanWeath = 0.89 + 0.14 * patch + 0.08 * macro;
      cTmp.multiplyScalar(urbanWeath);

      // Station South Exit forecourt & City Hall plaza concrete brighten slightly
      const distStation = Math.hypot(wx - (-2), wz - 4);
      const stationMix = 1.0 - THREE.MathUtils.smoothstep(distStation, 16, 40);
      const distCityHall = Math.hypot(wx - (-30), wz - 204);
      const cityHallMix = 1.0 - THREE.MathUtils.smoothstep(distCityHall, 16, 38);
      const plazaMix = Math.max(stationMix, cityHallMix) * 0.65;
      if (plazaMix > 0.001) {
        cParkTmp.copy(cPlazaPave).multiplyScalar(0.94 + 0.10 * micro);
        cTmp.lerp(cParkTmp, plazaMix);
      }

      // Lush Shiroyama Castle Hill greenery & mossy slope strata (North hill)
      const hillMaskZ = 1.0 - THREE.MathUtils.smoothstep(wz, -195, -110);
      const hillMaskH = THREE.MathUtils.smoothstep(wy, 1.4, 5.8);
      const parkMask = Math.max(hillMaskZ * hillMaskH, (1.0 - THREE.MathUtils.smoothstep(wz, -235, -180)) * THREE.MathUtils.smoothstep(wy, 0.8, 3.0) * 0.65);

      if (parkMask > 0.001) {
        // Multi-tone MapSynth-inspired Japanese cedar & moss palette with macro variation
        const ridgeSun = THREE.MathUtils.clamp((wy - 10.0) / 11.0, 0, 1);
        const foliageBlend = THREE.MathUtils.clamp(0.28 + macro * 0.54 + (patch - 0.5) * 0.32, 0, 1);
        cParkTmp.copy(cParkMoss).lerp(cParkGrass, foliageBlend);
        cParkTmp.lerp(cParkSunGrass, ridgeSun * 0.52 * (0.45 + 0.55 * micro));

        // Subtle dry leaf / damp soil undertone across flat park glades
        const soilMix = THREE.MathUtils.smoothstep(patch, 0.58, 0.86) * (1.0 - THREE.MathUtils.smoothstep(slope, 0.18, 0.42)) * 0.28;
        cParkTmp.lerp(cTempleBorder, soilMix);

        // Exposed rocky earth / mossy stone wall hint on steeper hillsides
        const rockMix = THREE.MathUtils.smoothstep(slope, 0.22, 0.52);
        cParkTmp.lerp(cSlopeStone, rockMix * 0.68);

        // Subtle compacted earth path along Shiroyama summit walk (-1.5, -270) -> (-14, -292)
        const dPathA = Math.hypot(wx - (-1.5), wz - (-270));
        const dPathB = Math.hypot(wx - (-14.0), wz - (-292));
        const pathMix = (1.0 - THREE.MathUtils.smoothstep(Math.min(dPathA, dPathB), 4.5, 13.5)) * 0.55;
        cParkTmp.lerp(cParkPath, pathMix);

        cTmp.lerp(cParkTmp, THREE.MathUtils.clamp(parkMask, 0, 1));
      }

      // Warm raked gravel courtyard at Sano Yakuyoke Daishi (temple grounds)
      const distTemple = Math.hypot(wx - (-635), wz - 580);
      const templeMix = 1.0 - THREE.MathUtils.smoothstep(distTemple, 62, 102);
      if (templeMix > 0.001) {
        const gravelTone = 0.86 + 0.14 * micro + 0.08 * (patch - 0.5);
        cParkTmp.copy(cTempleGravel).multiplyScalar(gravelTone);
        const edgeMix = THREE.MathUtils.smoothstep(distTemple, 48, 86);
        cParkTmp.lerp(cTempleBorder, edgeMix * 0.55);
        cTmp.lerp(cParkTmp, templeMix);
      }

      // Magotaro Park small green pocket (-162, 97) with natural mottled grass tone
      const distMagotaro = Math.hypot(wx - (-162), wz - 97);
      const magotaroMix = (1.0 - THREE.MathUtils.smoothstep(distMagotaro, 14, 28)) * 0.82;
      if (magotaroMix > 0.001) {
        cParkTmp.copy(cParkMoss).lerp(cParkGrass, 0.45 + 0.45 * macro).lerp(cParkSunGrass, 0.22 * patch);
        cTmp.lerp(cParkTmp, magotaroMix);
      }

      // Subtle micro-variation so large flat ground stays organic
      const shade = 0.90 + 0.15 * micro + 0.06 * (macro - 0.5);
      colors[i * 3 + 0] = cTmp.r * shade;
      colors[i * 3 + 1] = cTmp.g * shade;
      colors[i * 3 + 2] = cTmp.b * shade;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();

    const mesh = new THREE.Mesh(geom, groundMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'SanoTerrain';
    return mesh;
  }

  /**
   * Builds 3 layered atmospheric mountain ridge rings representing:
   *  - Inner Karasawayama / Shiroyama pine-covered foothills
   *  - Mid Mt. Mikamo (East-Southeast) & Ashio Front Range (North/NW)
   *  - Distant Ashio / Nikko alpine peaks
   * Uses a lightweight fog-aware ShaderMaterial so ridges stay legible at Day,
   * turn warm plum-amber silhouettes at Dusk, and melt softly into Navy at Night.
   */
  buildMountainBackdrop() {
    const group = new THREE.Group();
    group.name = 'TochigiMountainHorizon';
    group.userData.skipGtao = true;

    const layers = [
      {
        name: 'InnerKarasawayamaFoothills',
        radius: 1480,
        segs: 120,
        baseY: -22,
        baseCol: new THREE.Color('#344c47'),
        crestCol: new THREE.Color('#4a6668'),
        haze: 0.42,
        ampScale: 0.62,
        phase: 0.35,
        renderOrder: -4,
      },
      {
        name: 'MidMikamoAshioRidge',
        radius: 1880,
        segs: 128,
        baseY: -28,
        baseCol: new THREE.Color('#3b4e63'),
        crestCol: new THREE.Color('#58708a'),
        haze: 0.58,
        ampScale: 1.0,
        phase: 1.25,
        renderOrder: -5,
      },
      {
        name: 'FarAshioNikkoRange',
        radius: 2280,
        segs: 128,
        baseY: -36,
        baseCol: new THREE.Color('#4b5d76'),
        crestCol: new THREE.Color('#7085a1'),
        haze: 0.72,
        ampScale: 1.38,
        phase: 2.75,
        renderOrder: -6,
      },
    ];

    for (const cfg of layers) {
      const { radius, segs, baseY, baseCol, crestCol, haze, ampScale, phase, renderOrder } = cfg;
      const positions = [];
      const colors = [];
      const elevs = [];
      const indices = [];

      const cFoot = new THREE.Color();
      const cPeak = new THREE.Color();

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const ang = t * Math.PI * 2;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const x = cosA * radius;
        const z = sinA * radius;

        // World coordinates: -Z is North (sinA < 0)
        const northWeight = Math.max(0, -sinA);
        const nwWeight = Math.max(0, -sinA * 0.74 - cosA * 0.58);
        const karasawaWeight = Math.pow(Math.max(0, -sinA * 0.94 + cosA * 0.28), 3);
        const mikamoWeight = Math.pow(Math.max(0, cosA * 0.86 + sinA * 0.42), 5);
        const mikamoTwin = Math.pow(Math.max(0, cosA * 0.72 + sinA * 0.62), 8);

        const shape =
          0.58 +
          0.22 * Math.sin(ang * 7.0 + phase) +
          0.13 * Math.sin(ang * 15.0 + phase * 1.9) +
          0.07 * Math.cos(ang * 29.0 - phase * 0.7);

        const ridge =
          ((northWeight * 125 + nwWeight * 110 + karasawaWeight * 78) * shape +
            (mikamoWeight * 128 + mikamoTwin * 84) * (0.85 + 0.15 * Math.cos(ang * 9.0 + phase)) +
            16.0 * (0.45 + 0.55 * Math.max(0, 0.35 - sinA))) *
          ampScale;

        positions.push(x, baseY, z);
        positions.push(x, ridge, z);

        // Subtle sunlit azimuth modulation so mountain ridges have crisp sculptural relief
        const sunFace = 0.86 + 0.22 * Math.cos(ang + 0.85);
        cFoot.copy(baseCol).multiplyScalar(0.92 + 0.10 * sunFace);
        cPeak.copy(crestCol).multiplyScalar(sunFace);

        colors.push(cFoot.r, cFoot.g, cFoot.b);
        colors.push(cPeak.r, cPeak.g, cPeak.b);

        elevs.push(0.0, 1.0);
      }

      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geom.setAttribute('aElev', new THREE.Float32BufferAttribute(elevs, 1));
      geom.setIndex(indices);
      geom.computeVertexNormals();

      const uniforms = THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uHaze: { value: haze } },
      ]);

      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexColors: true,
        side: THREE.BackSide,
        fog: true,
        depthWrite: false,
        vertexShader: `
          attribute float aElev;
          varying vec3 vColor;
          varying float vElev;
          void main() {
            vColor = color;
            vElev = aElev;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 fogColor;
          uniform float uHaze;
          varying vec3 vColor;
          varying float vElev;
          void main() {
            float skyLum = clamp(dot(fogColor, vec3(0.299, 0.587, 0.114)), 0.015, 1.0);
            vec3 moodTint = mix(vec3(0.24, 0.28, 0.42), vec3(1.0), smoothstep(0.04, 0.48, skyLum));
            vec3 ridgeCol = vColor * moodTint;
            // Warm twilight rim tint when fog turns golden-coral at dusk
            float duskBoost = smoothstep(0.06, 0.30, fogColor.r - fogColor.b) * smoothstep(0.05, 0.35, skyLum);
            ridgeCol = mix(ridgeCol, ridgeCol * vec3(1.22, 0.90, 0.85), duskBoost * 0.65);

            float footMist = smoothstep(0.0, 0.42, vElev);
            float hazeMix = mix(0.95, uHaze, footMist);
            vec3 finalCol = mix(ridgeCol, fogColor * 0.96, hazeMix);
            gl_FragColor = vec4(finalCol, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.renderOrder = renderOrder;
      mesh.name = cfg.name;
      mesh.userData.skipGtao = true;
      group.add(mesh);
    }

    return group;
  }
}

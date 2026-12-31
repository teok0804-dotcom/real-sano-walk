#!/usr/bin/env node
/**
 * 3D Asset Pipeline Inspector & Lossless Optimizer (MIT)
 *
 * Uses @gltf-transform/core, @gltf-transform/functions (dedup, prune), and
 * meshoptimizer (MeshoptSimplifier / MeshoptEncoder) to inspect and report
 * vertex, triangle, bone, animation, extension, and WebP PBR texture metrics
 * for Real Sano Walk assets.
 *
 * Non-destructive by default: NEVER overwrites public/models/*.glb unless
 * --write is explicitly passed AND lossless dedup/prune verifies identical
 * skeleton/joint names/animations, preserves optional extensions (or
 * --allow-drop-optional-ext is set), and actually saves bytes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const DEFAULT_MODELS_DIR = path.join(REPO_ROOT, 'public', 'models');
export const DEFAULT_TEXTURES_DIR = path.join(REPO_ROOT, 'public', 'textures', 'mapsynth');
export const EXPECTED_MODELS = ['protagonist_gnm.glb', 'pedestrian_gnm.glb'];

const GLB_MAGIC = 0x46546c67; // 'glTF' in little-endian
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a; // 'JSON' in little-endian
const MAX_TEXTURE_DIM = 1024;

function isPowerOfTwo(n) {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Parse a GLB v2 binary header and embedded JSON chunk without stripping
 * unregistered extensions.
 */
export function parseGlbHeader(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.byteLength < 20) {
    return { valid: false, error: `GLB too small (${buf.byteLength} bytes)` };
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  const jsonChunkLength = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);

  if (magic !== GLB_MAGIC) {
    return { valid: false, error: `Invalid GLB magic: 0x${magic.toString(16)}` };
  }
  if (version !== 2) {
    return { valid: false, error: `Unsupported GLB version: ${version}` };
  }
  if (length !== buf.byteLength) {
    return { valid: false, error: `GLB header length mismatch (${length} vs ${buf.byteLength})` };
  }
  if (jsonChunkType !== GLB_JSON_CHUNK_TYPE || 20 + jsonChunkLength > buf.byteLength) {
    return { valid: false, error: 'Invalid or truncated GLB JSON chunk' };
  }

  let json;
  try {
    json = JSON.parse(buf.subarray(20, 20 + jsonChunkLength).toString('utf8'));
  } catch (err) {
    return { valid: false, error: `Failed to parse GLB JSON chunk: ${err.message}` };
  }

  return {
    valid: true,
    version,
    byteLength: buf.byteLength,
    jsonChunkLength,
    generator: json.asset?.generator ?? null,
    gltfVersion: json.asset?.version ?? null,
    extensionsUsed: json.extensionsUsed ?? [],
    extensionsRequired: json.extensionsRequired ?? [],
    animationCount: json.animations?.length ?? 0,
    skinCount: json.skins?.length ?? 0,
    meshCount: json.meshes?.length ?? 0,
    materialCount: json.materials?.length ?? 0,
    textureCount: json.textures?.length ?? 0,
    imageCount: json.images?.length ?? 0,
  };
}

/**
 * Parse a RIFF/WEBP image header (VP8X, VP8, VP8L) directly from bytes.
 */
export function parseWebpHeader(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.byteLength < 16) {
    return { valid: false, error: `WebP too small (${buf.byteLength} bytes)` };
  }
  const riff = buf.subarray(0, 4).toString('ascii');
  const fileSizeField = buf.readUInt32LE(4);
  const webp = buf.subarray(8, 12).toString('ascii');
  if (riff !== 'RIFF' || webp !== 'WEBP') {
    return { valid: false, error: `Invalid WebP signature (${riff}/${webp})` };
  }

  const chunk = buf.subarray(12, 16).toString('ascii');
  let width = null;
  let height = null;
  let hasAlpha = false;

  if (chunk === 'VP8X' && buf.byteLength >= 30) {
    const flags = buf[20];
    hasAlpha = Boolean(flags & 0x10);
    width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
  } else if (chunk === 'VP8 ' && buf.byteLength >= 30) {
    if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    }
  } else if (chunk === 'VP8L' && buf.byteLength >= 25) {
    if (buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      width = 1 + (bits & 0x3fff);
      height = 1 + ((bits >> 14) & 0x3fff);
      hasAlpha = Boolean((bits >> 28) & 1);
    }
  }

  if (!width || !height) {
    return { valid: false, error: `Unable to decode dimensions from WebP chunk "${chunk}"` };
  }

  return {
    valid: true,
    chunk,
    riffDeclaredBytes: fileSizeField + 8,
    byteLength: buf.byteLength,
    width,
    height,
    hasAlpha,
    isPowerOfTwo: isPowerOfTwo(width) && isPowerOfTwo(height),
    estimatedGpuBytes: estimateGpuTextureBytes(width, height),
  };
}

/**
 * Estimate uncompressed RGBA8 GPU memory including a full mipmap chain.
 */
export function estimateGpuTextureBytes(width, height) {
  return Math.ceil(width * height * 4 * (4 / 3));
}

/**
 * Verify that meshoptimizer WASM modules initialize and report runtime support.
 */
export async function checkMeshoptReadiness() {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  return {
    encoderReady: true,
    encoderSupported: Boolean(MeshoptEncoder.supported),
    simplifierReady: true,
    simplifierSupported: Boolean(MeshoptSimplifier.supported),
  };
}

/**
 * Validate vertex skinning indices/weights on a primitive (if skinned).
 */
export function validateSkinningWeights(prim, jointCount) {
  const jointsAttr = prim.getAttribute('JOINTS_0');
  const weightsAttr = prim.getAttribute('WEIGHTS_0');
  if (!jointsAttr || !weightsAttr) {
    return { present: false, valid: false, reason: 'Missing JOINTS_0 or WEIGHTS_0 attribute' };
  }
  const jArr = jointsAttr.getArray();
  const wArr = weightsAttr.getArray();
  const vCount = jointsAttr.getCount();
  if (weightsAttr.getCount() !== vCount) {
    return { present: true, valid: false, reason: 'JOINTS_0 / WEIGHTS_0 vertex count mismatch' };
  }

  let outOfRangeJoints = 0;
  let badWeightSums = 0;
  let minWeightSum = Number.POSITIVE_INFINITY;
  let maxWeightSum = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < vCount; i++) {
    const base = i * 4;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const j = jArr[base + k];
      const w = wArr[base + k];
      if (jointCount > 0 && w > 0 && (j < 0 || j >= jointCount)) {
        outOfRangeJoints++;
      }
      sum += w;
    }
    if (sum < minWeightSum) minWeightSum = sum;
    if (sum > maxWeightSum) maxWeightSum = sum;
    if (Math.abs(sum - 1) > 0.02) {
      badWeightSums++;
    }
  }

  return {
    present: true,
    valid: outOfRangeJoints === 0 && badWeightSums === 0,
    vertexCount: vCount,
    outOfRangeJoints,
    badWeightSums,
    minWeightSum: Number.isFinite(minWeightSum) ? round(minWeightSum, 4) : null,
    maxWeightSum: Number.isFinite(maxWeightSum) ? round(maxWeightSum, 4) : null,
  };
}

/**
 * Collect comprehensive geometry, skin, bone, material, texture, and animation
 * metrics from a @gltf-transform/core Document.
 */
export function collectDocumentStats(doc) {
  const root = doc.getRoot();
  const meshes = root.listMeshes();
  const skins = root.listSkins();
  const animations = root.listAnimations();
  const materials = root.listMaterials();
  const textures = root.listTextures();
  const nodes = root.listNodes();

  let vertices = 0;
  let triangles = 0;
  let primitives = 0;
  let indexedPrimitives = 0;
  const attributeSet = new Set();

  for (const mesh of meshes) {
    for (const prim of mesh.listPrimitives()) {
      primitives++;
      const pos = prim.getAttribute('POSITION');
      const vCount = pos ? pos.getCount() : 0;
      vertices += vCount;
      for (const semantic of prim.listSemantics()) {
        attributeSet.add(semantic);
      }
      const indices = prim.getIndices();
      if (indices) {
        indexedPrimitives++;
        triangles += Math.floor(indices.getCount() / 3);
      } else {
        triangles += Math.floor(vCount / 3);
      }
    }
  }

  const skinDetails = skins.map((skin) => ({
    name: skin.getName() || '(unnamed)',
    jointCount: skin.listJoints().length,
    jointNames: skin.listJoints().map((j) => j.getName() || '(unnamed)'),
  }));
  const totalBones = skinDetails.reduce((sum, s) => sum + s.jointCount, 0);

  const animationDetails = animations.map((anim) => ({
    name: anim.getName() || '(unnamed)',
    channels: anim.listChannels().length,
    samplers: anim.listSamplers().length,
  }));

  const textureDetails = textures.map((tex) => {
    const img = tex.getImage();
    const size = tex.getSize();
    return {
      name: tex.getName() || '(unnamed)',
      mimeType: tex.getMimeType() || 'unknown',
      width: size ? size[0] : null,
      height: size ? size[1] : null,
      bytes: img ? img.byteLength : 0,
    };
  });

  const scene = root.getDefaultScene();
  const rawBounds = scene ? getBounds(scene) : null;
  const bounds = rawBounds
    ? {
        min: rawBounds.min.map((v) => round(v, 4)),
        max: rawBounds.max.map((v) => round(v, 4)),
        size: rawBounds.max.map((v, i) => round(v - rawBounds.min[i], 4)),
      }
    : null;

  const firstPrim = meshes[0]?.listPrimitives()[0] ?? null;
  const firstSkinJoints = skinDetails[0]?.jointCount ?? 0;
  const skinningCheck =
    firstPrim && firstSkinJoints > 0 ? validateSkinningWeights(firstPrim, firstSkinJoints) : null;

  return {
    nodes: nodes.length,
    meshes: meshes.length,
    primitives,
    indexedPrimitives,
    vertices,
    triangles,
    attributes: Array.from(attributeSet).sort(),
    materials: materials.map((m) => m.getName() || '(unnamed)'),
    materialCount: materials.length,
    textures: textureDetails,
    textureCount: textures.length,
    textureBytes: textureDetails.reduce((sum, t) => sum + t.bytes, 0),
    skins: skinDetails,
    skinCount: skins.length,
    totalBones,
    animations: animationDetails,
    animationCount: animations.length,
    animationMode: animations.length > 0 ? 'embedded-clips' : totalBones > 0 ? 'procedural-rig' : 'static',
    bounds,
    skinningCheck,
    extensionsUsed: root.listExtensionsUsed().map((e) => e.extensionName),
  };
}

/**
 * Verify that lossless optimization preserved identical skeleton, joint names,
 * animations, and geometry counts.
 */
export function compareSkeletonAndAnimations(before, after) {
  const issues = [];
  if (before.skinCount !== after.skinCount) {
    issues.push(`skinCount changed: ${before.skinCount} -> ${after.skinCount}`);
  }
  if (before.totalBones !== after.totalBones) {
    issues.push(`totalBones changed: ${before.totalBones} -> ${after.totalBones}`);
  }
  for (let i = 0; i < Math.min(before.skins.length, after.skins.length); i++) {
    const bNames = before.skins[i].jointNames;
    const aNames = after.skins[i].jointNames;
    if (bNames.length !== aNames.length || bNames.some((n, idx) => n !== aNames[idx])) {
      issues.push(`skin[${i}] jointNames changed`);
    }
  }
  if (before.animationCount !== after.animationCount) {
    issues.push(`animationCount changed: ${before.animationCount} -> ${after.animationCount}`);
  }
  for (let i = 0; i < Math.min(before.animations.length, after.animations.length); i++) {
    const b = before.animations[i];
    const a = after.animations[i];
    if (b.name !== a.name || b.channels !== a.channels || b.samplers !== a.samplers) {
      issues.push(`animation[${i}] metadata changed`);
    }
  }
  if (before.vertices !== after.vertices) {
    issues.push(`vertices changed: ${before.vertices} -> ${after.vertices}`);
  }
  if (before.triangles !== after.triangles) {
    issues.push(`triangles changed: ${before.triangles} -> ${after.triangles}`);
  }
  return {
    identical: issues.length === 0,
    issues,
  };
}

/**
 * Dry-run meshoptimizer buffer compression & LOD simplification probe in memory.
 */
export async function estimateMeshoptPotential(doc, targetRatio = 0.5) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const root = doc.getRoot();
  let rawPositionBytes = 0;
  let encodedPositionBytes = 0;
  let rawIndexBytes = 0;
  let encodedIndexBytes = 0;
  let sourceTriangles = 0;
  let simplifiedTriangles = 0;
  let maxSimplifyError = 0;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!pos) continue;

      const posArr = pos.getArray();
      const posBytes = new Uint8Array(posArr.buffer, posArr.byteOffset, posArr.byteLength);
      rawPositionBytes += posBytes.byteLength;
      const encPos = MeshoptEncoder.encodeVertexBuffer(posBytes, pos.getCount(), pos.getElementSize() * 4);
      encodedPositionBytes += encPos.byteLength;

      if (idx) {
        const rawIdxArr = idx.getArray();
        rawIndexBytes += rawIdxArr.byteLength;
        const idxU32 = rawIdxArr instanceof Uint32Array ? rawIdxArr : new Uint32Array(rawIdxArr);
        const encIdx = MeshoptEncoder.encodeIndexBuffer(
          new Uint8Array(idxU32.buffer, idxU32.byteOffset, idxU32.byteLength),
          idxU32.length,
          4,
        );
        encodedIndexBytes += encIdx.byteLength;

        const triCount = Math.floor(idxU32.length / 3);
        const targetIndexCount = Math.max(3, Math.floor(triCount * targetRatio) * 3);
        const [simpIdx, simpErr] = MeshoptSimplifier.simplify(
          idxU32,
          posArr,
          pos.getElementSize(),
          targetIndexCount,
          0.02,
        );
        sourceTriangles += triCount;
        simplifiedTriangles += Math.floor(simpIdx.length / 3);
        if (simpErr > maxSimplifyError) maxSimplifyError = simpErr;
      }
    }
  }

  return {
    rawPositionBytes,
    encodedPositionBytes,
    positionSavingsPct:
      rawPositionBytes > 0 ? round(((rawPositionBytes - encodedPositionBytes) / rawPositionBytes) * 100, 1) : 0,
    rawIndexBytes,
    encodedIndexBytes,
    indexSavingsPct:
      rawIndexBytes > 0 ? round(((rawIndexBytes - encodedIndexBytes) / rawIndexBytes) * 100, 1) : 0,
    sourceTriangles,
    lodProbeTargetRatio: targetRatio,
    lodProbeTriangles: simplifiedTriangles,
    lodProbeError: round(maxSimplifyError, 5),
  };
}

/**
 * Inspect and run lossless dedup/prune in memory on a single GLB model.
 * Only writes to disk when opts.write === true AND all safety gates pass.
 */
export async function analyzeGlbModel(modelPath, options = {}) {
  const { write = false, allowDropOptionalExt = false, checkMeshopt = true } = options;
  const rawBytesBuf = fs.readFileSync(modelPath);
  const headerBefore = parseGlbHeader(rawBytesBuf);
  if (!headerBefore.valid) {
    return {
      file: path.basename(modelPath),
      path: modelPath,
      valid: false,
      error: headerBefore.error,
    };
  }

  const io = new NodeIO();
  const doc = await io.readBinary(new Uint8Array(rawBytesBuf));
  const statsBefore = collectDocumentStats(doc);
  const reserializedBefore = await io.writeBinary(doc);

  const meshoptEstimate = checkMeshopt ? await estimateMeshoptPotential(doc) : null;

  await doc.transform(dedup(), prune({ keepAttributes: true, keepIndices: true, keepLeaves: true }));
  const statsAfter = collectDocumentStats(doc);
  const reserializedAfter = await io.writeBinary(doc);
  const headerAfter = parseGlbHeader(Buffer.from(reserializedAfter));

  const integrity = compareSkeletonAndAnimations(statsBefore, statsAfter);
  const droppedOptionalExtensions = headerBefore.extensionsUsed.filter(
    (ext) => !(headerAfter.extensionsUsed ?? []).includes(ext),
  );

  const rawBytes = rawBytesBuf.byteLength;
  const beforeBinaryBytes = reserializedBefore.byteLength;
  const afterBinaryBytes = reserializedAfter.byteLength;
  const dedupPruneSavingsBytes = beforeBinaryBytes - afterBinaryBytes;

  let written = false;
  let writeSkippedReason = 'dry-run (pass --write to opt in)';
  if (write) {
    if (!integrity.identical) {
      writeSkippedReason = `integrity mismatch: ${integrity.issues.join('; ')}`;
    } else if (droppedOptionalExtensions.length > 0 && !allowDropOptionalExt) {
      writeSkippedReason = `would drop unregistered optional extensions: ${droppedOptionalExtensions.join(', ')}`;
    } else if (afterBinaryBytes >= rawBytes) {
      writeSkippedReason = `no byte savings (${afterBinaryBytes} >= ${rawBytes})`;
    } else {
      fs.writeFileSync(modelPath, Buffer.from(reserializedAfter));
      written = true;
      writeSkippedReason = null;
    }
  }

  return {
    file: path.basename(modelPath),
    path: modelPath,
    valid: true,
    generator: headerBefore.generator,
    gltfVersion: headerBefore.gltfVersion,
    extensionsUsed: headerBefore.extensionsUsed,
    extensionsRequired: headerBefore.extensionsRequired,
    droppedOptionalExtensions,
    bytes: {
      raw: rawBytes,
      reserializedBefore: beforeBinaryBytes,
      reserializedAfter: afterBinaryBytes,
      dedupPruneSavings: dedupPruneSavingsBytes,
    },
    stats: statsBefore,
    dedupPruneIntegrity: integrity,
    meshoptEstimate,
    written,
    writeSkippedReason,
  };
}

/**
 * Inspect all *.webp PBR maps in the mapsynth textures directory.
 */
export function inspectWebpTextures(texturesDir = DEFAULT_TEXTURES_DIR) {
  if (!fs.existsSync(texturesDir)) {
    return {
      directory: texturesDir,
      exists: false,
      count: 0,
      totalDiskBytes: 0,
      totalEstimatedGpuBytes: 0,
      issues: [`Missing textures directory: ${texturesDir}`],
      groups: {},
      textures: [],
    };
  }

  const files = fs
    .readdirSync(texturesDir)
    .filter((f) => f.toLowerCase().endsWith('.webp'))
    .sort();

  const textures = [];
  const groups = {};
  const issues = [];
  let totalDiskBytes = 0;
  let totalEstimatedGpuBytes = 0;

  for (const file of files) {
    const fullPath = path.join(texturesDir, file);
    const buf = fs.readFileSync(fullPath);
    const parsed = parseWebpHeader(buf);
    const match = /^([a-z0-9]+)_(diff|nor|rough|ao|metal)\.webp$/i.exec(file);
    const materialGroup = match ? match[1].toLowerCase() : 'other';
    const mapType = match ? match[2].toLowerCase() : 'unknown';

    if (!parsed.valid) {
      issues.push(`${file}: ${parsed.error}`);
      textures.push({ file, materialGroup, mapType, valid: false, error: parsed.error, byteLength: buf.byteLength });
      continue;
    }

    if (!parsed.isPowerOfTwo) {
      issues.push(`${file}: non-POT dimensions ${parsed.width}x${parsed.height}`);
    }
    if (parsed.width > MAX_TEXTURE_DIM || parsed.height > MAX_TEXTURE_DIM) {
      issues.push(`${file}: exceeds ${MAX_TEXTURE_DIM}px budget (${parsed.width}x${parsed.height})`);
    }

    totalDiskBytes += parsed.byteLength;
    totalEstimatedGpuBytes += parsed.estimatedGpuBytes;
    if (!groups[materialGroup]) groups[materialGroup] = [];
    groups[materialGroup].push(mapType);

    textures.push({
      file,
      materialGroup,
      mapType,
      valid: true,
      chunk: parsed.chunk,
      width: parsed.width,
      height: parsed.height,
      hasAlpha: parsed.hasAlpha,
      isPowerOfTwo: parsed.isPowerOfTwo,
      byteLength: parsed.byteLength,
      estimatedGpuBytes: parsed.estimatedGpuBytes,
    });
  }

  return {
    directory: texturesDir,
    exists: true,
    count: textures.length,
    totalDiskBytes,
    totalEstimatedGpuBytes,
    issues,
    groups,
    textures,
  };
}

/**
 * Run the full 3D asset pipeline report across GLB models and WebP PBR textures.
 */
export async function auditAssetPipeline(options = {}) {
  const modelsDir = options.modelsDir ?? DEFAULT_MODELS_DIR;
  const texturesDir = options.texturesDir ?? DEFAULT_TEXTURES_DIR;
  const meshopt = await checkMeshoptReadiness();

  const modelFiles = fs.existsSync(modelsDir)
    ? fs
        .readdirSync(modelsDir)
        .filter((f) => f.toLowerCase().endsWith('.glb'))
        .sort()
    : [];

  const models = [];
  for (const file of modelFiles) {
    models.push(
      await analyzeGlbModel(path.join(modelsDir, file), {
        write: options.write ?? false,
        allowDropOptionalExt: options.allowDropOptionalExt ?? false,
        checkMeshopt: options.checkMeshopt ?? true,
      }),
    );
  }

  const textures = inspectWebpTextures(texturesDir);
  const totalModelBytes = models.reduce((sum, m) => sum + (m.bytes?.raw ?? 0), 0);
  const totalTriangles = models.reduce((sum, m) => sum + (m.stats?.triangles ?? 0), 0);
  const totalVertices = models.reduce((sum, m) => sum + (m.stats?.vertices ?? 0), 0);

  return {
    generatedAt: new Date().toISOString(),
    meshopt,
    summary: {
      modelCount: models.length,
      totalModelBytes,
      totalVertices,
      totalTriangles,
      textureCount: textures.count,
      totalTextureDiskBytes: textures.totalDiskBytes,
      totalTextureGpuBytesEst: textures.totalEstimatedGpuBytes,
      invalidModelCount: models.filter((m) => !m.valid).length,
      textureIssueCount: textures.issues.length,
    },
    models,
    textures,
  };
}

function fmtKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fmtMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Format an audit report as concise terminal text.
 */
export function formatReport(report) {
  const lines = [];
  lines.push('=== Real Sano Walk — 3D Asset Pipeline Report ===');
  lines.push(
    `meshoptimizer: encoder=${report.meshopt.encoderReady}/${report.meshopt.encoderSupported ? 'ok' : 'unsupported'}, ` +
      `simplifier=${report.meshopt.simplifierReady}/${report.meshopt.simplifierSupported ? 'ok' : 'unsupported'}`,
  );
  lines.push('');
  lines.push(`GLB Models (${report.models.length}, total ${fmtKb(report.summary.totalModelBytes)}):`);
  for (const m of report.models) {
    if (!m.valid) {
      lines.push(`  [ERROR] ${m.file}: ${m.error}`);
      continue;
    }
    const s = m.stats;
    lines.push(
      `  - ${m.file}: ${fmtKb(m.bytes.raw)} | ${s.vertices} verts | ${s.triangles} tris | ` +
        `${s.totalBones} bones (${s.skinCount} skin) | ${s.animationCount} anims (${s.animationMode}) | ` +
        `${s.textureCount} embedded tex`,
    );
    lines.push(
      `    attrs=[${s.attributes.join(', ')}] mats=[${s.materials.join(', ')}] ` +
        `ext=[${m.extensionsUsed.join(', ') || 'none'}]`,
    );
    if (s.bounds) {
      lines.push(
        `    bounds size: ${s.bounds.size[0]} x ${s.bounds.size[1]} x ${s.bounds.size[2]} m ` +
          `(minY=${s.bounds.min[1]}m)`,
      );
    }
    if (s.skinningCheck) {
      lines.push(
        `    skinning: valid=${s.skinningCheck.valid} ` +
          `(weightSum ${s.skinningCheck.minWeightSum}..${s.skinningCheck.maxWeightSum}, ` +
          `outOfRange=${s.skinningCheck.outOfRangeJoints})`,
      );
    }
    lines.push(
      `    dedup+prune (in-memory): saved ${m.bytes.dedupPruneSavings} B | ` +
        `integrity=${m.dedupPruneIntegrity.identical} | written=${m.written}` +
        (m.writeSkippedReason ? ` (${m.writeSkippedReason})` : ''),
    );
    if (m.droppedOptionalExtensions.length > 0) {
      lines.push(
        `    note: unregistered optional extensions preserved on disk: ${m.droppedOptionalExtensions.join(', ')}`,
      );
    }
    if (m.meshoptEstimate) {
      const me = m.meshoptEstimate;
      lines.push(
        `    meshopt dry-run: POS ${fmtKb(me.rawPositionBytes)} -> ${fmtKb(me.encodedPositionBytes)} (-${me.positionSavingsPct}%), ` +
          `IDX ${fmtKb(me.rawIndexBytes)} -> ${fmtKb(me.encodedIndexBytes)} (-${me.indexSavingsPct}%), ` +
          `LOD50% ${me.sourceTriangles} -> ${me.lodProbeTriangles} tris (err=${me.lodProbeError})`,
      );
    }
  }

  lines.push('');
  lines.push(
    `MapSynth WebP PBR Textures (${report.textures.count}, disk ${fmtKb(report.textures.totalDiskBytes)}, ` +
      `est GPU RGBA8+mips ${fmtMb(report.textures.totalEstimatedGpuBytes)}):`,
  );
  for (const t of report.textures.textures) {
    if (!t.valid) {
      lines.push(`  [ERROR] ${t.file}: ${t.error}`);
      continue;
    }
    lines.push(
      `  - ${t.file.padEnd(20)} ${String(t.width + 'x' + t.height).padEnd(9)} ${t.chunk.padEnd(5)} ` +
        `alpha=${String(t.hasAlpha).padEnd(5)} POT=${t.isPowerOfTwo} ${fmtKb(t.byteLength).padStart(7)} ` +
        `(GPU~${fmtKb(t.estimatedGpuBytes)})`,
    );
  }
  if (report.textures.issues.length > 0) {
    lines.push('  Texture issues:');
    for (const issue of report.textures.issues) {
      lines.push(`    - ${issue}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const write = args.includes('--write');
  const allowDropOptionalExt = args.includes('--allow-drop-optional-ext');
  const skipMeshopt = args.includes('--no-meshopt');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

  const report = await auditAssetPipeline({
    write,
    allowDropOptionalExt,
    checkMeshopt: !skipMeshopt,
  });

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), JSON.stringify(report, null, 2) + '\n');
  }

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatReport(report));
  }

  if (report.summary.invalidModelCount > 0 || report.summary.textureIssueCount > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error('[optimize_glb_assets] Failed:', err);
    process.exit(1);
  });
}

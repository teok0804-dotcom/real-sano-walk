// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODELS_DIR,
  DEFAULT_TEXTURES_DIR,
  EXPECTED_MODELS,
  analyzeGlbModel,
  auditAssetPipeline,
  checkMeshoptReadiness,
  collectDocumentStats,
  inspectWebpTextures,
  parseGlbHeader,
  parseWebpHeader,
} from '../scripts/assets/optimize_glb_assets.mjs';

const REQUIRED_HUMANOID_JOINTS = [
  'hips',
  'spine_1',
  'spine_2',
  'spine_3',
  'neck',
  'head',
  'right_shoulder',
  'right_arm',
  'right_elbow',
  'right_hand',
  'left_shoulder',
  'left_arm',
  'left_elbow',
  'left_hand',
  'right_leg',
  'right_knee',
  'right_foot',
  'left_leg',
  'left_knee',
  'left_foot',
];

const EXPECTED_WEBP_TEXTURES = [
  'asphalt_diff.webp',
  'asphalt_nor.webp',
  'asphalt_rough.webp',
  'bark_diff.webp',
  'bark_nor.webp',
  'facade_diff.webp',
  'facade_nor.webp',
  'facade_rough.webp',
  'grass_diff.webp',
  'grass_nor.webp',
  'paver_diff.webp',
  'paver_nor.webp',
  'paver_rough.webp',
  'twill_nor.webp',
];

describe('3D Asset Pipeline — GLB models', () => {
  it('contains all expected character GLB models on disk', () => {
    for (const model of EXPECTED_MODELS) {
      const fullPath = path.join(DEFAULT_MODELS_DIR, model);
      expect(fs.existsSync(fullPath), `${model} should exist`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size).toBeGreaterThan(10_000);
    }
  });

  it('validates GLB v2 binary headers for all shipped models', () => {
    const files = fs
      .readdirSync(DEFAULT_MODELS_DIR)
      .filter((f) => f.endsWith('.glb'))
      .sort();
    expect(files.length).toBeGreaterThanOrEqual(EXPECTED_MODELS.length);

    for (const file of files) {
      const buf = fs.readFileSync(path.join(DEFAULT_MODELS_DIR, file));
      const header = parseGlbHeader(buf);
      expect(header.valid, `${file}: ${header.error ?? ''}`).toBe(true);
      expect(header.version).toBe(2);
      expect(header.byteLength).toBe(buf.byteLength);
      expect(header.gltfVersion).toBe('2.0');
      expect(header.extensionsRequired).toEqual([]);
    }
  });

  it('parses every GLB cleanly via @gltf-transform/core NodeIO with valid skinned meshes and rigs', async () => {
    const io = new NodeIO();
    const jointLists = [];

    for (const file of EXPECTED_MODELS) {
      const fullPath = path.join(DEFAULT_MODELS_DIR, file);
      const raw = fs.readFileSync(fullPath);
      const doc = await io.readBinary(new Uint8Array(raw));
      const stats = collectDocumentStats(doc);

      expect(stats.meshes).toBeGreaterThanOrEqual(1);
      expect(stats.primitives).toBeGreaterThanOrEqual(1);
      expect(stats.indexedPrimitives).toBe(stats.primitives);
      expect(stats.vertices).toBeGreaterThan(500);
      expect(stats.triangles).toBeGreaterThan(500);
      expect(stats.attributes).toEqual(
        expect.arrayContaining(['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0']),
      );
      expect(stats.materialCount).toBeGreaterThanOrEqual(1);

      // Humanoid skinning & bone hierarchy
      expect(stats.skinCount).toBe(1);
      expect(stats.totalBones).toBe(REQUIRED_HUMANOID_JOINTS.length);
      expect(stats.skins[0].jointNames).toEqual(REQUIRED_HUMANOID_JOINTS);
      jointLists.push(stats.skins[0].jointNames);

      // Valid normalized skin weights and in-bounds joint indices
      expect(stats.skinningCheck?.present).toBe(true);
      expect(stats.skinningCheck?.valid).toBe(true);
      expect(stats.skinningCheck?.outOfRangeJoints).toBe(0);
      expect(stats.skinningCheck?.badWeightSums).toBe(0);

      // Valid bounding box at humanoid scale (~1.5m - 2.0m tall)
      expect(stats.bounds).not.toBeNull();
      const [width, height, depth] = stats.bounds.size;
      expect(Number.isFinite(height)).toBe(true);
      expect(width).toBeGreaterThan(0.2);
      expect(height).toBeGreaterThan(1.2);
      expect(height).toBeLessThan(2.2);
      expect(depth).toBeGreaterThan(0.1);

      // Animation contract: procedural rig (0 clips) OR valid embedded animation clips
      expect(stats.animationCount).toBeGreaterThanOrEqual(0);
      if (stats.animationCount === 0) {
        expect(stats.animationMode).toBe('procedural-rig');
      } else {
        for (const anim of stats.animations) {
          expect(anim.channels).toBeGreaterThan(0);
          expect(anim.samplers).toBeGreaterThan(0);
        }
      }
    }

    // Protagonist and pedestrian must share identical joint ordering for animation reuse
    expect(jointLists[0]).toEqual(jointLists[1]);
  });

  it('initializes meshoptimizer Encoder and Simplifier cleanly', async () => {
    const status = await checkMeshoptReadiness();
    expect(status.encoderReady).toBe(true);
    expect(status.encoderSupported).toBe(true);
    expect(status.simplifierReady).toBe(true);
    expect(status.simplifierSupported).toBe(true);
  });

  it('runs lossless dedup + prune without modifying skeleton, geometry counts, or disk files', async () => {
    for (const file of EXPECTED_MODELS) {
      const fullPath = path.join(DEFAULT_MODELS_DIR, file);
      const sizeBefore = fs.statSync(fullPath).size;
      const result = await analyzeGlbModel(fullPath, { write: false, checkMeshopt: true });
      const sizeAfter = fs.statSync(fullPath).size;

      expect(result.valid).toBe(true);
      expect(result.written).toBe(false);
      expect(sizeAfter).toBe(sizeBefore);
      expect(result.dedupPruneIntegrity.identical).toBe(true);
      expect(result.dedupPruneIntegrity.issues).toEqual([]);
      expect(result.meshoptEstimate).not.toBeNull();
      expect(result.meshoptEstimate.encodedPositionBytes).toBeLessThan(
        result.meshoptEstimate.rawPositionBytes,
      );
      expect(result.meshoptEstimate.lodProbeTriangles).toBeGreaterThan(0);
      expect(result.meshoptEstimate.lodProbeTriangles).toBeLessThan(result.meshoptEstimate.sourceTriangles);
    }
  });
});

describe('3D Asset Pipeline — MapSynth WebP PBR textures', () => {
  it('contains all expected MapSynth PBR WebP files', () => {
    expect(fs.existsSync(DEFAULT_TEXTURES_DIR)).toBe(true);
    const present = fs
      .readdirSync(DEFAULT_TEXTURES_DIR)
      .filter((f) => f.endsWith('.webp'))
      .sort();
    expect(present).toEqual(EXPECTED_WEBP_TEXTURES);
  });

  it('validates every WebP header as power-of-two within texture budget', () => {
    const report = inspectWebpTextures(DEFAULT_TEXTURES_DIR);
    expect(report.exists).toBe(true);
    expect(report.count).toBe(EXPECTED_WEBP_TEXTURES.length);
    expect(report.issues).toEqual([]);

    for (const tex of report.textures) {
      expect(tex.valid, `${tex.file}: ${tex.error ?? ''}`).toBe(true);
      expect(tex.width).toBeGreaterThanOrEqual(64);
      expect(tex.height).toBeGreaterThanOrEqual(64);
      expect(tex.width).toBeLessThanOrEqual(1024);
      expect(tex.height).toBeLessThanOrEqual(1024);
      expect(tex.isPowerOfTwo).toBe(true);
      expect(tex.hasAlpha).toBe(false);
      expect(tex.byteLength).toBeGreaterThan(1000);
      expect(tex.estimatedGpuBytes).toBeGreaterThan(tex.byteLength);
    }
  });

  it('rejects corrupt buffers gracefully in GLB and WebP parsers', () => {
    expect(parseGlbHeader(Buffer.from('not-a-glb')).valid).toBe(false);
    expect(parseWebpHeader(Buffer.from('not-a-webp')).valid).toBe(false);
  });

  it('produces a complete end-to-end audit report with zero errors', async () => {
    const report = await auditAssetPipeline({ write: false, checkMeshopt: true });
    expect(report.summary.modelCount).toBe(EXPECTED_MODELS.length);
    expect(report.summary.invalidModelCount).toBe(0);
    expect(report.summary.textureCount).toBe(EXPECTED_WEBP_TEXTURES.length);
    expect(report.summary.textureIssueCount).toBe(0);
    expect(report.summary.totalTriangles).toBeGreaterThan(10_000);
    expect(report.textures.groups).toMatchObject({
      asphalt: expect.arrayContaining(['diff', 'nor', 'rough']),
      bark: expect.arrayContaining(['diff', 'nor']),
      facade: expect.arrayContaining(['diff', 'nor', 'rough']),
      grass: expect.arrayContaining(['diff', 'nor']),
      paver: expect.arrayContaining(['diff', 'nor', 'rough']),
      twill: expect.arrayContaining(['nor']),
    });
  });
});

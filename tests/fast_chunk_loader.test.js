import fs from 'node:fs';
import path from 'node:path';
import { zlibSync } from 'fflate';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FastChunkLoader,
  cityEvents,
  collectSharedResources,
  compressJsonGzip,
  compressJsonGzipAsync,
  createCityEventBus,
  createCityTelemetryStores,
  createSharedResourceRegistry,
  decodeChunkBuffer,
  decodeChunkBufferAsync,
  decompressJsonGzip,
  decompressJsonGzipAsync,
  disposeObject3DDeep,
  fetchChunkJson,
  isGzipBuffer,
  isSharedResource,
  isZlibBuffer,
  resetTelemetry,
} from '../src/engine/fastChunkLoader.js';

beforeEach(() => {
  cityEvents.clear();
  resetTelemetry();
});

describe('fflate gzip compression & binary chunk decode', () => {
  it('round-trips JSON with Japanese UTF-8 Sano district & POI names synchronously', () => {
    const payload = {
      chunkKey: '0_0',
      district: '若松町 · 駅前通り',
      buildings: [
        {
          id: 1,
          name: '佐野市役所',
          h: 28.5,
          coords: [
            [0, 0],
            [10, 0],
            [10, 10],
          ],
        },
        { id: 2, name: '佐野厄除け大師', h: 16.2, tags: ['temple', '参道'] },
        { id: 3, name: 'いもフライ本舗', h: 7.4 },
      ],
    };

    const compressed = compressJsonGzip(payload, { level: 6 });
    expect(compressed).toBeInstanceOf(Uint8Array);
    expect(isGzipBuffer(compressed)).toBe(true);
    expect(isZlibBuffer(compressed)).toBe(false);

    const decoded = decompressJsonGzip(compressed, { fatalUtf8: true });
    expect(decoded).toEqual(payload);

    // Also accepts ArrayBuffer and sub-view slices cleanly
    const bufDecoded = decodeChunkBuffer(compressed.buffer);
    expect(bufDecoded.compressed).toBe(true);
    expect(bufDecoded.format).toBe('gzip');
    expect(bufDecoded.byteLength).toBe(compressed.byteLength);
    expect(bufDecoded.decompressedBytes).toBeGreaterThan(0);
    expect(bufDecoded.data).toEqual(payload);
  });

  it('round-trips JSON asynchronously via fflate and supports native stream fallback', async () => {
    const payload = {
      chunkKey: '-1_1',
      district: '朝日町 · 例幣使街道',
      items: Array.from({ length: 40 }, (_, i) => ({ id: i, label: `町家_${i}` })),
    };

    const compressed = await compressJsonGzipAsync(payload);
    expect(isGzipBuffer(compressed)).toBe(true);
    expect(compressed.byteLength).toBeLessThan(JSON.stringify(payload).length);

    const fflateRes = await decompressJsonGzipAsync(compressed, { preferNativeStream: false });
    expect(fflateRes.method).toBe('fflate');
    expect(fflateRes.data).toEqual(payload);

    const autoRes = await decodeChunkBufferAsync(compressed, { preferNativeStream: true });
    expect(autoRes.compressed).toBe(true);
    expect(autoRes.format).toBe('gzip');
    expect(['native-stream', 'fflate']).toContain(autoRes.method);
    expect(autoRes.data).toEqual(payload);
  });

  it('decodes zlib-compressed buffers and plain UTF-8 JSON buffers accurately', () => {
    const payload = { ok: true, name: '佐野駅南口' };
    const utf8 = new TextEncoder().encode(JSON.stringify(payload));
    const zlibBytes = zlibSync(utf8);

    expect(isZlibBuffer(zlibBytes)).toBe(true);
    expect(isGzipBuffer(zlibBytes)).toBe(false);

    const zlibDecoded = decodeChunkBuffer(zlibBytes);
    expect(zlibDecoded.compressed).toBe(true);
    expect(zlibDecoded.format).toBe('zlib');
    expect(zlibDecoded.data).toEqual(payload);

    const plainDecoded = decodeChunkBuffer(utf8);
    expect(plainDecoded.compressed).toBe(false);
    expect(plainDecoded.format).toBe('json');
    expect(plainDecoded.data).toEqual(payload);

    const strDecoded = decodeChunkBuffer(JSON.stringify(payload));
    expect(strDecoded.compressed).toBe(false);
    expect(strDecoded.format).toBe('json');
    expect(strDecoded.data).toEqual(payload);
  });

  it('wraps corrupt gzip buffers with a chained Error cause', () => {
    const bad = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff, 0x00]);
    try {
      decompressJsonGzip(bad);
      expect.fail('Expected corrupt gzip buffer to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect(err.message).toContain('Failed to decompress gzip JSON payload');
      expect(err.cause).toBeDefined();
    }
  });

  it('round-trips a real Sano chunk from public/data/chunks_core.json with high compression ratio', () => {
    const corePath = path.resolve(process.cwd(), 'public/data/chunks_core.json');
    if (!fs.existsSync(corePath)) return;

    const raw = JSON.parse(fs.readFileSync(corePath, 'utf8'));
    const firstKey = Object.keys(raw)[0];
    expect(firstKey).toBeDefined();

    const sample = { [firstKey]: raw[firstKey] };
    const rawBytes = new TextEncoder().encode(JSON.stringify(sample)).byteLength;
    const gz = compressJsonGzip(sample, { level: 6 });

    expect(gz.byteLength).toBeLessThan(rawBytes);
    expect(decompressJsonGzip(gz)).toEqual(sample);
  });
});

describe('fetchChunkJson', () => {
  it('fetches gzip binary responses, passes priority option, and falls back on 404', async () => {
    const payload = { '0_0': { buildings: [{ id: 1 }] } };
    const gzBytes = compressJsonGzip(payload);
    const seenCalls = [];

    const mockFetch = vi.fn(async (url, init) => {
      seenCalls.push({ url, init });
      if (url.endsWith('.json.gz')) {
        return {
          ok: false,
          status: 404,
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => gzBytes.slice().buffer,
      };
    });

    const res = await fetchChunkJson('data/chunks_rest.json.gz', {
      fallbackUrl: 'data/chunks_rest.json',
      priority: 'low',
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(seenCalls[0].init.priority).toBe('low');
    expect(seenCalls[1].url).toBe('data/chunks_rest.json');
    expect(res.url).toBe('data/chunks_rest.json');
    expect(res.compressed).toBe(true);
    expect(res.data).toEqual(payload);
  });
});

describe('mitt city streaming & district-change events', () => {
  it('emits typed events and clears listeners cleanly', () => {
    const bus = createCityEventBus();
    const received = [];
    const onDistrict = (evt) => received.push({ type: 'district', evt });
    const onLoaded = (evt) => received.push({ type: 'loaded', evt });

    bus.on('district:change', onDistrict);
    bus.on('chunk:loaded', onLoaded);

    bus.emit('district:change', {
      previousDistrict: '若松町',
      district: '万町',
      chunkKey: '-1_0',
      timestamp: 100,
    });
    bus.emit('chunk:loaded', {
      key: '-1_0',
      byteLength: 1024,
      decompressedBytes: 4096,
      compressed: true,
      decodeMs: 1.5,
      timestamp: 101,
    });

    expect(received).toHaveLength(2);
    expect(received[0].evt.district).toBe('万町');
    expect(received[1].evt.compressed).toBe(true);

    bus.clear();
    bus.emit('district:change', {
      previousDistrict: '万町',
      district: '高砂町',
      timestamp: 102,
    });
    expect(received).toHaveLength(2);
  });
});

describe('nanostores reactive telemetry state', () => {
  it('updates loaded chunks, draw calls, active district, FPS, and GPU tier reactively', () => {
    const bus = createCityEventBus();
    const stores = createCityTelemetryStores({ events: bus, initialDistrict: '佐野駅前' });

    const districtEvents = [];
    const telemetryEvents = [];
    const loadedSnapshots = [];
    const countSnapshots = [];

    bus.on('district:change', (e) => districtEvents.push(e));
    bus.on('telemetry:update', (e) => telemetryEvents.push(e));

    const unsubChunks = stores.$loadedChunks.subscribe((keys) => loadedSnapshots.push(keys));
    const unsubCount = stores.$loadedChunkCount.subscribe((c) => countSnapshots.push(c));

    stores.registerLoadedChunk('0_1');
    stores.registerLoadedChunk('0_0');
    stores.registerLoadedChunk('0_0'); // duplicate ignored

    expect(stores.$loadedChunks.get()).toEqual(['0_0', '0_1']);
    expect(stores.$loadedChunkCount.get()).toBe(2);
    expect(stores.$telemetry.get().loadedChunks).toBe(2);

    stores.setQueuedChunkCount(5);
    expect(stores.$queuedChunkCount.get()).toBe(5);

    expect(stores.setActiveDistrict('佐野駅前')).toBe(false); // no-op
    expect(stores.setActiveDistrict('旭町 · 厄除け大師通り', { chunkKey: '-1_2', x: -120, z: 450 })).toBe(
      true,
    );
    expect(districtEvents).toHaveLength(1);
    expect(districtEvents[0].previousDistrict).toBe('佐野駅前');
    expect(districtEvents[0].district).toBe('旭町 · 厄除け大師通り');

    stores.setGpuTier({
      tier: 3,
      type: 'BENCHMARK',
      isSoftware: false,
      isMobile: false,
      gpu: 'Apple M2',
      recommendedQuality: 'high',
      source: 'detect-gpu',
    });
    expect(stores.$gpuTier.get().tier).toBe(3);
    expect(stores.$gpuTier.get().label).toBe('T3 (BENCHMARK)');
    expect(stores.$telemetry.get().gpuTier).toBe('T3 (BENCHMARK)');

    stores.updateFrameTelemetry({ fps: 59.84, drawCalls: 112.4, triangles: 148200 }, { emitEvent: true });
    expect(stores.$fps.get()).toBe(59.8);
    expect(stores.$drawCalls.get()).toBe(112);
    expect(stores.$triangles.get()).toBe(148200);
    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0].drawCalls).toBe(112);
    expect(telemetryEvents[0].fps).toBe(59.8);

    stores.unregisterLoadedChunk('0_0');
    expect(stores.$loadedChunks.get()).toEqual(['0_1']);
    expect(stores.$loadedChunkCount.get()).toBe(1);

    stores.resetTelemetry();
    expect(stores.$loadedChunkCount.get()).toBe(0);
    expect(stores.$drawCalls.get()).toBe(0);
    expect(stores.$fps.get()).toBe(0);
    expect(stores.$activeDistrict.get()).toBe('佐野駅前');

    unsubChunks();
    unsubCount();
    expect(loadedSnapshots.length).toBeGreaterThan(2);
    expect(countSnapshots).toContain(2);
  });
});

describe('disposeObject3DDeep shared-atlas-safe Three.js disposal', () => {
  it('disposes unique chunk resources & BVH while preserving shared atlases, shared materials, and envMaps', () => {
    const root = new THREE.Group();
    const parent = new THREE.Group();
    parent.add(root);

    // Shared assets (must NEVER be disposed)
    const sharedAtlasTex = new THREE.Texture();
    sharedAtlasTex.name = 'PoiSignAtlas_2048';
    sharedAtlasTex.userData = { sharedAtlas: true };
    const sharedAtlasSpy = vi.spyOn(sharedAtlasTex, 'dispose');

    const sharedEnvTex = new THREE.Texture();
    const sharedEnvSpy = vi.spyOn(sharedEnvTex, 'dispose');

    const sharedPbrTex = new THREE.Texture();
    const sharedPbrSpy = vi.spyOn(sharedPbrTex, 'dispose');

    const sharedMat = new THREE.MeshStandardMaterial({
      map: sharedPbrTex,
      envMap: sharedEnvTex,
    });
    const sharedMatSpy = vi.spyOn(sharedMat, 'dispose');

    const sharedGeom = new THREE.BoxGeometry(1, 1, 1);
    const sharedGeomSpy = vi.spyOn(sharedGeom, 'dispose');

    // Unique chunk-local assets (MUST be disposed exactly once)
    const uniqueTex = new THREE.Texture();
    const uniqueTexSpy = vi.spyOn(uniqueTex, 'dispose');

    const uniqueUniformTex = new THREE.Texture();
    const uniqueUniformTexSpy = vi.spyOn(uniqueUniformTex, 'dispose');

    const uniqueMat = new THREE.MeshStandardMaterial({
      map: uniqueTex,
      envMap: sharedEnvTex,
    });
    const uniqueMatSpy = vi.spyOn(uniqueMat, 'dispose');

    const uniqueShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uLocalTex: { value: uniqueUniformTex },
        uSharedAtlas: { value: sharedAtlasTex },
      },
    });
    const uniqueShaderMatSpy = vi.spyOn(uniqueShaderMat, 'dispose');

    const uniqueGeom = new THREE.BoxGeometry(2, 2, 2);
    const disposeBvhSpy = vi.fn();
    uniqueGeom.boundsTree = { fakeBvh: true };
    uniqueGeom.disposeBoundsTree = disposeBvhSpy;
    const uniqueGeomSpy = vi.spyOn(uniqueGeom, 'dispose');

    const instGeom = new THREE.PlaneGeometry(1, 1);
    const instGeomSpy = vi.spyOn(instGeom, 'dispose');
    const instMesh = new THREE.InstancedMesh(instGeom, sharedMat, 4);
    const instDisposeSpy = vi.spyOn(instMesh, 'dispose');

    // Mesh referencing shared material & shared geometry
    const sharedMesh = new THREE.Mesh(sharedGeom, sharedMat);
    // Two meshes sharing the same unique geometry & material (must only dispose once!)
    const meshA = new THREE.Mesh(uniqueGeom, [uniqueMat, sharedMat]);
    const meshB = new THREE.Mesh(uniqueGeom, uniqueMat);
    const shaderMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), uniqueShaderMat);

    // Explicitly protected node subtree
    const protectedTex = new THREE.Texture();
    const protectedTexSpy = vi.spyOn(protectedTex, 'dispose');
    const protectedMat = new THREE.MeshBasicMaterial({ map: protectedTex });
    const protectedMatSpy = vi.spyOn(protectedMat, 'dispose');
    const protectedMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), protectedMat);
    protectedMesh.userData = { preserveOnDispose: true };

    root.add(sharedMesh, meshA, meshB, shaderMesh, instMesh, protectedMesh);

    const registry = createSharedResourceRegistry({
      buildingMaterial: sharedMat,
      sharedGeoms: [sharedGeom],
      poiAtlas: { texture: sharedAtlasTex },
    });

    expect(isSharedResource(sharedMat, registry.sharedMaterials)).toBe(true);
    expect(isSharedResource(sharedPbrTex, registry.sharedTextures)).toBe(true);
    expect(isSharedResource(sharedAtlasTex, registry.sharedTextures)).toBe(true);

    const stats = registry.disposeObject3DDeep(root, { detachFromParent: true });

    // Shared assets MUST remain untouched
    expect(sharedAtlasSpy).not.toHaveBeenCalled();
    expect(sharedPbrSpy).not.toHaveBeenCalled();
    expect(sharedEnvSpy).not.toHaveBeenCalled();
    expect(sharedMatSpy).not.toHaveBeenCalled();
    expect(sharedGeomSpy).not.toHaveBeenCalled();
    expect(protectedTexSpy).not.toHaveBeenCalled();
    expect(protectedMatSpy).not.toHaveBeenCalled();

    // Unique chunk assets MUST be disposed exactly once
    expect(disposeBvhSpy).toHaveBeenCalledTimes(1);
    expect(uniqueGeomSpy).toHaveBeenCalledTimes(1);
    expect(uniqueMatSpy).toHaveBeenCalledTimes(1);
    expect(uniqueTexSpy).toHaveBeenCalledTimes(1);
    expect(uniqueShaderMatSpy).toHaveBeenCalledTimes(1);
    expect(uniqueUniformTexSpy).toHaveBeenCalledTimes(1);
    expect(instGeomSpy).toHaveBeenCalledTimes(1);
    expect(instDisposeSpy).toHaveBeenCalledTimes(1);

    expect(stats.bvhDisposed).toBe(1);
    expect(stats.instancedMeshesDisposed).toBe(1);
    expect(stats.atlasTexturesProtected).toBeGreaterThanOrEqual(1);
    expect(stats.materialsDisposed).toBe(2); // uniqueMat + uniqueShaderMat
    expect(stats.texturesDisposed).toBe(2); // uniqueTex + uniqueUniformTex
    expect(stats.geometriesDisposed).toBe(3); // uniqueGeom + shaderMesh plane + instGeom
    expect(parent.children).toHaveLength(0);
  });

  it('collects shared resources from nested plain material bundles without throwing on null/primitives', () => {
    const tex = new THREE.Texture();
    const mat = new THREE.MeshStandardMaterial({ map: tex });
    const collected = collectSharedResources({
      buildingMaterial: mat,
      sharedUniforms: { uTime: { value: 1.5 }, uEmpty: null },
      label: 'sano-materials',
    });
    expect(collected.sharedMaterials.has(mat)).toBe(true);
    expect(collected.sharedTextures.has(tex)).toBe(true);
    expect(disposeObject3DDeep(null).geometriesDisposed).toBe(0);
  });
});

describe('FastChunkLoader integrated workflow', () => {
  it('loads compressed bundles/chunks, deduplicates requests, tracks telemetry, and unloads safely', async () => {
    const bundlePayload = {
      '0_0': { buildings: [{ id: 10 }] },
      '1_0': { buildings: [{ id: 11 }] },
    };
    const chunkPayload = { buildings: [{ id: 99 }], district: '万町 · 本町通り' };
    const restGz = compressJsonGzip(bundlePayload);
    const chunkGz = compressJsonGzip(chunkPayload);
    const fetchCalls = [];

    const mockFetch = vi.fn(async (url, init) => {
      fetchCalls.push({ url, priority: init?.priority });
      await Promise.resolve();
      if (url.includes('chunks_rest')) {
        return { ok: true, status: 200, arrayBuffer: async () => restGz.slice().buffer };
      }
      return { ok: true, status: 200, arrayBuffer: async () => chunkGz.slice().buffer };
    });

    const loader = new FastChunkLoader({
      initialDistrict: '佐野駅前',
      fetchImpl: mockFetch,
    });

    const events = [];
    loader.events.on('bundle:loaded', (e) => events.push(['bundle:loaded', e.bundle, e.chunkCount]));
    loader.events.on('chunk:loading', (e) => events.push(['chunk:loading', e.key]));
    loader.events.on('chunk:loaded', (e) => events.push(['chunk:loaded', e.key, e.compressed]));
    loader.events.on('chunk:unloaded', (e) => events.push(['chunk:unloaded', e.key, e.geometriesDisposed]));
    loader.events.on('district:change', (e) => events.push(['district:change', e.district]));

    // Background rest bundle uses priority: 'low'
    const restRes = await loader.loadBundle('rest', 'data/chunks_rest.json');
    expect(restRes.chunkCount ?? Object.keys(restRes.data).length).toBe(2);
    expect(fetchCalls[0].priority).toBe('low');

    // Concurrent chunk loads deduplicate to a single fetch
    const [a, b] = await Promise.all([
      loader.loadChunk('2_0', 'data/chunks/2_0.json.gz', { district: '万町 · 本町通り' }),
      loader.loadChunk('2_0', 'data/chunks/2_0.json.gz', { district: '万町 · 本町通り' }),
    ]);
    expect(a).toEqual(chunkPayload);
    expect(b).toEqual(chunkPayload);
    expect(fetchCalls.filter((c) => c.url.includes('2_0'))).toHaveLength(1);
    expect(loader.telemetry.$loadedChunks.get()).toContain('2_0');
    expect(loader.telemetry.$activeDistrict.get()).toBe('万町 · 本町通り');

    // Protect a shared atlas and unload chunk 2_0
    const atlas = new THREE.Texture();
    atlas.userData = { sharedAtlas: true };
    const atlasSpy = vi.spyOn(atlas, 'dispose');
    loader.registerSharedResources(atlas);

    const chunkGroup = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ map: atlas });
    const geomSpy = vi.spyOn(geom, 'dispose');
    const matSpy = vi.spyOn(mat, 'dispose');
    chunkGroup.add(new THREE.Mesh(geom, mat));

    const stats = loader.unloadChunk('2_0', chunkGroup, { evictData: true });
    expect(stats.geometriesDisposed).toBe(1);
    expect(stats.materialsDisposed).toBe(1);
    expect(stats.texturesDisposed).toBe(0);
    expect(geomSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
    expect(atlasSpy).not.toHaveBeenCalled();
    expect(loader.telemetry.$loadedChunks.get()).not.toContain('2_0');
    expect(loader.telemetry.$memoryStats.get().geometriesDisposed).toBe(1);

    expect(events.some((e) => e[0] === 'bundle:loaded' && e[1] === 'rest' && e[2] === 2)).toBe(true);
    expect(events.some((e) => e[0] === 'district:change' && e[1] === '万町 · 本町通り')).toBe(true);
    expect(events.some((e) => e[0] === 'chunk:unloaded' && e[1] === '2_0' && e[2] === 1)).toBe(true);

    loader.dispose();
    await expect(loader.loadChunk('3_0', 'data/chunks/3_0.json')).rejects.toThrow(/disposed/i);
  });
});

import { gzip, gzipSync, gunzip, gunzipSync, unzlibSync } from 'fflate';
import mitt from 'mitt';
import { atom, batch, computed, map } from 'nanostores';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');
const fatalTextDecoder = new TextDecoder('utf-8', { fatal: true });

const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;
const ZLIB_CM_DEFLATE = 0x78;
const ZLIB_FLEVEL_BYTES = new Set([0x01, 0x5e, 0x9c, 0xda]);

const SHARED_FLAG_KEYS = ['shared', 'sharedAtlas', 'isShared', 'isAtlas', 'preserveOnDispose'];

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function nowEpochMs() {
  return Date.now();
}

/**
 * Normalizes supported binary inputs into a `Uint8Array` view without copying when possible.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @returns {Uint8Array}
 */
function toUint8Array(input) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  throw new TypeError('Expected ArrayBuffer or ArrayBufferView binary input');
}

/**
 * Returns true if the buffer begins with the RFC 1952 gzip magic header (`0x1f 0x8b`).
 *
 * @param {ArrayBuffer | ArrayBufferView | null | undefined} input
 * @returns {boolean}
 */
export function isGzipBuffer(input) {
  if (!input) return false;
  try {
    const bytes = toUint8Array(input);
    return bytes.byteLength >= 2 && bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1;
  } catch {
    return false;
  }
}

/**
 * Returns true if the buffer begins with a standard RFC 1950 zlib header (`0x78` + valid FLG).
 *
 * @param {ArrayBuffer | ArrayBufferView | null | undefined} input
 * @returns {boolean}
 */
export function isZlibBuffer(input) {
  if (!input) return false;
  try {
    const bytes = toUint8Array(input);
    return (
      bytes.byteLength >= 2 &&
      bytes[0] === ZLIB_CM_DEFLATE &&
      ZLIB_FLEVEL_BYTES.has(bytes[1]) &&
      ((bytes[0] << 8) + bytes[1]) % 31 === 0
    );
  } catch {
    return false;
  }
}

/**
 * Synchronously compresses a JSON-serializable value into a gzip `Uint8Array` via MIT `fflate`.
 *
 * @param {unknown} data
 * @param {object} [options]
 * @param {0|1|2|3|4|5|6|7|8|9} [options.level=6] Compression level (0-9).
 * @param {number} [options.mtime=0] Deterministic mtime header value.
 * @returns {Uint8Array}
 */
export function compressJsonGzip(data, options = {}) {
  const { level = 6, mtime = 0 } = options;
  const json = typeof data === 'string' ? data : JSON.stringify(data);
  if (json === undefined) {
    throw new TypeError('Cannot compress undefined JSON value');
  }
  const encoded = textEncoder.encode(json);
  return gzipSync(encoded, { level, mtime });
}

/**
 * Asynchronously compresses a JSON-serializable value into a gzip `Uint8Array` via MIT `fflate`.
 *
 * @param {unknown} data
 * @param {object} [options]
 * @param {0|1|2|3|4|5|6|7|8|9} [options.level=6] Compression level (0-9).
 * @param {number} [options.mtime=0] Deterministic mtime header value.
 * @returns {Promise<Uint8Array>}
 */
export function compressJsonGzipAsync(data, options = {}) {
  const { level = 6, mtime = 0 } = options;
  const json = typeof data === 'string' ? data : JSON.stringify(data);
  if (json === undefined) {
    return Promise.reject(new TypeError('Cannot compress undefined JSON value'));
  }
  const encoded = textEncoder.encode(json);
  const { promise, resolve, reject } = Promise.withResolvers();
  gzip(encoded, { level, mtime }, (err, compressed) => {
    if (err) {
      reject(new Error(`fflate gzip compression failed: ${err.message}`, { cause: err }));
    } else {
      resolve(compressed);
    }
  });
  return promise;
}

/**
 * Synchronously decompresses a gzip `Uint8Array`/`ArrayBuffer` and parses UTF-8 JSON via MIT `fflate`.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @param {object} [options]
 * @param {boolean} [options.fatalUtf8=false] Throw on invalid UTF-8 sequences.
 * @returns {any}
 */
export function decompressJsonGzip(input, options = {}) {
  const { fatalUtf8 = false } = options;
  try {
    const bytes = toUint8Array(input);
    const inflated = gunzipSync(bytes);
    const text = (fatalUtf8 ? fatalTextDecoder : textDecoder).decode(inflated);
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Failed to decompress gzip JSON payload: ${err.message}`, { cause: err });
  }
}

/**
 * Attempts native Web Streams `DecompressionStream('gzip')` decompression when available.
 * Falls back cleanly to caller-provided `fflate` path if unsupported or failing.
 *
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
async function decompressGzipNativeStream(bytes) {
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks = [];
  let totalLength = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.byteLength;
  }
  await writePromise;

  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Decompresses gzip bytes asynchronously via `fflate.gunzip`.
 *
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
function decompressGzipFflateAsync(bytes) {
  const { promise, resolve, reject } = Promise.withResolvers();
  gunzip(bytes, (err, inflated) => {
    if (err) {
      reject(new Error(`fflate gunzip decompression failed: ${err.message}`, { cause: err }));
    } else {
      resolve(inflated);
    }
  });
  return promise;
}

/**
 * Asynchronously decompresses a gzip payload to JSON, optionally trying native
 * `DecompressionStream('gzip')` first and falling back to MIT `fflate`.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @param {object} [options]
 * @param {boolean} [options.preferNativeStream=false] Prefer Web Streams API before fflate fallback.
 * @param {boolean} [options.fatalUtf8=false] Throw on invalid UTF-8 sequences.
 * @returns {Promise<{ data: any, decompressedBytes: number, method: 'native-stream' | 'fflate' }>}
 */
export async function decompressJsonGzipAsync(input, options = {}) {
  const { preferNativeStream = false, fatalUtf8 = false } = options;
  const bytes = toUint8Array(input);
  let inflated;
  let method = 'fflate';

  if (preferNativeStream && typeof DecompressionStream === 'function') {
    try {
      inflated = await decompressGzipNativeStream(bytes);
      method = 'native-stream';
    } catch {
      inflated = await decompressGzipFflateAsync(bytes);
      method = 'fflate';
    }
  } else {
    inflated = await decompressGzipFflateAsync(bytes);
  }

  try {
    const text = (fatalUtf8 ? fatalTextDecoder : textDecoder).decode(inflated);
    return {
      data: JSON.parse(text),
      decompressedBytes: inflated.byteLength,
      method,
    };
  } catch (err) {
    throw new Error(`Failed to parse decompressed gzip JSON: ${err.message}`, { cause: err });
  }
}

/**
 * Synchronously decodes a chunk payload (`string`, plain UTF-8 JSON bytes, gzip bytes, or zlib bytes).
 *
 * @param {string | ArrayBuffer | ArrayBufferView} input
 * @param {object} [options]
 * @param {boolean} [options.fatalUtf8=false] Throw on invalid UTF-8 sequences.
 * @returns {{ data: any, compressed: boolean, format: 'json' | 'gzip' | 'zlib', byteLength: number, decompressedBytes: number, decodeMs: number }}
 */
export function decodeChunkBuffer(input, options = {}) {
  const { fatalUtf8 = false } = options;
  const t0 = nowMs();
  const decoder = fatalUtf8 ? fatalTextDecoder : textDecoder;

  try {
    if (typeof input === 'string') {
      const byteLength = textEncoder.encode(input).byteLength;
      return {
        data: JSON.parse(input),
        compressed: false,
        format: 'json',
        byteLength,
        decompressedBytes: byteLength,
        decodeMs: nowMs() - t0,
      };
    }

    const bytes = toUint8Array(input);
    let inflated = bytes;
    let compressed = false;
    let format = 'json';

    if (isGzipBuffer(bytes)) {
      inflated = gunzipSync(bytes);
      compressed = true;
      format = 'gzip';
    } else if (isZlibBuffer(bytes)) {
      inflated = unzlibSync(bytes);
      compressed = true;
      format = 'zlib';
    }

    const text = decoder.decode(inflated);
    return {
      data: JSON.parse(text),
      compressed,
      format,
      byteLength: bytes.byteLength,
      decompressedBytes: inflated.byteLength,
      decodeMs: nowMs() - t0,
    };
  } catch (err) {
    throw new Error(`Failed to decode chunk buffer: ${err.message}`, { cause: err });
  }
}

/**
 * Asynchronously decodes a chunk payload (`string`, plain UTF-8 JSON bytes, gzip bytes, or zlib bytes).
 *
 * @param {string | ArrayBuffer | ArrayBufferView} input
 * @param {object} [options]
 * @param {boolean} [options.preferNativeStream=false] Try `DecompressionStream('gzip')` before `fflate`.
 * @param {boolean} [options.fatalUtf8=false] Throw on invalid UTF-8 sequences.
 * @returns {Promise<{ data: any, compressed: boolean, format: 'json' | 'gzip' | 'zlib', byteLength: number, decompressedBytes: number, decodeMs: number, method: 'json' | 'native-stream' | 'fflate' }>}
 */
export async function decodeChunkBufferAsync(input, options = {}) {
  const { preferNativeStream = false, fatalUtf8 = false } = options;
  const t0 = nowMs();

  if (typeof input === 'string') {
    const sync = decodeChunkBuffer(input, { fatalUtf8 });
    return { ...sync, method: 'json', decodeMs: nowMs() - t0 };
  }

  const bytes = toUint8Array(input);
  if (isGzipBuffer(bytes)) {
    const res = await decompressJsonGzipAsync(bytes, { preferNativeStream, fatalUtf8 });
    return {
      data: res.data,
      compressed: true,
      format: 'gzip',
      byteLength: bytes.byteLength,
      decompressedBytes: res.decompressedBytes,
      decodeMs: nowMs() - t0,
      method: res.method,
    };
  }

  const sync = decodeChunkBuffer(bytes, { fatalUtf8 });
  return {
    ...sync,
    method: sync.compressed ? 'fflate' : 'json',
    decodeMs: nowMs() - t0,
  };
}

/**
 * Builds a composite AbortSignal combining an optional caller signal and timeout deadline.
 *
 * @param {AbortSignal | undefined} userSignal
 * @param {number | undefined} timeoutMs
 * @returns {AbortSignal | undefined}
 */
function buildFetchSignal(userSignal, timeoutMs) {
  const hasTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0;
  if (!hasTimeout) return userSignal;
  if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    return userSignal;
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([userSignal, timeoutSignal]);
  }
  return userSignal;
}

/**
 * Fetches a JSON or gzip-compressed binary chunk asset and decodes it via `fflate` fallback.
 * Uses `priority: 'low'` for non-critical background prefetches when requested.
 *
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.fallbackUrl] Optional uncompressed fallback URL if primary returns non-OK.
 * @param {'high' | 'low' | 'auto'} [options.priority] Fetch priority hint for background streams.
 * @param {AbortSignal} [options.signal] Optional abort signal.
 * @param {number} [options.timeoutMs=20000] Timeout in milliseconds via `AbortSignal.timeout`.
 * @param {boolean} [options.preferNativeStream=false] Prefer native `DecompressionStream` before `fflate`.
 * @param {typeof fetch} [options.fetchImpl=globalThis.fetch] Custom fetch implementation for tests.
 * @returns {Promise<{ url: string, data: any, compressed: boolean, format: 'json' | 'gzip' | 'zlib', byteLength: number, decompressedBytes: number, decodeMs: number, method: 'json' | 'native-stream' | 'fflate' }>}
 */
export async function fetchChunkJson(url, options = {}) {
  const {
    fallbackUrl,
    priority,
    signal: userSignal,
    timeoutMs = 20_000,
    preferNativeStream = false,
    fetchImpl = globalThis.fetch,
  } = options;

  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available for fetchChunkJson');
  }

  const urlsToTry = fallbackUrl && fallbackUrl !== url ? [url, fallbackUrl] : [url];
  let lastError;

  for (const candidateUrl of urlsToTry) {
    try {
      const fetchInit = {};
      const signal = buildFetchSignal(userSignal, timeoutMs);
      if (signal) fetchInit.signal = signal;
      if (priority) fetchInit.priority = priority;

      const response = await fetchImpl(candidateUrl, fetchInit);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while fetching ${candidateUrl}`);
      }

      const buffer = await response.arrayBuffer();
      const decoded = await decodeChunkBufferAsync(buffer, { preferNativeStream });
      return { url: candidateUrl, ...decoded };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        lastError = new Error(`Chunk request to ${candidateUrl} timed out after ${timeoutMs}ms`, {
          cause: err,
        });
        continue;
      }
      if (userSignal?.aborted) {
        throw err;
      }
      lastError = new Error(`Chunk fetch failed for ${candidateUrl}: ${err.message}`, {
        cause: err,
      });
    }
  }

  throw lastError;
}

/**
 * @typedef {object} ChunkLoadingEvent
 * @property {string} key
 * @property {string} [url]
 * @property {'core' | 'rest' | 'chunk' | 'cache'} [source]
 * @property {number} timestamp
 *
 * @typedef {object} ChunkLoadedEvent
 * @property {string} key
 * @property {number} byteLength
 * @property {number} decompressedBytes
 * @property {boolean} compressed
 * @property {number} decodeMs
 * @property {string} [district]
 * @property {number} timestamp
 *
 * @typedef {object} ChunkUnloadedEvent
 * @property {string} key
 * @property {number} geometriesDisposed
 * @property {number} materialsDisposed
 * @property {number} texturesDisposed
 * @property {number} timestamp
 *
 * @typedef {object} ChunkErrorEvent
 * @property {string} key
 * @property {string} [url]
 * @property {Error | unknown} error
 * @property {number} timestamp
 *
 * @typedef {object} BundleLoadedEvent
 * @property {string} bundle
 * @property {string} url
 * @property {number} chunkCount
 * @property {number} byteLength
 * @property {number} decompressedBytes
 * @property {boolean} compressed
 * @property {number} decodeMs
 * @property {number} timestamp
 *
 * @typedef {object} DistrictChangeEvent
 * @property {string} previousDistrict
 * @property {string} district
 * @property {string} [chunkKey]
 * @property {number} [x]
 * @property {number} [z]
 * @property {number} timestamp
 *
 * @typedef {object} GpuTierEvent
 * @property {number} tier
 * @property {string} type
 * @property {boolean} isSoftware
 * @property {boolean} isMobile
 * @property {string} gpu
 * @property {'low' | 'medium' | 'high'} recommendedQuality
 * @property {string} source
 * @property {number} timestamp
 *
 * @typedef {object} TelemetryUpdateEvent
 * @property {number} fps
 * @property {number} drawCalls
 * @property {number} triangles
 * @property {number} loadedChunks
 * @property {number} queuedChunks
 * @property {string} activeDistrict
 * @property {string} gpuTier
 * @property {number} timestamp
 *
 * @typedef {object} CityEventMap
 * @property {ChunkLoadingEvent} 'chunk:loading'
 * @property {ChunkLoadedEvent} 'chunk:loaded'
 * @property {ChunkUnloadedEvent} 'chunk:unloaded'
 * @property {ChunkErrorEvent} 'chunk:error'
 * @property {BundleLoadedEvent} 'bundle:loaded'
 * @property {DistrictChangeEvent} 'district:change'
 * @property {GpuTierEvent} 'gpu:tier'
 * @property {TelemetryUpdateEvent} 'telemetry:update'
 */

/**
 * Creates a typed city streaming and district-change event emitter powered by MIT `mitt`.
 * Includes `clear()` to release all retained listeners and prevent memory leaks on teardown.
 *
 * @returns {import('mitt').Emitter<CityEventMap> & { clear: () => void }}
 */
export function createCityEventBus() {
  const emitter = mitt();
  return Object.assign(emitter, {
    clear() {
      emitter.all.clear();
    },
  });
}

/**
 * Default singleton city streaming event bus.
 */
export const cityEvents = createCityEventBus();

const DEFAULT_GPU_TIER = Object.freeze({
  tier: 1,
  type: 'PENDING',
  isSoftware: false,
  isMobile: false,
  gpu: 'unknown',
  recommendedQuality: 'medium',
  source: 'pending',
  label: 'pending',
});

const DEFAULT_MEMORY_STATS = Object.freeze({
  objectsVisited: 0,
  geometriesDisposed: 0,
  bvhDisposed: 0,
  materialsDisposed: 0,
  texturesDisposed: 0,
  instancedMeshesDisposed: 0,
  geometriesSkipped: 0,
  materialsSkipped: 0,
  texturesSkipped: 0,
  atlasTexturesProtected: 0,
});

function formatGpuTierLabel(info) {
  const tier = Number.isFinite(info?.tier) ? info.tier : 1;
  const tag = info?.type || info?.source || 'unknown';
  return `T${tier} (${tag})`;
}

/**
 * Creates an isolated reactive telemetry store bundle backed by MIT `nanostores` (`atom` / `map`).
 * Optionally publishes district, GPU tier, and telemetry updates onto a `mitt` event bus.
 *
 * @param {object} [options]
 * @param {import('mitt').Emitter<CityEventMap>} [options.events] Optional event bus to notify.
 * @param {string} [options.initialDistrict=''] Initial active district name.
 */
export function createCityTelemetryStores(options = {}) {
  const { events = null, initialDistrict = '' } = options;

  /** @type {import('nanostores').WritableAtom<string[]>} */
  const $loadedChunks = atom([]);
  /** @type {import('nanostores').ReadableAtom<number>} */
  const $loadedChunkCount = computed($loadedChunks, (keys) => keys.length);
  /** @type {import('nanostores').WritableAtom<number>} */
  const $queuedChunkCount = atom(0);
  /** @type {import('nanostores').WritableAtom<number>} */
  const $drawCalls = atom(0);
  /** @type {import('nanostores').WritableAtom<number>} */
  const $triangles = atom(0);
  /** @type {import('nanostores').WritableAtom<string>} */
  const $activeDistrict = atom(initialDistrict);
  /** @type {import('nanostores').WritableAtom<number>} */
  const $fps = atom(0);
  const $gpuTier = map({ ...DEFAULT_GPU_TIER });
  const $memoryStats = map({ ...DEFAULT_MEMORY_STATS });
  const $telemetry = map({
    loadedChunks: 0,
    queuedChunks: 0,
    drawCalls: 0,
    triangles: 0,
    activeDistrict: initialDistrict,
    fps: 0,
    gpuTier: DEFAULT_GPU_TIER.label,
    lastUpdatedAt: 0,
  });

  function setLoadedChunks(keys) {
    const next = [...new Set(keys)].toSorted();
    const prev = $loadedChunks.get();
    if (prev.length === next.length && prev.every((k, idx) => k === next[idx])) {
      return next;
    }
    batch(() => {
      $loadedChunks.set(next);
      $telemetry.setKey('loadedChunks', next.length);
      $telemetry.setKey('lastUpdatedAt', nowEpochMs());
    });
    return next;
  }

  function registerLoadedChunk(key) {
    if (!key) return $loadedChunks.get();
    const prev = $loadedChunks.get();
    if (prev.includes(key)) return prev;
    return setLoadedChunks([...prev, key]);
  }

  function unregisterLoadedChunk(key) {
    if (!key) return $loadedChunks.get();
    const prev = $loadedChunks.get();
    if (!prev.includes(key)) return prev;
    return setLoadedChunks(prev.filter((item) => item !== key));
  }

  function setQueuedChunkCount(count) {
    const next = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
    if ($queuedChunkCount.get() === next) return next;
    batch(() => {
      $queuedChunkCount.set(next);
      $telemetry.setKey('queuedChunks', next);
      $telemetry.setKey('lastUpdatedAt', nowEpochMs());
    });
    return next;
  }

  function setActiveDistrict(district, context = {}) {
    const next = typeof district === 'string' ? district : '';
    const previousDistrict = $activeDistrict.get();
    if (previousDistrict === next) return false;
    const timestamp = nowEpochMs();
    batch(() => {
      $activeDistrict.set(next);
      $telemetry.setKey('activeDistrict', next);
      $telemetry.setKey('lastUpdatedAt', timestamp);
    });
    if (events) {
      events.emit('district:change', {
        previousDistrict,
        district: next,
        ...(context.chunkKey ? { chunkKey: context.chunkKey } : {}),
        ...(Number.isFinite(context.x) ? { x: context.x } : {}),
        ...(Number.isFinite(context.z) ? { z: context.z } : {}),
        timestamp,
      });
    }
    return true;
  }

  function setGpuTier(info = {}) {
    const normalized = {
      tier: Number.isFinite(info.tier) ? info.tier : DEFAULT_GPU_TIER.tier,
      type: typeof info.type === 'string' && info.type ? info.type : DEFAULT_GPU_TIER.type,
      isSoftware: Boolean(info.isSoftware),
      isMobile: Boolean(info.isMobile),
      gpu: typeof info.gpu === 'string' && info.gpu ? info.gpu : DEFAULT_GPU_TIER.gpu,
      recommendedQuality:
        info.recommendedQuality === 'low' ||
        info.recommendedQuality === 'medium' ||
        info.recommendedQuality === 'high'
          ? info.recommendedQuality
          : DEFAULT_GPU_TIER.recommendedQuality,
      source: typeof info.source === 'string' && info.source ? info.source : DEFAULT_GPU_TIER.source,
      label: formatGpuTierLabel(info),
    };
    const timestamp = nowEpochMs();
    batch(() => {
      $gpuTier.set(normalized);
      $telemetry.setKey('gpuTier', normalized.label);
      $telemetry.setKey('lastUpdatedAt', timestamp);
    });
    if (events) {
      events.emit('gpu:tier', {
        tier: normalized.tier,
        type: normalized.type,
        isSoftware: normalized.isSoftware,
        isMobile: normalized.isMobile,
        gpu: normalized.gpu,
        recommendedQuality: normalized.recommendedQuality,
        source: normalized.source,
        timestamp,
      });
    }
    return normalized;
  }

  function recordDisposalStats(stats) {
    if (!stats) return $memoryStats.get();
    const prev = $memoryStats.get();
    const next = {
      objectsVisited: prev.objectsVisited + (stats.objectsVisited || 0),
      geometriesDisposed: prev.geometriesDisposed + (stats.geometriesDisposed || 0),
      bvhDisposed: prev.bvhDisposed + (stats.bvhDisposed || 0),
      materialsDisposed: prev.materialsDisposed + (stats.materialsDisposed || 0),
      texturesDisposed: prev.texturesDisposed + (stats.texturesDisposed || 0),
      instancedMeshesDisposed: prev.instancedMeshesDisposed + (stats.instancedMeshesDisposed || 0),
      geometriesSkipped: prev.geometriesSkipped + (stats.geometriesSkipped || 0),
      materialsSkipped: prev.materialsSkipped + (stats.materialsSkipped || 0),
      texturesSkipped: prev.texturesSkipped + (stats.texturesSkipped || 0),
      atlasTexturesProtected: prev.atlasTexturesProtected + (stats.atlasTexturesProtected || 0),
    };
    $memoryStats.set(next);
    return next;
  }

  /**
   * Batched telemetry update for per-frame or throttled HUD/diagnostics pushes.
   *
   * @param {object} snapshot
   * @param {number} [snapshot.fps]
   * @param {number} [snapshot.drawCalls]
   * @param {number} [snapshot.triangles]
   * @param {number | string[]} [snapshot.loadedChunks]
   * @param {number} [snapshot.queuedChunks]
   * @param {string} [snapshot.activeDistrict]
   * @param {object | string} [snapshot.gpuTier]
   * @param {object} [updateOptions]
   * @param {boolean} [updateOptions.emitEvent=false] Emit `'telemetry:update'` on `events`.
   */
  function updateFrameTelemetry(snapshot = {}, updateOptions = {}) {
    const { emitEvent = false } = updateOptions;
    const timestamp = nowEpochMs();
    let districtChanged = null;
    let gpuTierChanged = null;

    batch(() => {
      if (Number.isFinite(snapshot.fps)) {
        const fpsVal = Math.max(0, Number(snapshot.fps.toFixed(1)));
        if ($fps.get() !== fpsVal) $fps.set(fpsVal);
        $telemetry.setKey('fps', fpsVal);
      }
      if (Number.isFinite(snapshot.drawCalls)) {
        const drawVal = Math.max(0, Math.round(snapshot.drawCalls));
        if ($drawCalls.get() !== drawVal) $drawCalls.set(drawVal);
        $telemetry.setKey('drawCalls', drawVal);
      }
      if (Number.isFinite(snapshot.triangles)) {
        const triVal = Math.max(0, Math.round(snapshot.triangles));
        if ($triangles.get() !== triVal) $triangles.set(triVal);
        $telemetry.setKey('triangles', triVal);
      }
      if (Array.isArray(snapshot.loadedChunks)) {
        const nextKeys = [...new Set(snapshot.loadedChunks)].toSorted();
        $loadedChunks.set(nextKeys);
        $telemetry.setKey('loadedChunks', nextKeys.length);
      } else if (Number.isFinite(snapshot.loadedChunks)) {
        $telemetry.setKey('loadedChunks', Math.max(0, Math.round(snapshot.loadedChunks)));
      }
      if (Number.isFinite(snapshot.queuedChunks)) {
        const queuedVal = Math.max(0, Math.round(snapshot.queuedChunks));
        if ($queuedChunkCount.get() !== queuedVal) $queuedChunkCount.set(queuedVal);
        $telemetry.setKey('queuedChunks', queuedVal);
      }
      if (typeof snapshot.activeDistrict === 'string') {
        const prev = $activeDistrict.get();
        if (prev !== snapshot.activeDistrict) {
          $activeDistrict.set(snapshot.activeDistrict);
          $telemetry.setKey('activeDistrict', snapshot.activeDistrict);
          districtChanged = { previousDistrict: prev, district: snapshot.activeDistrict, timestamp };
        }
      }
      if (typeof snapshot.gpuTier === 'string' && snapshot.gpuTier) {
        $telemetry.setKey('gpuTier', snapshot.gpuTier);
      } else if (snapshot.gpuTier && typeof snapshot.gpuTier === 'object') {
        const label = formatGpuTierLabel(snapshot.gpuTier);
        const normalized = {
          tier: Number.isFinite(snapshot.gpuTier.tier) ? snapshot.gpuTier.tier : DEFAULT_GPU_TIER.tier,
          type:
            typeof snapshot.gpuTier.type === 'string' && snapshot.gpuTier.type
              ? snapshot.gpuTier.type
              : DEFAULT_GPU_TIER.type,
          isSoftware: Boolean(snapshot.gpuTier.isSoftware),
          isMobile: Boolean(snapshot.gpuTier.isMobile),
          gpu:
            typeof snapshot.gpuTier.gpu === 'string' && snapshot.gpuTier.gpu
              ? snapshot.gpuTier.gpu
              : DEFAULT_GPU_TIER.gpu,
          recommendedQuality:
            snapshot.gpuTier.recommendedQuality === 'low' ||
            snapshot.gpuTier.recommendedQuality === 'medium' ||
            snapshot.gpuTier.recommendedQuality === 'high'
              ? snapshot.gpuTier.recommendedQuality
              : DEFAULT_GPU_TIER.recommendedQuality,
          source:
            typeof snapshot.gpuTier.source === 'string' && snapshot.gpuTier.source
              ? snapshot.gpuTier.source
              : DEFAULT_GPU_TIER.source,
          label,
        };
        $gpuTier.set(normalized);
        $telemetry.setKey('gpuTier', label);
        gpuTierChanged = { ...normalized, timestamp };
      }
      $telemetry.setKey('lastUpdatedAt', timestamp);
    });

    if (events && districtChanged) {
      events.emit('district:change', districtChanged);
    }
    if (events && gpuTierChanged) {
      const { label: _label, ...gpuEvent } = gpuTierChanged;
      events.emit('gpu:tier', gpuEvent);
    }
    if (events && emitEvent) {
      const current = $telemetry.get();
      events.emit('telemetry:update', {
        fps: current.fps,
        drawCalls: current.drawCalls,
        triangles: current.triangles,
        loadedChunks: current.loadedChunks,
        queuedChunks: current.queuedChunks,
        activeDistrict: current.activeDistrict,
        gpuTier: current.gpuTier,
        timestamp,
      });
    }
    return $telemetry.get();
  }

  function resetTelemetry() {
    batch(() => {
      $loadedChunks.set([]);
      $queuedChunkCount.set(0);
      $drawCalls.set(0);
      $triangles.set(0);
      $activeDistrict.set(initialDistrict);
      $fps.set(0);
      $gpuTier.set({ ...DEFAULT_GPU_TIER });
      $memoryStats.set({ ...DEFAULT_MEMORY_STATS });
      $telemetry.set({
        loadedChunks: 0,
        queuedChunks: 0,
        drawCalls: 0,
        triangles: 0,
        activeDistrict: initialDistrict,
        fps: 0,
        gpuTier: DEFAULT_GPU_TIER.label,
        lastUpdatedAt: 0,
      });
    });
  }

  return {
    $loadedChunks,
    $loadedChunkCount,
    $queuedChunkCount,
    $drawCalls,
    $triangles,
    $activeDistrict,
    $fps,
    $gpuTier,
    $memoryStats,
    $telemetry,
    setLoadedChunks,
    registerLoadedChunk,
    unregisterLoadedChunk,
    setQueuedChunkCount,
    setActiveDistrict,
    setGpuTier,
    recordDisposalStats,
    updateFrameTelemetry,
    resetTelemetry,
  };
}

/**
 * Default singleton nanostores telemetry bundle wired to `cityEvents`.
 */
export const cityTelemetry = createCityTelemetryStores({ events: cityEvents });

export const {
  $loadedChunks,
  $loadedChunkCount,
  $queuedChunkCount,
  $drawCalls,
  $triangles,
  $activeDistrict,
  $fps,
  $gpuTier,
  $memoryStats,
  $telemetry,
  setLoadedChunks,
  registerLoadedChunk,
  unregisterLoadedChunk,
  setQueuedChunkCount,
  setActiveDistrict,
  setGpuTier,
  recordDisposalStats,
  updateFrameTelemetry,
  resetTelemetry,
} = cityTelemetry;

function isTextureLike(val) {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val.isTexture === true || (typeof val.dispose === 'function' && 'image' in val)),
  );
}

function isMaterialLike(val) {
  return Boolean(val && typeof val === 'object' && val.isMaterial === true);
}

function isGeometryLike(val) {
  return Boolean(val && typeof val === 'object' && val.isBufferGeometry === true);
}

function hasSharedUserDataFlag(resource) {
  const ud = resource?.userData;
  if (!ud || typeof ud !== 'object') return false;
  for (const flag of SHARED_FLAG_KEYS) {
    if (ud[flag] === true) return true;
  }
  return false;
}

/**
 * Checks whether a Three.js texture, material, or geometry is marked as shared/atlas-protected.
 *
 * @param {object | null | undefined} resource
 * @param {Set<any>} [sharedSet]
 * @returns {boolean}
 */
export function isSharedResource(resource, sharedSet) {
  if (!resource || typeof resource !== 'object') return false;
  if (sharedSet?.has(resource)) return true;
  return hasSharedUserDataFlag(resource);
}

function isAtlasTexture(texture) {
  if (!texture || typeof texture !== 'object') return false;
  const ud = texture.userData;
  if (ud?.sharedAtlas === true || ud?.isAtlas === true) return true;
  if (typeof texture.name === 'string' && /atlas/i.test(texture.name)) return true;
  return false;
}

function collectMaterialTextures(material, onTexture, options = {}) {
  const { disposeEnvMap = false } = options;
  if (!material || typeof material !== 'object') return;

  for (const key of Object.keys(material)) {
    if (!disposeEnvMap && key === 'envMap') continue;
    const val = material[key];
    if (isTextureLike(val)) {
      onTexture(val, key);
    }
  }

  const uniforms = material.uniforms;
  if (uniforms && typeof uniforms === 'object') {
    for (const uniformName of Object.keys(uniforms)) {
      const uniform = uniforms[uniformName];
      const uVal = uniform?.value;
      if (isTextureLike(uVal)) {
        onTexture(uVal, `uniforms.${uniformName}`);
      } else if (Array.isArray(uVal)) {
        for (const item of uVal) {
          if (isTextureLike(item)) {
            onTexture(item, `uniforms.${uniformName}[]`);
          }
        }
      }
    }
  }
}

/**
 * Scans a materials bundle (e.g. `createMaterials()` output), `poiAtlas`, Object3D, or array
 * and collects all referenced materials, textures, and geometries into shared protection Sets.
 *
 * @param {unknown} source
 * @param {{ sharedMaterials?: Set<any>, sharedTextures?: Set<any>, sharedGeometries?: Set<any> }} [target]
 * @returns {{ sharedMaterials: Set<any>, sharedTextures: Set<any>, sharedGeometries: Set<any> }}
 */
export function collectSharedResources(source, target = {}) {
  const sharedMaterials = target.sharedMaterials ?? new Set();
  const sharedTextures = target.sharedTextures ?? new Set();
  const sharedGeometries = target.sharedGeometries ?? new Set();
  const visitedObjects = new Set();

  function visit(node) {
    if (!node || typeof node !== 'object' || visitedObjects.has(node)) return;
    visitedObjects.add(node);

    if (isTextureLike(node)) {
      sharedTextures.add(node);
      return;
    }

    if (isMaterialLike(node)) {
      sharedMaterials.add(node);
      collectMaterialTextures(
        node,
        (tex) => {
          sharedTextures.add(tex);
        },
        { disposeEnvMap: true },
      );
      return;
    }

    if (isGeometryLike(node)) {
      sharedGeometries.add(node);
      return;
    }

    if (typeof node.traverse === 'function') {
      node.traverse((child) => {
        if (child.geometry) visit(child.geometry);
        if (Array.isArray(child.material)) {
          for (const mat of child.material) visit(mat);
        } else if (child.material) {
          visit(child.material);
        }
      });
      return;
    }

    if (Array.isArray(node) || node instanceof Set) {
      for (const item of node) visit(item);
      return;
    }

    if (node instanceof Map) {
      for (const item of node.values()) visit(item);
      return;
    }

    const proto = Object.getPrototypeOf(node);
    if (proto === Object.prototype || proto === null) {
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') visit(val);
      }
    }
  }

  visit(source);
  return { sharedMaterials, sharedTextures, sharedGeometries };
}

/**
 * Creates a reusable registry of shared atlases, materials, and geometries that
 * `disposeObject3DDeep` must never destroy when unloading city chunks.
 *
 * @param {unknown} [initial] Optional initial shared materials/atlas bundle(s).
 */
export function createSharedResourceRegistry(initial) {
  const sharedMaterials = new Set();
  const sharedTextures = new Set();
  const sharedGeometries = new Set();

  if (initial !== undefined) {
    collectSharedResources(initial, { sharedMaterials, sharedTextures, sharedGeometries });
  }

  return {
    sharedMaterials,
    sharedTextures,
    sharedGeometries,
    protect(source) {
      return collectSharedResources(source, { sharedMaterials, sharedTextures, sharedGeometries });
    },
    unprotect(resource) {
      sharedMaterials.delete(resource);
      sharedTextures.delete(resource);
      sharedGeometries.delete(resource);
    },
    isProtected(resource) {
      return (
        sharedMaterials.has(resource) ||
        sharedTextures.has(resource) ||
        sharedGeometries.has(resource) ||
        hasSharedUserDataFlag(resource)
      );
    },
    disposeObject3DDeep(root, options = {}) {
      return disposeObject3DDeep(root, {
        ...options,
        sharedMaterials: options.sharedMaterials
          ? new Set([...sharedMaterials, ...options.sharedMaterials])
          : sharedMaterials,
        sharedTextures: options.sharedTextures
          ? new Set([...sharedTextures, ...options.sharedTextures])
          : sharedTextures,
        sharedGeometries: options.sharedGeometries
          ? new Set([...sharedGeometries, ...options.sharedGeometries])
          : sharedGeometries,
      });
    },
    clear() {
      sharedMaterials.clear();
      sharedTextures.clear();
      sharedGeometries.clear();
    },
  };
}

/**
 * Recursively disposes unique Three.js geometries (including `three-mesh-bvh` boundsTrees),
 * `InstancedMesh` buffers, materials, and textures under `root` while protecting shared atlases,
 * shared materials, shared geometries, and `envMap`s by default.
 *
 * Safe against double disposal, cyclic references, shared atlas textures, and missing fields.
 *
 * @param {object | null | undefined} root Three.js `Object3D` root (e.g. chunk `Group`).
 * @param {object} [options]
 * @param {Set<any>} [options.sharedMaterials] Materials that must not be disposed.
 * @param {Set<any>} [options.sharedTextures] Textures/atlases that must not be disposed.
 * @param {Set<any>} [options.sharedGeometries] Geometries that must not be disposed.
 * @param {{ sharedMaterials?: Set<any>, sharedTextures?: Set<any>, sharedGeometries?: Set<any> }} [options.registry] Shared resource registry.
 * @param {boolean} [options.disposeGeometries=true]
 * @param {boolean} [options.disposeMaterials=true]
 * @param {boolean} [options.disposeTextures=true]
 * @param {boolean} [options.disposeBvh=true] Call `geom.disposeBoundsTree()` before `geom.dispose()`.
 * @param {boolean} [options.disposeInstanced=true] Call `instancedMesh.dispose()` when present.
 * @param {boolean} [options.disposeEnvMap=false] Keep shared `material.envMap` alive by default.
 * @param {boolean} [options.protectAtlases=true] Protect textures flagged as atlas or named `*atlas*`.
 * @param {boolean} [options.detachFromParent=false] Remove `root` from its parent after disposal.
 * @param {boolean} [options.clearChildren=false] Call `root.clear()` after disposal.
 * @returns {typeof DEFAULT_MEMORY_STATS}
 */
export function disposeObject3DDeep(root, options = {}) {
  const stats = { ...DEFAULT_MEMORY_STATS };
  if (!root || typeof root.traverse !== 'function') {
    return stats;
  }

  const {
    registry = null,
    sharedMaterials: optMats,
    sharedTextures: optTexs,
    sharedGeometries: optGeoms,
    disposeGeometries = true,
    disposeMaterials = true,
    disposeTextures = true,
    disposeBvh = true,
    disposeInstanced = true,
    disposeEnvMap = false,
    protectAtlases = true,
    detachFromParent = false,
    clearChildren = false,
  } = options;

  const sharedMats = registry?.sharedMaterials ?? optMats;
  const sharedTexs = registry?.sharedTextures ?? optTexs;
  const sharedGeoms = registry?.sharedGeometries ?? optGeoms;

  const combinedMats = registry && optMats ? new Set([...registry.sharedMaterials, ...optMats]) : sharedMats;
  const combinedTexs = registry && optTexs ? new Set([...registry.sharedTextures, ...optTexs]) : sharedTexs;
  const combinedGeoms =
    registry && optGeoms ? new Set([...registry.sharedGeometries, ...optGeoms]) : sharedGeoms;

  const handledGeoms = new Set();
  const handledMats = new Set();
  const handledTexs = new Set();

  const tryDisposeTexture = (texture, forceProtect = false) => {
    if (!disposeTextures || !isTextureLike(texture) || handledTexs.has(texture)) return;
    handledTexs.add(texture);

    const atlasProtected = protectAtlases && isAtlasTexture(texture);
    if (forceProtect || isSharedResource(texture, combinedTexs) || atlasProtected) {
      stats.texturesSkipped += 1;
      if (atlasProtected) {
        stats.atlasTexturesProtected += 1;
      }
      return;
    }

    if (typeof texture.dispose === 'function') {
      texture.dispose();
      stats.texturesDisposed += 1;
    }
  };

  const tryDisposeMaterial = (material, objProtected = false) => {
    if (!isMaterialLike(material) && typeof material?.dispose !== 'function') return;
    if (handledMats.has(material)) return;
    handledMats.add(material);

    const matShared = objProtected || isSharedResource(material, combinedMats);
    if (disposeTextures) {
      // Even when a material itself is unique, shared/atlas textures stay protected;
      // when a material is shared, do not dispose its textures either.
      collectMaterialTextures(
        material,
        (tex) => {
          tryDisposeTexture(tex, matShared);
        },
        { disposeEnvMap },
      );
    }

    if (!disposeMaterials) return;

    if (matShared) {
      stats.materialsSkipped += 1;
      return;
    }

    if (typeof material.dispose === 'function') {
      material.dispose();
      stats.materialsDisposed += 1;
    }
  };

  const tryDisposeGeometry = (geometry, objProtected = false) => {
    if (!disposeGeometries || !geometry || handledGeoms.has(geometry)) return;
    handledGeoms.add(geometry);

    if (objProtected || isSharedResource(geometry, combinedGeoms)) {
      stats.geometriesSkipped += 1;
      return;
    }

    if (disposeBvh && geometry.boundsTree && typeof geometry.disposeBoundsTree === 'function') {
      geometry.disposeBoundsTree();
      stats.bvhDisposed += 1;
    }

    if (typeof geometry.dispose === 'function') {
      geometry.dispose();
      stats.geometriesDisposed += 1;
    }
  };

  root.traverse((obj) => {
    if (!obj) return;
    stats.objectsVisited += 1;
    const objProtected = hasSharedUserDataFlag(obj);

    if (obj.geometry) {
      tryDisposeGeometry(obj.geometry, objProtected);
    }

    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) {
          tryDisposeMaterial(mat, objProtected);
        }
      } else {
        tryDisposeMaterial(obj.material, objProtected);
      }
    }

    if (disposeInstanced && obj.isInstancedMesh && typeof obj.dispose === 'function' && !objProtected) {
      obj.dispose();
      stats.instancedMeshesDisposed += 1;
    }
  });

  if (clearChildren && typeof root.clear === 'function') {
    root.clear();
  }
  if (detachFromParent && typeof root.removeFromParent === 'function') {
    root.removeFromParent();
  }

  return stats;
}

/**
 * Integrated streaming chunk loader combining MIT `fflate` decompression fallback,
 * `mitt` typed events, `nanostores` reactive telemetry, and shared-atlas-safe disposal.
 */
export class FastChunkLoader {
  /**
   * @param {object} [options]
   * @param {import('mitt').Emitter<CityEventMap>} [options.events]
   * @param {ReturnType<typeof createCityTelemetryStores>} [options.telemetry]
   * @param {ReturnType<typeof createSharedResourceRegistry>} [options.sharedRegistry]
   * @param {string} [options.initialDistrict='']
   * @param {boolean} [options.preferNativeStream=false]
   * @param {typeof fetch} [options.fetchImpl]
   */
  constructor(options = {}) {
    this.events = options.events ?? createCityEventBus();
    this.telemetry =
      options.telemetry ??
      createCityTelemetryStores({
        events: this.events,
        initialDistrict: options.initialDistrict ?? '',
      });
    this.sharedRegistry = options.sharedRegistry ?? createSharedResourceRegistry();
    this.preferNativeStream = Boolean(options.preferNativeStream);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;

    /** @type {Map<string, any>} */
    this.chunkDataCache = new Map();
    /** @type {Map<string, Promise<any>>} */
    this._inFlight = new Map();
    /** @type {AbortController} */
    this._abortController = new AbortController();
    this._disposed = false;
  }

  /**
   * Protects shared materials, textures, atlases, or geometries from disposal during chunk unload.
   *
   * @param {unknown} source
   */
  registerSharedResources(source) {
    return this.sharedRegistry.protect(source);
  }

  /**
   * Fetches and decodes a chunk bundle (e.g. `chunks_core.json` / `chunks_rest.json` or `.gz`).
   * Automatically uses `priority: 'low'` for non-core background bundles.
   *
   * @param {string} bundleName
   * @param {string} url
   * @param {object} [options]
   * @param {string} [options.fallbackUrl]
   * @param {'high' | 'low' | 'auto'} [options.priority]
   * @param {number} [options.timeoutMs]
   */
  async loadBundle(bundleName, url, options = {}) {
    if (this._disposed) {
      throw new Error(`FastChunkLoader is disposed; cannot load bundle "${bundleName}"`);
    }

    const dedupeKey = `bundle:${bundleName}`;
    if (this._inFlight.has(dedupeKey)) {
      return this._inFlight.get(dedupeKey);
    }

    const priority = options.priority ?? (bundleName === 'core' ? undefined : 'low');
    const promise = fetchChunkJson(url, {
      fallbackUrl: options.fallbackUrl,
      priority,
      timeoutMs: options.timeoutMs,
      preferNativeStream: this.preferNativeStream,
      signal: this._abortController.signal,
      fetchImpl: this.fetchImpl,
    })
      .then((res) => {
        const entries =
          res.data && typeof res.data === 'object' && !Array.isArray(res.data)
            ? Object.entries(res.data)
            : [];
        for (const [k, v] of entries) {
          this.chunkDataCache.set(k, v);
        }
        this.events.emit('bundle:loaded', {
          bundle: bundleName,
          url: res.url,
          chunkCount: entries.length,
          byteLength: res.byteLength,
          decompressedBytes: res.decompressedBytes,
          compressed: res.compressed,
          decodeMs: res.decodeMs,
          timestamp: nowEpochMs(),
        });
        return res;
      })
      .finally(() => {
        this._inFlight.delete(dedupeKey);
      });

    this._inFlight.set(dedupeKey, promise);
    return promise;
  }

  /**
   * Fetches and decodes a single chunk, emitting typed lifecycle events and deduplicating in-flight requests.
   *
   * @param {string} key
   * @param {string} url
   * @param {object} [options]
   * @param {string} [options.fallbackUrl]
   * @param {string} [options.district]
   * @param {'high' | 'low' | 'auto'} [options.priority]
   * @param {number} [options.timeoutMs]
   */
  async loadChunk(key, url, options = {}) {
    if (this._disposed) {
      throw new Error(`FastChunkLoader is disposed; cannot load chunk "${key}"`);
    }

    if (this.chunkDataCache.has(key)) {
      const cached = this.chunkDataCache.get(key);
      this.telemetry.registerLoadedChunk(key);
      if (options.district) {
        this.telemetry.setActiveDistrict(options.district, { chunkKey: key });
      }
      this.events.emit('chunk:loaded', {
        key,
        byteLength: 0,
        decompressedBytes: 0,
        compressed: false,
        decodeMs: 0,
        ...(options.district ? { district: options.district } : {}),
        timestamp: nowEpochMs(),
      });
      return cached;
    }

    const dedupeKey = `chunk:${key}`;
    if (this._inFlight.has(dedupeKey)) {
      return this._inFlight.get(dedupeKey);
    }

    this.events.emit('chunk:loading', {
      key,
      url,
      source: 'chunk',
      timestamp: nowEpochMs(),
    });

    const promise = fetchChunkJson(url, {
      fallbackUrl: options.fallbackUrl,
      priority: options.priority,
      timeoutMs: options.timeoutMs,
      preferNativeStream: this.preferNativeStream,
      signal: this._abortController.signal,
      fetchImpl: this.fetchImpl,
    })
      .then((res) => {
        this.chunkDataCache.set(key, res.data);
        this.telemetry.registerLoadedChunk(key);
        if (options.district) {
          this.telemetry.setActiveDistrict(options.district, { chunkKey: key });
        }
        this.events.emit('chunk:loaded', {
          key,
          byteLength: res.byteLength,
          decompressedBytes: res.decompressedBytes,
          compressed: res.compressed,
          decodeMs: res.decodeMs,
          ...(options.district ? { district: options.district } : {}),
          timestamp: nowEpochMs(),
        });
        return res.data;
      })
      .catch((err) => {
        this.events.emit('chunk:error', {
          key,
          url,
          error: err,
          timestamp: nowEpochMs(),
        });
        throw err;
      })
      .finally(() => {
        this._inFlight.delete(dedupeKey);
      });

    this._inFlight.set(dedupeKey, promise);
    return promise;
  }

  /**
   * Unloads a chunk by disposing its Three.js Object3D subtree safely (preserving shared atlases),
   * updating reactive telemetry, and emitting `'chunk:unloaded'`.
   *
   * @param {string} key
   * @param {object | null | undefined} root
   * @param {object} [options]
   * @param {boolean} [options.evictData=false] Also remove raw JSON data from `chunkDataCache`.
   * @param {boolean} [options.detachFromParent=true] Remove `root` from its parent group.
   */
  unloadChunk(key, root, options = {}) {
    const { evictData = false, detachFromParent = true, ...disposeOpts } = options;
    const stats = this.sharedRegistry.disposeObject3DDeep(root, {
      detachFromParent,
      ...disposeOpts,
    });
    if (evictData) {
      this.chunkDataCache.delete(key);
    }
    this.telemetry.recordDisposalStats(stats);
    this.telemetry.unregisterLoadedChunk(key);
    this.events.emit('chunk:unloaded', {
      key,
      geometriesDisposed: stats.geometriesDisposed,
      materialsDisposed: stats.materialsDisposed,
      texturesDisposed: stats.texturesDisposed,
      timestamp: nowEpochMs(),
    });
    return stats;
  }

  /**
   * Disposes loader resources, cancels in-flight fetches, clears caches, and removes all `mitt` listeners.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._abortController.abort();
    this._inFlight.clear();
    this.chunkDataCache.clear();
    this.events.clear();
    this.sharedRegistry.clear();
  }
}

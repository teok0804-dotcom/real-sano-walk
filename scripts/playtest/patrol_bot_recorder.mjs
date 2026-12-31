#!/usr/bin/env node
/**
 * Automated Patrol Bot Video Recorder & Photo-vs-3D Comparison Generator
 *
 * Uses Node 22 native WebSocket + fetch against Chrome DevTools Protocol (CDP),
 * pipes JPEG frames into Playwright's static ffmpeg-linux (VP9 .webm < 20MB),
 * and stitches 1:1 side-by-side [Real Photo | 3D Patrol Frame] JPG strips via Jimp.
 *
 * Zero edits to src/, public/, tests/, or corridor_camera_stops.json required.
 *
 * Examples:
 *   node scripts/playtest/patrol_bot_recorder.mjs --dry-run --corridor=all
 *   node scripts/playtest/patrol_bot_recorder.mjs --corridor=01 --max-stops=2
 *   node scripts/playtest/patrol_bot_recorder.mjs --corridor=honcho --mode=auto
 *   node scripts/playtest/patrol_bot_recorder.mjs --url=http://127.0.0.1:4173 --corridor=01,09 --mode=stops
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Jimp, loadFont, measureText, ResizeStrategy } from 'jimp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB guard
const DEFAULT_STOPS_FILE = path.join(REPO_ROOT, 'scripts/playtest/corridor_camera_stops.json');
const DEFAULT_VIDEOS_DIR = path.join(REPO_ROOT, 'scripts/playtest/patrol_videos');
const DEFAULT_COMPARISONS_DIR = path.join(REPO_ROOT, 'scripts/playtest/patrol_comparisons');
const PHOTO_SEARCH_DIRS = [
  path.join(REPO_ROOT, 'scripts/.cache/townphoto'),
  path.join(REPO_ROOT, 'scripts/.cache/wikimedia'),
  path.join(REPO_ROOT, 'scripts/.cache/ref_photos'),
];

const CHROME_CANDIDATES = [
  '/opt/ms-playwright/chromium-1255/chrome-linux64/chrome',
  '/opt/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const FFMPEG_CANDIDATES = [
  '/opt/ms-playwright/ffmpeg-1013/ffmpeg-linux',
  'ffmpeg',
];

// Bidirectional alias table matching the interface contract with src/engine/patrolTourBot.js
const ROUTE_ALIASES = [
  { num: '01', alias: 'station', corridor: '01_station' },
  { num: '02', alias: 'ekimae_east', corridor: '02_ekimae_east' },
  { num: '03', alias: 'ekimae_west', corridor: '03_ekimae_west' },
  { num: '04', alias: 'cityhall', corridor: '04_cityhall_takasago' },
  { num: '05', alias: 'aisatsu', corridor: '05_aisatsu_mikazuki' },
  { num: '06', alias: 'yorozu', corridor: '06_yorozucho_tono' },
  { num: '07', alias: 'honcho', corridor: '07_honcho' },
  { num: '08', alias: 'oomachi', corridor: '08_oomachi' },
  { num: '09', alias: 'daishi', corridor: '09_daishi_kanai' },
  { num: '10', alias: 'oiwai', corridor: '10_oiwai_kanaya' },
  { num: '11', alias: 'tenmyo', corridor: '11_tenmyo' },
  { num: '12', alias: 'taisho', corridor: '12_taisho_shiroyama' },
];

const CORRIDOR_BY_KEY = new Map();
for (const entry of ROUTE_ALIASES) {
  CORRIDOR_BY_KEY.set(entry.num, [entry]);
  CORRIDOR_BY_KEY.set(String(Number(entry.num)), [entry]);
  CORRIDOR_BY_KEY.set(entry.alias, [entry]);
  CORRIDOR_BY_KEY.set(entry.corridor, [entry]);
}
CORRIDOR_BY_KEY.set(
  'ekimae',
  ROUTE_ALIASES.filter((r) => r.num === '02' || r.num === '03')
);

// ---------- CLI Parsing ----------

function parseArgs(argv) {
  const opts = {
    corridor: '01',
    mode: 'auto', // auto | bot | stops
    url: null,
    dryRun: false,
    width: 960,
    height: 540,
    fps: 4,
    framesPerStop: 2,
    maxStops: Infinity,
    settleMs: 1200,
    botTimeoutMs: 45000,
    maxBotDurationMs: 120000,
    shotTimeoutMs: 45000,
    crf: 32,
    reloadEachStop: false,
    skipComparisons: false,
    allPhotos: false,
    stopsFile: DEFAULT_STOPS_FILE,
    outVideos: DEFAULT_VIDEOS_DIR,
    outComparisons: DEFAULT_COMPARISONS_DIR,
    chrome: process.env.CHROME_PATH || null,
    ffmpeg: process.env.FFMPEG_PATH || null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--dry-run') {
      opts.dryRun = true;
      continue;
    }
    if (arg === '--reload-each-stop') {
      opts.reloadEachStop = true;
      continue;
    }
    if (arg === '--skip-comparisons') {
      opts.skipComparisons = true;
      continue;
    }
    if (arg === '--all-photos') {
      opts.allPhotos = true;
      continue;
    }

    const eqIdx = arg.indexOf('=');
    const key = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
    const rawVal = eqIdx >= 0 ? arg.slice(eqIdx + 1) : argv[i + 1];
    const advance = eqIdx < 0 ? 1 : 0;

    switch (key) {
      case '--corridor':
      case '--route':
        opts.corridor = String(rawVal ?? '01').trim();
        i += advance;
        break;
      case '--mode':
        opts.mode = String(rawVal ?? 'auto').trim().toLowerCase();
        i += advance;
        break;
      case '--url':
        opts.url = String(rawVal ?? '').trim();
        i += advance;
        break;
      case '--width':
        opts.width = Math.max(320, Number(rawVal) || 960);
        i += advance;
        break;
      case '--height':
        opts.height = Math.max(240, Number(rawVal) || 540);
        i += advance;
        break;
      case '--fps':
        opts.fps = Math.max(1, Number(rawVal) || 4);
        i += advance;
        break;
      case '--frames-per-stop':
        opts.framesPerStop = Math.max(1, Math.min(30, Number(rawVal) || 2));
        i += advance;
        break;
      case '--max-stops': {
        const n = Number(rawVal);
        opts.maxStops = Number.isFinite(n) && n > 0 ? Math.floor(n) : Infinity;
        i += advance;
        break;
      }
      case '--settle-ms':
        opts.settleMs = Math.max(0, Number(rawVal) || 0);
        i += advance;
        break;
      case '--bot-timeout-ms':
      case '--timeout-ms':
        opts.botTimeoutMs = Math.max(3000, Number(rawVal) || 45000);
        i += advance;
        break;
      case '--max-bot-duration-ms':
        opts.maxBotDurationMs = Math.max(5000, Number(rawVal) || 120000);
        i += advance;
        break;
      case '--shot-timeout-ms':
        opts.shotTimeoutMs = Math.max(3000, Number(rawVal) || 25000);
        i += advance;
        break;
      case '--crf':
        opts.crf = Math.max(18, Math.min(50, Number(rawVal) || 32));
        i += advance;
        break;
      case '--stops-file':
        opts.stopsFile = path.resolve(REPO_ROOT, String(rawVal));
        i += advance;
        break;
      case '--out-videos':
        opts.outVideos = path.resolve(REPO_ROOT, String(rawVal));
        i += advance;
        break;
      case '--out-comparisons':
        opts.outComparisons = path.resolve(REPO_ROOT, String(rawVal));
        i += advance;
        break;
      case '--chrome':
        opts.chrome = String(rawVal);
        i += advance;
        break;
      case '--ffmpeg':
        opts.ffmpeg = String(rawVal);
        i += advance;
        break;
      default:
        if (arg.startsWith('--')) {
          throw new Error(`Unknown flag: ${arg}. Run with --help for usage.`);
        }
        break;
    }
  }

  if (!['auto', 'bot', 'stops'].includes(opts.mode)) {
    throw new Error(`Invalid --mode="${opts.mode}". Expected auto, bot, or stops.`);
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: node scripts/playtest/patrol_bot_recorder.mjs [options]

Options:
  --corridor=01..12|all|<alias>  Comma-separated corridors or aliases (default: 01)
                                 Aliases: station, ekimae, ekimae_west, cityhall,
                                 aisatsu, yorozu, honcho, oomachi, daishi, oiwai,
                                 tenmyo, taisho, all
  --mode=auto|bot|stops          auto (default): try ?bot=1 first, fall back to stops
                                 bot: require window.__sanoPatrolState
                                 stops: walk corridor_camera_stops.json directly
  --url=<baseUrl>                Use running server URL (or data:... smoke URL)
                                 instead of launching ephemeral vite preview on dist/
  --dry-run                      Resolve stops & photo_refs without launching Chrome
  --width=960 --height=540       Viewport size (default: 960x540)
  --fps=4                        Output VP9 WebM framerate (default: 4)
  --frames-per-stop=2            Frames captured per stop in stops mode (default: 2)
  --max-stops=<n>                Limit stops recorded per corridor
  --settle-ms=1200               Wait after stop navigation/teleport (default: 1200)
  --bot-timeout-ms=45000         Initial scene load timeout (default: 45000)
  --crf=32                       VP9 CRF quality (default: 32, target < 20MB)
  --reload-each-stop             Full page reload per stop instead of teleportTo
  --skip-comparisons             Skip generating Jimp side-by-side JPG strips
  --all-photos                   Generate comparison JPG for every photo_ref per stop
  --out-videos=<dir>             Default: scripts/playtest/patrol_videos
  --out-comparisons=<dir>        Default: scripts/playtest/patrol_comparisons
  --stops-file=<path>            Default: scripts/playtest/corridor_camera_stops.json
  --chrome=<path> --ffmpeg=<path> Override auto-detected binaries
`);
}

// ---------- Helpers ----------

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveBinary(explicit, candidates, label) {
  if (explicit) {
    if (fs.existsSync(explicit)) return explicit;
    const which = spawnSync('which', [explicit], { encoding: 'utf8' });
    if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
    throw new Error(`Explicit ${label} binary not found: ${explicit}`);
  }
  for (const c of candidates) {
    if (path.isAbsolute(c)) {
      if (fs.existsSync(c)) return c;
    } else {
      const which = spawnSync('which', [c], { encoding: 'utf8' });
      if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
    }
  }
  throw new Error(`Could not find ${label} binary. Tried: ${candidates.join(', ')}`);
}

function getBinaryVersion(bin, args = ['--version']) {
  try {
    const res = spawnSync(bin, args, { encoding: 'utf8', timeout: 5000 });
    const first = `${res.stdout || ''}${res.stderr || ''}`.split(/\r?\n/).find((l) => l.trim());
    return first ? first.trim() : 'unknown';
  } catch {
    return 'unknown';
  }
}

function getJimpVersion() {
  try {
    const pkgPath = path.join(REPO_ROOT, 'node_modules/jimp/package.json');
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || 'unknown';
  } catch {
    return 'unknown';
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function resolveCorridorSelection(spec) {
  const lower = String(spec || '01').toLowerCase().trim();
  if (lower === 'all') {
    return [...ROUTE_ALIASES];
  }
  const tokens = lower.split(',').map((t) => t.trim()).filter(Boolean);
  const selected = [];
  const seen = new Set();
  for (const tok of tokens) {
    const entries = CORRIDOR_BY_KEY.get(tok);
    if (!entries) {
      const valid = ROUTE_ALIASES.map((r) => `${r.num}|${r.alias}`).join(', ');
      throw new Error(`Unknown corridor/alias "${tok}". Valid: all, ekimae, ${valid}`);
    }
    for (const entry of entries) {
      if (!seen.has(entry.corridor)) {
        seen.add(entry.corridor);
        selected.push(entry);
      }
    }
  }
  return selected;
}

function resolvePhotoPath(photoRef) {
  if (!photoRef) return null;
  const raw = String(photoRef).trim();
  if (!raw) return null;

  // 1. Exact path (relative to repo root or absolute)
  const direct = path.isAbsolute(raw) ? raw : path.join(REPO_ROOT, raw);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;

  // 2. Basename lookup across known cache directories
  const base = path.basename(raw);
  for (const dir of PHOTO_SEARCH_DIRS) {
    const candidate = path.join(dir, base);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function toAscii(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateToWidth(font, text, maxPx) {
  const clean = toAscii(text);
  if (!clean) return '';
  if (measureText(font, clean) <= maxPx) return clean;
  let out = clean;
  while (out.length > 4 && measureText(font, `${out}...`) > maxPx) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function buildUrl(baseUrl, params) {
  if (baseUrl.startsWith('data:') || baseUrl.startsWith('about:')) {
    return baseUrl;
  }
  const u = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) {
      u.searchParams.set(k, String(v));
    }
  }
  return u.toString();
}

function videoFileName(entry) {
  return `corridor_${entry.corridor}.webm`;
}

function fmtBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------- Ephemeral Vite Preview Server ----------

async function startVitePreviewServer() {
  const distDir = path.join(REPO_ROOT, 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(
      'dist/index.html not found. Run `npx vite build` first or pass --url=<baseUrl>.'
    );
  }
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const localVite = path.join(REPO_ROOT, 'node_modules/.bin/vite');
  const cmd = fs.existsSync(localVite) ? localVite : 'npx';
  const args = fs.existsSync(localVite)
    ? ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1']
    : ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
  const proc = spawn(cmd, args, {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  let stderrBuf = '';
  proc.stderr?.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`vite preview exited early (${proc.exitCode}): ${stderrBuf}`);
    }
    try {
      const res = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
      if (res.ok || res.status === 304) {
        return { proc, baseUrl, port };
      }
    } catch {
      // retry until ready
    }
    await sleep(250);
  }

  killProcessGraceful(proc);
  throw new Error(`Timed out waiting for vite preview at ${baseUrl}. stderr: ${stderrBuf}`);
}

function sendSignalToGroup(proc, sig) {
  if (!proc || !proc.pid) return false;
  try {
    process.kill(-proc.pid, sig);
    return true;
  } catch {
    try {
      proc.kill(sig);
      return true;
    } catch {
      return false;
    }
  }
}

function killProcessGraceful(proc) {
  if (!proc || proc.exitCode !== null) return;
  try {
    proc.stdout?.destroy();
    proc.stderr?.destroy();
  } catch {
    // ignore
  }
  sendSignalToGroup(proc, 'SIGTERM');
  proc.unref?.();
  const timer = setTimeout(() => {
    if (proc.exitCode === null) {
      sendSignalToGroup(proc, 'SIGKILL');
    }
  }, 1500);
  timer.unref?.();
}

// ---------- Direct CDP Client (Node 22 native WebSocket) ----------

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`CDP WebSocket connection timeout: ${this.wsUrl}`));
      }, 15000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err.error || new Error('CDP WebSocket error'));
      });
      ws.addEventListener('message', (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.error) {
              p.reject(new Error(`CDP ${p.method} error: ${msg.error.message || JSON.stringify(msg.error)}`));
            } else {
              p.resolve(msg.result);
            }
          } else if (msg.method) {
            const handlers = this.eventHandlers.get(msg.method);
            if (handlers) {
              for (const fn of handlers) {
                try {
                  fn(msg.params);
                } catch {
                  // ignore listener errors
                }
              }
            }
          }
        } catch {
          // ignore malformed messages
        }
      });
      ws.addEventListener('close', () => {
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('CDP WebSocket closed'));
        }
        this.pending.clear();
      });
    });
  }

  on(eventName, handler) {
    if (!this.eventHandlers.has(eventName)) {
      this.eventHandlers.set(eventName, []);
    }
    this.eventHandlers.get(eventName).push(handler);
  }

  send(method, params = {}, timeoutMs = 45000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP socket not open when calling ${method}`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after ${timeoutMs}ms: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJson(expression, timeoutMs = 60000) {
    const res = await this.send(
      'Runtime.evaluate',
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
      },
      timeoutMs
    );
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Unknown JS exception';
      throw new Error(`Runtime.evaluate exception: ${desc}`);
    }
    return res.result?.value;
  }

  async captureJpegWithRetry({ quality = 82, retries = 3, timeoutMs = 45000 } = {}) {
    let lastErr;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const res = await this.send(
          'Page.captureScreenshot',
          { format: 'jpeg', quality, fromSurface: true },
          timeoutMs
        );
        if (!res?.data) throw new Error('Empty screenshot payload');
        return Buffer.from(res.data, 'base64');
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await sleep(400 * attempt);
        }
      }
    }
    throw lastErr;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchChrome(chromeBin, { width, height }) {
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sano-patrol-chrome-'));
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader-webgl',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--mute-audio',
    `--window-size=${width},${height}`,
    `--remote-debugging-port=${cdpPort}`,
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];

  const proc = spawn(chromeBin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  let stderrBuf = '';
  proc.stderr?.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  const listUrl = `http://127.0.0.1:${cdpPort}/json/list`;
  const deadline = Date.now() + 20000;
  let target = null;

  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
      throw new Error(`Chrome exited early (${proc.exitCode}): ${stderrBuf}`);
    }
    try {
      const res = await fetch(listUrl, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const targets = await res.json();
        target = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (target) break;
      }
    } catch {
      // retry
    }
    await sleep(200);
  }

  if (!target) {
    killProcessGraceful(proc);
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`Timed out waiting for CDP target at ${listUrl}. stderr: ${stderrBuf}`);
  }

  const cdp = new CdpSession(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const consoleErrors = [];
  cdp.on('Runtime.exceptionThrown', (params) => {
    const d = params?.exceptionDetails;
    consoleErrors.push(`[exception] ${d?.exception?.description || d?.text || 'error'}`);
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params?.type === 'error') {
      const msg = (params.args || [])
        .map((a) => a.value ?? a.description ?? a.type)
        .join(' ');
      consoleErrors.push(`[console.error] ${msg}`);
    }
  });
  cdp.on('Log.entryAdded', (params) => {
    if (params?.entry?.level === 'error') {
      consoleErrors.push(`[log.error] ${params.entry.text}`);
    }
  });

  const cleanup = () => {
    cdp.close();
    killProcessGraceful(proc);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  return { proc, cdp, userDataDir, consoleErrors, cleanup };
}

// ---------- FFmpeg VP9 WebM Pipe ----------

function startFfmpegPipe(ffmpegBin, outPath, { fps, crf }) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const args = [
    '-y',
    '-loglevel',
    'warning',
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    '-c:v',
    'libvpx-vp9',
    '-b:v',
    '0',
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-deadline',
    'realtime',
    '-cpu-used',
    '4',
    '-an',
    '-f',
    'webm',
    outPath,
  ];

  const proc = spawn(ffmpegBin, args, {
    stdio: ['pipe', 'ignore', 'pipe'],
  });

  let stderrBuf = '';
  proc.stderr?.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  let frameCount = 0;
  let closed = false;
  let pipeError = null;
  let exitError = null;
  let exitCode = null;

  proc.stdin.on('error', (err) => {
    pipeError = err;
  });

  const exitPromise = new Promise((resolve) => {
    proc.on('error', (err) => {
      exitError = err;
      resolve({ code: -1, stderrBuf });
    });
    proc.on('close', (code) => {
      exitCode = code;
      if (code !== 0 && !exitError) {
        exitError = new Error(`ffmpeg exited with code ${code}: ${stderrBuf}`);
      }
      resolve({ code, stderrBuf });
    });
  });

  const writeFrame = async (jpegBuffer) => {
    if (closed) throw new Error('ffmpeg pipe already closed');
    if (exitError) throw exitError;
    if (pipeError) throw new Error(`ffmpeg stdin error: ${pipeError.message} (${stderrBuf})`);
    frameCount += 1;
    const ok = proc.stdin.write(jpegBuffer);
    if (!ok) {
      await Promise.race([
        new Promise((resolve) => proc.stdin.once('drain', resolve)),
        exitPromise,
      ]);
      if (exitError) throw exitError;
      if (pipeError) throw new Error(`ffmpeg stdin error: ${pipeError.message} (${stderrBuf})`);
    }
  };

  const finish = async () => {
    if (!closed) {
      closed = true;
      try {
        proc.stdin.end();
      } catch {
        // ignore if already destroyed/closed
      }
    }
    await exitPromise;
    if (exitCode !== 0 || exitError) {
      throw exitError || new Error(`ffmpeg exited with code ${exitCode}: ${stderrBuf}`);
    }
    const stats = fs.statSync(outPath);
    return { frameCount, bytes: stats.size, stderrBuf };
  };

  const abort = () => {
    closed = true;
    try {
      proc.stdin.destroy();
    } catch {
      // ignore
    }
    killProcessGraceful(proc);
  };

  return { writeFrame, finish, abort, getFrameCount: () => frameCount };
}

// ---------- Jimp 1:1 Side-by-Side Comparison Strip ----------

let cachedFonts = null;
async function getJimpFonts() {
  if (cachedFonts) return cachedFonts;
  try {
    const fonts = await import('@jimp/plugin-print/fonts');
    const [headerFont, footerFont] = await Promise.all([
      loadFont(fonts.SANS_16_WHITE),
      loadFont(fonts.SANS_14_BLACK),
    ]);
    cachedFonts = { headerFont, footerFont };
  } catch {
    cachedFonts = { headerFont: null, footerFont: null };
  }
  return cachedFonts;
}

async function stitchComparisonStrip({
  realPhotoPath,
  frameBuffer,
  outPath,
  stop,
  photoRefLabel,
  actualPose,
}) {
  const panelW = 640;
  const panelH = 480;
  const gap = 8;
  const headerH = 42;
  const footerH = 52;
  const totalW = panelW * 2 + gap * 3;
  const totalH = headerH + panelH + footerH;

  const canvas = new Jimp({ width: totalW, height: totalH, color: 0x0f172aff });
  const matteLeft = new Jimp({ width: panelW, height: panelH, color: 0x161c26ff });
  const matteRight = new Jimp({ width: panelW, height: panelH, color: 0x161c26ff });

  const realImg = await Jimp.read(realPhotoPath);
  realImg.contain({ w: panelW, h: panelH, mode: ResizeStrategy.BILINEAR });
  matteLeft.composite(realImg, 0, 0);

  const botImg = await Jimp.read(frameBuffer);
  botImg.contain({ w: panelW, h: panelH, mode: ResizeStrategy.BILINEAR });
  matteRight.composite(botImg, 0, 0);

  canvas.composite(matteLeft, gap, headerH);
  canvas.composite(matteRight, panelW + gap * 2, headerH);

  // Crisp light footer bar for readable metadata
  const footerBar = new Jimp({ width: totalW, height: footerH, color: 0xe2e8f0ff });
  canvas.composite(footerBar, 0, headerH + panelH);

  // Subtle vertical divider in header
  const divider = new Jimp({ width: 2, height: headerH - 16, color: 0x334155ff });
  canvas.composite(divider, panelW + gap + Math.floor(gap / 2) - 1, 8);

  const { headerFont, footerFont } = await getJimpFonts();
  const pose = actualPose || stop;
  const yawNum = Number(pose.yaw ?? 0);
  const pitchNum = Number(pose.pitch ?? 0);
  const xNum = Number(pose.x ?? 0);
  const zNum = Number(pose.z ?? 0);
  const targetIds = Array.isArray(stop.target_b_ids) ? stop.target_b_ids.join(',') : '-';

  if (headerFont) {
    const leftTitle = truncateToWidth(
      headerFont,
      `REAL PHOTO: ${path.basename(realPhotoPath)}`,
      panelW - 12
    );
    const rightTitle = truncateToWidth(
      headerFont,
      `PATROL 3D: ${stop.id}`,
      panelW - 12
    );
    canvas.print({ font: headerFont, x: gap + 6, y: 12, text: leftTitle });
    canvas.print({ font: headerFont, x: panelW + gap * 2 + 6, y: 12, text: rightTitle });
  }

  if (footerFont) {
    const line1 = truncateToWidth(
      footerFont,
      `stop=${stop.id}  corridor=${stop.corridor}  pos=(x=${xNum.toFixed(1)}, z=${zNum.toFixed(1)})  yaw=${yawNum.toFixed(3)}  pitch=${pitchNum.toFixed(3)}`,
      totalW - 24
    );
    const line2 = truncateToWidth(
      footerFont,
      `target_b_ids=[${targetIds}]  photo_ref=${photoRefLabel || realPhotoPath}`,
      totalW - 24
    );
    canvas.print({ font: footerFont, x: 12, y: headerH + panelH + 8, text: line1 });
    canvas.print({ font: footerFont, x: 12, y: headerH + panelH + 28, text: line2 });
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const jpgBuf = await canvas.getBuffer('image/jpeg', { quality: 88 });
  fs.writeFileSync(outPath, jpgBuf);
  return { path: outPath, bytes: jpgBuf.length, width: totalW, height: totalH };
}

// ---------- Scene Wait & Frame Helpers ----------

async function waitForPageAndScene(cdp, { isDataUrl, timeoutMs, waitForChunks = true }) {
  const deadline = Date.now() + timeoutMs;

  // 1. Wait for DOM readyState complete
  while (Date.now() < deadline) {
    try {
      const state = await cdp.evalJson('document.readyState', 60000);
      if (state === 'complete' || state === 'interactive') {
        if (state === 'complete') break;
      }
    } catch {
      // navigation in progress
    }
    await sleep(250);
  }

  if (isDataUrl) {
    await sleep(300);
    return { kind: 'data', hasBot: false, hasApp: false };
  }

  // 2. Wait for WebGL canvas + either __sanoPatrolState or __SANO_WALK__ (or #boot-progress.done)
  let info = { hasCanvas: false, hasBot: false, hasApp: false, bootDone: false, queuedChunks: -1 };
  while (Date.now() < deadline) {
    try {
      info = await cdp.evalJson(`(() => {
        const c = document.querySelector('canvas');
        const pw = document.getElementById('boot-progress');
        const sw = window.__SANO_WALK__;
        const bot = window.__sanoPatrolState;
        const stats = sw?.getRenderStats ? sw.getRenderStats() : null;
        return {
          hasCanvas: Boolean(c && c.width > 0 && c.height > 0),
          hasBot: Boolean(bot && typeof bot === 'object'),
          hasApp: Boolean(sw && typeof sw === 'object'),
          bootDone: Boolean(pw && pw.classList.contains('done')),
          queuedChunks: stats ? stats.queuedChunks : -1,
          drawCalls: stats ? stats.drawCalls : -1,
          loadedChunks: stats ? stats.loadedChunks : -1,
        };
      })()`, 60000);

      if (info.hasBot || (info.hasApp && (info.bootDone || !waitForChunks))) {
        break;
      }
    } catch {
      // still booting
    }
    await sleep(400);
  }

  // 3. Give chunk streaming a bounded window to settle under SwiftShader
  if (info.hasApp && waitForChunks) {
    const chunkDeadline = Math.min(deadline, Date.now() + 12000);
    while (Date.now() < chunkDeadline) {
      try {
        const q = await cdp.evalJson(
          `window.__SANO_WALK__?.getRenderStats ? window.__SANO_WALK__.getRenderStats().queuedChunks : 0`,
          60000
        );
        if (q === 0) break;
      } catch {
        break;
      }
      await sleep(350);
    }
  }

  return info;
}

async function waitAnimationFrames(cdp, count = 3) {
  try {
    await cdp.evalJson(
      `new Promise((resolve) => {
        let n = ${count};
        const step = () => {
          if (--n <= 0) return resolve(true);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      })`,
      60000
    );
  } catch {
    await sleep(300);
  }
}

async function teleportInPage(cdp, stop) {
  try {
    const ok = await cdp.evalJson(`(() => {
      const sw = window.__SANO_WALK__;
      if (!sw?.character?.teleportTo) return false;
      const mode = ${JSON.stringify(stop.mode || 'first')};
      if (typeof sw.character.setCameraMode === 'function') {
        sw.character.setCameraMode(mode);
      } else if ('cameraMode' in sw.character) {
        sw.character.cameraMode = mode;
      }
      sw.character.teleportTo(${Number(stop.x)}, ${Number(stop.z)}, ${Number(stop.yaw)}, ${Number(stop.pitch ?? 0)});
      if (sw.cityManager?.updateStreaming) {
        sw.cityManager.updateStreaming(${Number(stop.x)}, ${Number(stop.z)});
      }
      return true;
    })()`, 60000);
    return Boolean(ok);
  } catch {
    return false;
  }
}

// ---------- Corridor Recording Workflows ----------

async function recordCorridorBotMode({
  cdp,
  ffmpegBin,
  entry,
  stops,
  baseUrl,
  opts,
  warnings,
}) {
  const outVideoPath = path.join(opts.outVideos, videoFileName(entry));
  const ff = startFfmpegPipe(ffmpegBin, outVideoPath, { fps: opts.fps, crf: opts.crf });
  const comparisons = [];
  const capturedStopKeys = new Set();
  let stopsCaptured = 0;

  const stopById = new Map(stops.map((s) => [s.id, s]));
  const matchStop = (state) => {
    if (state.stopId && stopById.has(state.stopId)) return stopById.get(state.stopId);
    let best = null;
    let bestDist = Infinity;
    for (const s of stops) {
      const d = Math.hypot((state.x ?? 0) - s.x, (state.z ?? 0) - s.z);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    if (best && bestDist <= 18) return best;
    return null;
  };

  const deadline = Date.now() + opts.maxBotDurationMs;
  const frameIntervalMs = Math.max(120, Math.round(1000 / opts.fps));

  try {
    while (Date.now() < deadline) {
      const state = await cdp.evalJson('window.__sanoPatrolState || null', 60000);
      if (!state) {
        warnings.push(`[${entry.corridor}] window.__sanoPatrolState disappeared during bot run`);
        break;
      }

      const buf = await cdp.captureJpegWithRetry({ quality: 82, timeoutMs: opts.shotTimeoutMs });
      await ff.writeFrame(buf);

      const stopKey = state.stopId ?? `idx_${state.stopIndex}`;
      if (state.ready && !capturedStopKeys.has(stopKey)) {
        capturedStopKeys.add(stopKey);
        stopsCaptured += 1;

        if (!opts.skipComparisons) {
          const matched = matchStop(state);
          const refs = matched?.photo_refs?.length
            ? matched.photo_refs
            : state.nearestPhoto
              ? [state.nearestPhoto]
              : [];
          const refsToUse = opts.allPhotos ? refs : refs.slice(0, 1);

          for (const ref of refsToUse) {
            const resolved = resolvePhotoPath(ref);
            if (!resolved) {
              warnings.push(`[${entry.corridor}] Missing photo_ref for ${stopKey}: ${ref}`);
              continue;
            }
            const stopObj = matched || {
              id: stopKey,
              corridor: entry.corridor,
              x: state.x,
              z: state.z,
              yaw: state.yaw,
              pitch: state.pitch,
              target_b_ids: state.targetBIds || [],
            };
            const suffix =
              opts.allPhotos && refsToUse.length > 1
                ? `__${path.parse(resolved).name}`
                : '';
            const cmpPath = path.join(opts.outComparisons, `${stopObj.id}${suffix}.jpg`);
            const cmp = await stitchComparisonStrip({
              realPhotoPath: resolved,
              frameBuffer: buf,
              outPath: cmpPath,
              stop: stopObj,
              photoRefLabel: ref,
              actualPose: state,
            });
            comparisons.push({
              stopId: stopObj.id,
              corridor: entry.corridor,
              path: path.relative(REPO_ROOT, cmp.path),
              photoRef: ref,
              bytes: cmp.bytes,
              x: state.x,
              z: state.z,
              yaw: state.yaw,
              pitch: state.pitch,
              targetBIds: stopObj.target_b_ids || [],
            });
          }
        }

        if (stopsCaptured >= opts.maxStops) {
          break;
        }
      }

      if (state.done) break;
      await sleep(frameIntervalMs);
    }

    const ffRes = await ff.finish();
    return {
      modeUsed: 'bot',
      video: {
        corridor: entry.corridor,
        routeAlias: entry.alias,
        path: path.relative(REPO_ROOT, outVideoPath),
        bytes: ffRes.bytes,
        mb: Number((ffRes.bytes / (1024 * 1024)).toFixed(3)),
        overSizeLimit: ffRes.bytes > MAX_VIDEO_BYTES,
        frameCount: ffRes.frameCount,
        stopsCaptured,
        durationSec: Number((ffRes.frameCount / opts.fps).toFixed(2)),
        url: buildUrl(baseUrl, { bot: 1, route: entry.alias }),
      },
      comparisons,
    };
  } catch (err) {
    ff.abort();
    throw err;
  }
}

async function recordCorridorStopsMode({
  cdp,
  ffmpegBin,
  entry,
  stops,
  baseUrl,
  opts,
  warnings,
}) {
  const isDataUrl = baseUrl.startsWith('data:') || baseUrl.startsWith('about:');
  const activeStops = isDataUrl ? stops.slice(0, 1) : stops.slice(0, opts.maxStops);
  const outVideoPath = path.join(opts.outVideos, videoFileName(entry));
  const ff = startFfmpegPipe(ffmpegBin, outVideoPath, { fps: opts.fps, crf: opts.crf });
  const comparisons = [];
  let loadedOnce = false;

  try {
    for (let idx = 0; idx < activeStops.length; idx++) {
      const stop = activeStops[idx];
      let usedTeleport = false;

      if (!isDataUrl && loadedOnce && !opts.reloadEachStop) {
        usedTeleport = await teleportInPage(cdp, stop);
      }

      if (!usedTeleport) {
        const targetUrl = isDataUrl
          ? baseUrl
          : buildUrl(baseUrl, {
              x: stop.x,
              z: stop.z,
              yaw: stop.yaw,
              pitch: stop.pitch ?? 0,
              mode: stop.mode || 'first',
            });
        await cdp.send('Page.navigate', { url: targetUrl }, 60000);
        await waitForPageAndScene(cdp, {
          isDataUrl,
          timeoutMs: opts.botTimeoutMs,
          waitForChunks: !isDataUrl,
        });
        loadedOnce = true;
      }

      if (!isDataUrl) {
        // Bounded settle + animation frames so SwiftShader renders new camera pose
        if (opts.settleMs > 0) await sleep(opts.settleMs);
        await waitAnimationFrames(cdp, 3);
      } else {
        await waitAnimationFrames(cdp, 2);
      }

      let primaryFrame = null;
      for (let f = 0; f < opts.framesPerStop; f++) {
        const buf = await cdp.captureJpegWithRetry({ quality: 82, timeoutMs: opts.shotTimeoutMs });
        if (!primaryFrame) primaryFrame = buf;
        await ff.writeFrame(buf);
        if (f + 1 < opts.framesPerStop) {
          await sleep(150);
        }
      }

      if (!opts.skipComparisons && primaryFrame && stop.photo_refs?.length) {
        const refsToUse = opts.allPhotos ? stop.photo_refs : stop.photo_refs.slice(0, 1);
        for (const ref of refsToUse) {
          const resolved = resolvePhotoPath(ref);
          if (!resolved) {
            warnings.push(`[${entry.corridor}] Missing photo_ref for ${stop.id}: ${ref}`);
            continue;
          }
          const suffix =
            opts.allPhotos && refsToUse.length > 1
              ? `__${path.parse(resolved).name}`
              : '';
          const cmpPath = path.join(opts.outComparisons, `${stop.id}${suffix}.jpg`);
          const cmp = await stitchComparisonStrip({
            realPhotoPath: resolved,
            frameBuffer: primaryFrame,
            outPath: cmpPath,
            stop,
            photoRefLabel: ref,
            actualPose: stop,
          });
          comparisons.push({
            stopId: stop.id,
            corridor: entry.corridor,
            path: path.relative(REPO_ROOT, cmp.path),
            photoRef: ref,
            bytes: cmp.bytes,
            x: stop.x,
            z: stop.z,
            yaw: stop.yaw,
            pitch: stop.pitch ?? 0,
            targetBIds: stop.target_b_ids || [],
          });
        }
      }

      console.log(
        `  [${entry.corridor}] stop ${idx + 1}/${activeStops.length} ${stop.id} (${usedTeleport ? 'teleport' : 'nav'}) -> ${opts.framesPerStop} frames`
      );
    }

    const ffRes = await ff.finish();
    return {
      modeUsed: 'stops',
      video: {
        corridor: entry.corridor,
        routeAlias: entry.alias,
        path: path.relative(REPO_ROOT, outVideoPath),
        bytes: ffRes.bytes,
        mb: Number((ffRes.bytes / (1024 * 1024)).toFixed(3)),
        overSizeLimit: ffRes.bytes > MAX_VIDEO_BYTES,
        frameCount: ffRes.frameCount,
        stopsCaptured: activeStops.length,
        durationSec: Number((ffRes.frameCount / opts.fps).toFixed(2)),
        url: isDataUrl ? 'data:(smoke)' : baseUrl,
      },
      comparisons,
    };
  } catch (err) {
    ff.abort();
    throw err;
  }
}

// ---------- Main ----------

async function main() {
  const startMs = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!fs.existsSync(opts.stopsFile)) {
    throw new Error(`Stops file not found: ${opts.stopsFile}`);
  }
  const stopsDoc = JSON.parse(fs.readFileSync(opts.stopsFile, 'utf8'));
  const allStops = Array.isArray(stopsDoc.stops) ? stopsDoc.stops : [];
  const selectedCorridors = resolveCorridorSelection(opts.corridor);

  const stopsByCorridor = new Map();
  for (const entry of selectedCorridors) {
    const list = allStops.filter((s) => s.corridor === entry.corridor);
    stopsByCorridor.set(entry.corridor, list);
  }

  // Validate photo_refs across selected corridors
  let totalStops = 0;
  let totalRefs = 0;
  const missingRefs = [];
  for (const entry of selectedCorridors) {
    const list = stopsByCorridor.get(entry.corridor) || [];
    const capped = list.slice(0, opts.maxStops);
    totalStops += capped.length;
    for (const s of capped) {
      for (const ref of s.photo_refs || []) {
        totalRefs += 1;
        if (!resolvePhotoPath(ref)) {
          missingRefs.push({ corridor: entry.corridor, stopId: s.id, photoRef: ref });
        }
      }
    }
  }

  if (opts.dryRun) {
    console.log(
      `[dry-run] corridors=${selectedCorridors.length} stops=${totalStops} photo_refs=${totalRefs} missing=${missingRefs.length} mode=${opts.mode}`
    );
    for (const entry of selectedCorridors) {
      const list = (stopsByCorridor.get(entry.corridor) || []).slice(0, opts.maxStops);
      const refCount = list.reduce((a, b) => a + (b.photo_refs?.length || 0), 0);
      const missCount = missingRefs.filter((m) => m.corridor === entry.corridor).length;
      console.log(
        `  - ${entry.corridor} (alias=${entry.alias}, num=${entry.num}): ${list.length} stops, ${refCount} photo_refs, ${missCount} missing -> ${path.join('scripts/playtest/patrol_videos', videoFileName(entry))}`
      );
    }
    if (missingRefs.length > 0) {
      console.error('[dry-run] Missing photo files:');
      for (const m of missingRefs) {
        console.error(`  ${m.corridor} ${m.stopId}: ${m.photoRef}`);
      }
      process.exitCode = 1;
    }
    return;
  }

  const chromeBin = resolveBinary(opts.chrome, CHROME_CANDIDATES, 'Chrome');
  const ffmpegBin = resolveBinary(opts.ffmpeg, FFMPEG_CANDIDATES, 'ffmpeg');
  const chromeVersion = getBinaryVersion(chromeBin, ['--version']);
  const ffmpegVersion = getBinaryVersion(ffmpegBin, ['-version']);
  const jimpVersion = getJimpVersion();

  console.log(`[patrol-recorder] Chrome: ${chromeBin} (${chromeVersion})`);
  console.log(`[patrol-recorder] FFmpeg: ${ffmpegBin} (${ffmpegVersion})`);
  console.log(`[patrol-recorder] Jimp:   v${jimpVersion}`);
  console.log(
    `[patrol-recorder] Plan: ${selectedCorridors.length} corridor(s), mode=${opts.mode}, ${opts.width}x${opts.height} @ ${opts.fps}fps (crf=${opts.crf})`
  );

  let server = null;
  let chrome = null;
  const warnings = [];
  const videos = [];
  const comparisons = [];
  let effectiveModeSeen = new Set();

  const cleanupAll = () => {
    chrome?.cleanup();
    chrome = null;
    if (server?.proc) {
      killProcessGraceful(server.proc);
      server = null;
    }
  };

  process.on('SIGINT', () => {
    cleanupAll();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanupAll();
    process.exit(143);
  });

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      server = await startVitePreviewServer();
      baseUrl = server.baseUrl;
      console.log(`[patrol-recorder] Ephemeral vite preview serving dist/ at ${baseUrl}`);
    } else {
      console.log(`[patrol-recorder] Using provided URL: ${baseUrl.slice(0, 96)}${baseUrl.length > 96 ? '...' : ''}`);
    }

    chrome = await launchChrome(chromeBin, { width: opts.width, height: opts.height });
    const isDataUrl = baseUrl.startsWith('data:') || baseUrl.startsWith('about:');

    for (const entry of selectedCorridors) {
      const stops = stopsByCorridor.get(entry.corridor) || [];
      if (stops.length === 0) {
        warnings.push(`[${entry.corridor}] No stops found in ${opts.stopsFile}`);
        continue;
      }

      let useBot = false;
      if (!isDataUrl && (opts.mode === 'bot' || opts.mode === 'auto')) {
        const botUrl = buildUrl(baseUrl, { bot: 1, route: entry.alias });
        console.log(`[patrol-recorder] Probing bot mode: ${botUrl}`);
        try {
          await chrome.cdp.send('Page.navigate', { url: botUrl }, 60000);
          const info = await waitForPageAndScene(chrome.cdp, {
            isDataUrl: false,
            timeoutMs: opts.botTimeoutMs,
            waitForChunks: true,
          });

          let hasBot = Boolean(info.hasBot);
          if (!hasBot) {
            await sleep(1500);
            hasBot = Boolean(
              await chrome.cdp.evalJson(
                'Boolean(window.__sanoPatrolState && typeof window.__sanoPatrolState === "object")',
                60000
              )
            );
          }

          if (hasBot) {
            useBot = true;
          } else if (opts.mode === 'bot') {
            throw new Error(
              `--mode=bot requested, but window.__sanoPatrolState was not exposed at ${botUrl}`
            );
          } else {
            console.log(
              `  [${entry.corridor}] window.__sanoPatrolState absent -> falling back to stops mode`
            );
          }
        } catch (err) {
          if (opts.mode === 'bot') {
            throw err;
          }
          const msg = err?.message || String(err);
          warnings.push(`[${entry.corridor}] bot probe failed (${msg}) -> falling back to stops mode`);
          console.log(
            `  [${entry.corridor}] bot probe failed (${msg}) -> falling back to stops mode`
          );
          useBot = false;
        }
      }

      const result = useBot
        ? await recordCorridorBotMode({
            cdp: chrome.cdp,
            ffmpegBin,
            entry,
            stops,
            baseUrl,
            opts,
            warnings,
          })
        : await recordCorridorStopsMode({
            cdp: chrome.cdp,
            ffmpegBin,
            entry,
            stops,
            baseUrl,
            opts,
            warnings,
          });

      effectiveModeSeen.add(result.modeUsed);
      videos.push(result.video);
      comparisons.push(...result.comparisons);

      const guardTag = result.video.overSizeLimit ? ' [OVER 20MB LIMIT!]' : ' [OK < 20MB]';
      console.log(
        `  [${entry.corridor}] saved ${result.video.path} (${fmtBytes(result.video.bytes)}, ${result.video.frameCount} frames, mode=${result.modeUsed})${guardTag}`
      );
      if (result.video.overSizeLimit) {
        warnings.push(
          `[${entry.corridor}] Video exceeded 20MB guard: ${result.video.bytes} bytes`
        );
      }
    }

    fs.mkdirSync(opts.outVideos, { recursive: true });
    const manifestPath = path.join(opts.outVideos, 'last_run.json');
    const manifest = {
      generatedAt: new Date().toISOString(),
      requestedMode: opts.mode,
      modesUsed: [...effectiveModeSeen],
      baseUrl: baseUrl.startsWith('data:') ? 'data:(smoke)' : baseUrl,
      viewport: { width: opts.width, height: opts.height },
      fps: opts.fps,
      crf: opts.crf,
      maxVideoBytes: MAX_VIDEO_BYTES,
      corridorsRequested: selectedCorridors.map((c) => c.corridor),
      toolchain: {
        node: process.version,
        chrome: chromeBin,
        chromeVersion,
        ffmpeg: ffmpegBin,
        ffmpegVersion,
        jimpVersion,
      },
      videos,
      comparisons,
      consoleErrors: chrome.consoleErrors,
      warnings,
      elapsedSec: Number(((Date.now() - startMs) / 1000).toFixed(2)),
    };
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`[patrol-recorder] Manifest: ${path.relative(REPO_ROOT, manifestPath)}`);
    console.log(
      `[patrol-recorder] Done in ${manifest.elapsedSec}s — ${videos.length} video(s), ${comparisons.length} comparison(s), ${chrome.consoleErrors.length} console error(s).`
    );
  } finally {
    cleanupAll();
    await sleep(200);
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error(`[patrol-recorder] FATAL: ${err?.stack || err?.message || err}`);
    process.exit(1);
  });

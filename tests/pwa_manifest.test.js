// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Jimp } from 'jimp';
import { describe, expect, it } from 'vitest';
import {
  BASE_ICON_TARGETS,
  PROJECT_ROOT,
  discoverConfiguredIconTargets,
} from '../scripts/assets/generate_pwa_icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Standard IEEE CRC32 lookup table for validating PNG chunk integrity
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Parse and validate PNG signature, chunk CRCs, IHDR metadata, IDAT, and IEND.
 */
function parseAndValidatePng(filePath) {
  const buf = fs.readFileSync(filePath);
  expect(buf.length, `${filePath} should be > 1 KB`).toBeGreaterThan(1024);
  expect(buf.length, `${filePath} should be < 500 KB`).toBeLessThan(500 * 1024);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${filePath} has invalid PNG signature`).toBe(true);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let hasIdat = false;
  let hasIend = false;
  let chunkIndex = 0;

  while (offset < buf.length) {
    expect(offset + 12 <= buf.length, `${filePath} truncated chunk header at ${offset}`).toBe(true);
    const length = buf.readUInt32BE(offset);
    const typeBuf = buf.subarray(offset + 4, offset + 8);
    const type = typeBuf.toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    expect(dataEnd + 4 <= buf.length, `${filePath} truncated chunk ${type}`).toBe(true);

    const chunkBody = buf.subarray(offset + 4, dataEnd);
    const expectedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = crc32(chunkBody);
    expect(actualCrc, `${filePath} CRC mismatch on chunk ${type}`).toBe(expectedCrc);

    if (chunkIndex === 0) {
      expect(type, `${filePath} first chunk must be IHDR`).toBe('IHDR');
      expect(length).toBe(13);
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      hasIdat = true;
    } else if (type === 'IEND') {
      hasIend = true;
      expect(length).toBe(0);
    }

    offset = dataEnd + 4;
    chunkIndex++;
  }

  expect(hasIdat, `${filePath} missing IDAT chunk`).toBe(true);
  expect(hasIend, `${filePath} missing IEND chunk`).toBe(true);
  expect(offset, `${filePath} trailing bytes after IEND`).toBe(buf.length);

  return { width, height, bitDepth, colorType, bytes: buf.length };
}

describe('PWA manifest & icon pipeline', () => {
  it('points to the repository root', () => {
    expect(PROJECT_ROOT).toBe(ROOT);
  });

  it('generates all required base icons with valid PNG headers and exact dimensions', () => {
    for (const target of BASE_ICON_TARGETS) {
      const absPath = path.join(ROOT, target.relPath);
      expect(fs.existsSync(absPath), `Missing icon file: ${target.relPath}`).toBe(true);

      const meta = parseAndValidatePng(absPath);
      expect(meta.width, `${target.relPath} width`).toBe(target.size);
      expect(meta.height, `${target.relPath} height`).toBe(target.size);
      expect(meta.bitDepth).toBe(8);
    }
  });

  it('satisfies every local PNG icon path referenced by vite.config.js and index.html', () => {
    const discovered = discoverConfiguredIconTargets(ROOT);
    for (const target of discovered) {
      const absPath = path.join(ROOT, target.relPath);
      expect(
        fs.existsSync(absPath),
        `Icon referenced in ${target.source} is missing on disk: ${target.relPath}`,
      ).toBe(true);

      const meta = parseAndValidatePng(absPath);
      expect(meta.width, `${target.relPath} width (from ${target.source})`).toBe(target.size);
      expect(meta.height, `${target.relPath} height (from ${target.source})`).toBe(target.size);
    }
  });

  it('renders crisp, opaque, high-contrast Sano crest icons with maskable-safe margins', async () => {
    for (const target of BASE_ICON_TARGETS) {
      const absPath = path.join(ROOT, target.relPath);
      const img = await Jimp.read(absPath);
      expect(img.width).toBe(target.size);
      expect(img.height).toBe(target.size);

      const { data } = img.bitmap;
      let minAlpha = 255;
      let goldPixels = 0;
      let ivoryPixels = 0;
      let vermilionPixels = 0;
      let minLum = 255;
      let maxLum = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < minAlpha) minAlpha = a;

        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;

        // Crest gold ring / sun (#f2b63d range)
        if (r > 195 && g > 135 && b < 115 && r > g) goldPixels++;
        // Station arch / ramen bowl porcelain ivory (#f5f0e6 range)
        if (r > 220 && g > 212 && b > 195) ivoryPixels++;
        // Ramen lacquer rim accent (#d6453a range)
        if (r > 170 && g < 110 && b < 100) vermilionPixels++;
      }

      const totalPixels = target.size * target.size;
      expect(minAlpha, `${target.relPath} should be fully opaque for iOS/maskable`).toBe(255);
      expect(maxLum - minLum, `${target.relPath} luminance contrast`).toBeGreaterThan(180);
      expect(goldPixels / totalPixels, `${target.relPath} gold crest ratio`).toBeGreaterThan(0.03);
      expect(ivoryPixels / totalPixels, `${target.relPath} ivory arch/bowl ratio`).toBeGreaterThan(0.02);
      expect(vermilionPixels / totalPixels, `${target.relPath} vermilion rim ratio`).toBeGreaterThan(0.002);

      // Verify all 4 corners remain dark theme slate (no emblem bleed outside safe zone)
      const cornerOffsets = [
        0,
        (target.size - 1) * 4,
        (target.size - 1) * target.size * 4,
        (target.size * target.size - 1) * 4,
      ];
      for (const idx of cornerOffsets) {
        expect(data[idx]).toBeLessThan(40);
        expect(data[idx + 1]).toBeLessThan(45);
        expect(data[idx + 2]).toBeLessThan(58);
      }
    }
  });

  it('discovers VitePWA manifest icons, includeAssets, and HTML link icons while skipping data URIs', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sano-pwa-test-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'vite.config.js'),
        `import { VitePWA } from 'vite-plugin-pwa';
export default {
  plugins: [
    VitePWA({
      includeAssets: ['icons/apple-touch-icon.png', 'robots.txt'],
      manifest: {
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
};`,
      );
      fs.writeFileSync(
        path.join(tmpDir, 'index.html'),
        `<head>
  <link rel="icon" href="data:image/svg+xml,%3Csvg/%3E" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
  <link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />
  <link rel="icon" href="https://example.com/remote.png" />
</head>`,
      );

      const found = discoverConfiguredIconTargets(tmpDir);
      const byPath = new Map(found.map((t) => [t.relPath, t]));

      expect(byPath.has('public/pwa-192x192.png')).toBe(true);
      expect(byPath.get('public/pwa-192x192.png').size).toBe(192);
      expect(byPath.get('public/pwa-192x192.png').maskable).toBe(false);

      expect(byPath.has('public/icons/pwa-512-maskable.png')).toBe(true);
      expect(byPath.get('public/icons/pwa-512-maskable.png').size).toBe(512);
      expect(byPath.get('public/icons/pwa-512-maskable.png').maskable).toBe(true);

      expect(byPath.has('public/icons/apple-touch-icon.png')).toBe(true);
      expect(byPath.get('public/icons/apple-touch-icon.png').size).toBe(180);

      expect(byPath.has('public/favicon-32x32.png')).toBe(true);
      expect(byPath.get('public/favicon-32x32.png').size).toBe(32);

      // Data URIs and remote URLs must not be included
      expect(found.every((t) => !t.relPath.includes('data:') && !t.relPath.includes('https:'))).toBe(true);
      expect(found.length).toBe(4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

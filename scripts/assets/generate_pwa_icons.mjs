#!/usr/bin/env node
/**
 * MIT Jimp local PWA & Apple Touch icon generator for Real Sano Walk.
 *
 * Generates crisp, high-contrast Sano City Walk Japanese crest (kamon) PNG icons
 * locally with zero network fetches and zero external font dependencies:
 *   - Stylized golden crest ring with N/E/S/W walking-compass ticks
 *   - Shiroyama Castle Hill (城山公園) silhouette & tiered crest roof
 *   - Sano Station (佐野駅 橋上駅舎) parabolic glass-and-steel arch bridge
 *   - Stylized Sano Ramen (佐野ラーメン) bowl with vermilion rim & steam wisps
 *
 * Palette matches index.html (#1a212b twilight slate, #f2b63d Sano gold).
 * All emblem geometry stays strictly inside the W3C maskable 80% safe circle
 * (r <= 0.77 in normalized [-1, 1] coordinates), with an opaque full-bleed
 * background for iOS Apple Touch Icon and Android adaptive-icon compatibility.
 *
 * Automatically inspects vite.config.js and index.html (read-only) so any
 * additional local PNG paths later wired into VitePWA or <link> tags are
 * generated automatically when this script is re-run.
 *
 * Usage:
 *   node scripts/assets/generate_pwa_icons.mjs
 *   node scripts/assets/generate_pwa_icons.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Jimp } from 'jimp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

/** Required base icons always produced under public/icons/. */
export const BASE_ICON_TARGETS = [
  { relPath: 'public/icons/icon-192.png', size: 192, maskable: false },
  { relPath: 'public/icons/icon-512.png', size: 512, maskable: false },
  { relPath: 'public/icons/apple-touch-icon.png', size: 180, maskable: false },
];

// Color helpers (sRGB 0..255)
const PALETTE = {
  bgDeep: [18, 23, 31], // #12171f vignette edge
  bgBase: [26, 33, 43], // #1a212b matches index.html theme-color
  bgGlow: [39, 53, 72], // #273548 subtle radial center glow
  skyTop: [24, 36, 54], // #182436 twilight sky zenith
  skyMid: [38, 60, 86], // #263c56 twilight sky mid
  skyHorizon: [72, 66, 78], // #48424e soft horizon band
  sunCore: [248, 206, 108], // #f8ce6c bright rising sun
  sunEdge: [228, 146, 52], // #e49234 warm amber sun rim
  sunHalo: [216, 102, 58], // #d8663a horizon vermilion glow
  gold: [242, 182, 61], // #f2b63d matches index.html favicon accent
  goldDark: [188, 134, 38], // #bc8626 inner crest hairline
  goldBright: [252, 218, 132], // #fcda84 compass & highlight
  hillBack: [41, 74, 71], // #294a47 Shiroyama distant pine ridge
  hillFront: [22, 36, 46], // #16242e Castle Hill foreground mound
  roofDark: [20, 28, 38], // #141c26 yagura silhouette
  archWhite: [245, 240, 230], // #f5f0e6 Sano Station bridge arch
  archShade: [206, 198, 186], // #cec6ba arch lower flange
  deckSlate: [30, 40, 52], // #1e2834 bridge deck girder
  windowGlow: [245, 192, 82], // #f5c052 warm concourse windows
  bowlIvory: [247, 242, 232], // #f7f2e8 porcelain ramen bowl
  bowlShade: [218, 210, 198], // #dad2c6 bowl foot & lower curve
  vermilion: [214, 69, 58], // #d6453a Japanese lacquer rim stripe
  brothGold: [232, 168, 56], // #e8a838 golden Sano broth
  steam: [247, 244, 236], // #f7f4ec delicate steam wisps
  plazaDark: [18, 25, 34], // #121922 lower crest ground
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Alpha-blend RGB source over opaque/accumulated RGB destination. */
function blendOver(dst, srcR, srcG, srcB, alpha) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0) return;
  const inv = 1 - a;
  dst[0] = dst[0] * inv + srcR * a;
  dst[1] = dst[1] * inv + srcG * a;
  dst[2] = dst[2] * inv + srcB * a;
}

/** Signed distance to a 2D line segment. */
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/** Signed distance to an axis-aligned box centered at (cx, cy) with half-size (hx, hy). */
function sdBox(px, py, cx, cy, hx, hy, r = 0) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Distance from point to a horizontal parabola y = a*x^2 + c sampled densely. */
function distToParabola(px, py, a, c, halfW) {
  // Newton-ish 2-step + clamped search over x in [-halfW, halfW]
  let best = Infinity;
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const x = -halfW + (2 * halfW * i) / steps;
    const y = a * x * x + c;
    const d = Math.hypot(px - x, py - y);
    if (d < best) best = d;
  }
  // One refinement pass around nearest sample
  let bestX = clamp(px, -halfW, halfW);
  for (let k = 0; k < 2; k++) {
    const f = a * bestX * bestX + c;
    const df = 2 * a * bestX;
    const g = (bestX - px) + (f - py) * df;
    const dg = 1 + df * df + (f - py) * (2 * a);
    if (Math.abs(dg) > 1e-5) {
      bestX = clamp(bestX - g / dg, -halfW, halfW);
    }
  }
  const fy = a * bestX * bestX + c;
  return Math.min(best, Math.hypot(px - bestX, py - fy));
}

/** Convert signed distance to anti-aliased coverage for pixel half-width aa. */
function cov(sd, aa) {
  return 1 - smoothstep(-aa, aa, sd);
}

/**
 * Evaluate the Real Sano Walk crest color at normalized coordinate (x, y)
 * where x, y in [-1, 1], y pointing DOWN (screen coordinates).
 * Writes RGB [0..255] into outRgb.
 */
function sampleEmblem(x, y, outRgb, scale, aa) {
  const sx = x / scale;
  const sy = y / scale;
  const r = Math.hypot(sx, sy);

  // 1. Full-bleed twilight indigo-slate background with subtle radial sheen
  const bgRadial = smoothstep(0.0, 1.35, Math.hypot(x, y + 0.12));
  const bgCenter = 1 - smoothstep(0.0, 0.92, r);
  outRgb[0] = mix(PALETTE.bgBase[0], PALETTE.bgDeep[0], bgRadial) + (PALETTE.bgGlow[0] - PALETTE.bgBase[0]) * bgCenter * 0.55;
  outRgb[1] = mix(PALETTE.bgBase[1], PALETTE.bgDeep[1], bgRadial) + (PALETTE.bgGlow[1] - PALETTE.bgBase[1]) * bgCenter * 0.55;
  outRgb[2] = mix(PALETTE.bgBase[2], PALETTE.bgDeep[2], bgRadial) + (PALETTE.bgGlow[2] - PALETTE.bgBase[2]) * bgCenter * 0.55;

  // 2. Subtle outer crest halo
  const halo = (1 - smoothstep(0.71, 0.92, r)) * 0.22;
  blendOver(outRgb, PALETTE.gold[0], PALETTE.gold[1], PALETTE.gold[2], halo);

  // 3. Outer gold crest ring (r in [0.715, 0.760]) + N/E/S/W compass ticks
  const outerRingSd = Math.abs(r - 0.738) - 0.022;
  const outerRingA = cov(outerRingSd, aa);
  if (outerRingA > 0) {
    const shade = 0.5 + 0.5 * (-sy * 0.65 - sx * 0.25);
    const gr = mix(PALETTE.goldDark[0], PALETTE.goldBright[0], clamp(shade, 0, 1));
    const gg = mix(PALETTE.goldDark[1], PALETTE.goldBright[1], clamp(shade, 0, 1));
    const gb = mix(PALETTE.goldDark[2], PALETTE.goldBright[2], clamp(shade, 0, 1));
    blendOver(outRgb, gr, gg, gb, outerRingA);
  }

  // Subtle compass diamond/tick marks on the cardinal axes (strictly <= 0.775)
  const tickN = sdBox(sx, sy, 0, -0.738, 0.014, 0.044, 0.006);
  const tickS = sdBox(sx, sy, 0, 0.738, 0.014, 0.044, 0.006);
  const tickW = sdBox(sx, sy, -0.738, 0, 0.044, 0.014, 0.006);
  const tickE = sdBox(sx, sy, 0.738, 0, 0.044, 0.014, 0.006);
  const tickA = cov(Math.min(tickN, tickS, tickW, tickE), aa);
  if (tickA > 0) {
    blendOver(outRgb, PALETTE.goldBright[0], PALETTE.goldBright[1], PALETTE.goldBright[2], tickA * 0.95);
  }

  // 4. Inner hairline ring
  const innerRingSd = Math.abs(r - 0.678) - 0.009;
  const innerRingA = cov(innerRingSd, aa);
  if (innerRingA > 0) {
    blendOver(outRgb, PALETTE.goldDark[0], PALETTE.goldDark[1], PALETTE.goldDark[2], innerRingA * 0.9);
  }

  // 5. Clipped interior emblem disc (r <= 0.662)
  const discA = cov(r - 0.662, aa);
  if (discA > 0) {
    const inner = [0, 0, 0];

    // Sky vertical gradient inside crest
    const skyT = clamp((sy + 0.66) / 0.88, 0, 1);
    if (skyT < 0.62) {
      const t = skyT / 0.62;
      inner[0] = mix(PALETTE.skyTop[0], PALETTE.skyMid[0], t);
      inner[1] = mix(PALETTE.skyTop[1], PALETTE.skyMid[1], t);
      inner[2] = mix(PALETTE.skyTop[2], PALETTE.skyMid[2], t);
    } else {
      const t = (skyT - 0.62) / 0.38;
      inner[0] = mix(PALETTE.skyMid[0], PALETTE.skyHorizon[0], t);
      inner[1] = mix(PALETTE.skyMid[1], PALETTE.skyHorizon[1], t);
      inner[2] = mix(PALETTE.skyMid[2], PALETTE.skyHorizon[2], t);
    }

    // Rising warm Tochigi sun behind Shiroyama Castle Hill
    const sunDist = Math.hypot(sx - 0.04, sy + 0.24);
    const sunHaloA = (1 - smoothstep(0.18, 0.56, sunDist)) * 0.42;
    blendOver(inner, PALETTE.sunHalo[0], PALETTE.sunHalo[1], PALETTE.sunHalo[2], sunHaloA);

    const sunA = cov(sunDist - 0.255, aa);
    if (sunA > 0) {
      const sGrad = clamp((sy + 0.48) / 0.44, 0, 1);
      blendOver(
        inner,
        mix(PALETTE.sunCore[0], PALETTE.sunEdge[0], sGrad),
        mix(PALETTE.sunCore[1], PALETTE.sunEdge[1], sGrad),
        mix(PALETTE.sunCore[2], PALETTE.sunEdge[2], sGrad),
        sunA,
      );
    }

    // Distant mountain / pine ridge (Shiroyama Park left-to-right horizon)
    const backRidgeY =
      0.01 -
      0.21 * Math.exp(-((sx + 0.34) * (sx + 0.34)) / 0.14) -
      0.16 * Math.exp(-((sx - 0.38) * (sx - 0.38)) / 0.16);
    const backRidgeA = cov(backRidgeY - sy, aa);
    if (backRidgeA > 0) {
      blendOver(inner, PALETTE.hillBack[0], PALETTE.hillBack[1], PALETTE.hillBack[2], backRidgeA);
    }

    // Foreground Shiroyama Castle Hill mound (centered slightly left-of-center)
    const castleCenterX = -0.17;
    const frontHillY =
      0.055 -
      0.275 * Math.exp(-((sx - castleCenterX) * (sx - castleCenterX)) / 0.105) -
      0.12 * Math.exp(-((sx - 0.28) * (sx - 0.28)) / 0.12);
    const frontHillA = cov(frontHillY - sy, aa);
    if (frontHillA > 0) {
      blendOver(inner, PALETTE.hillFront[0], PALETTE.hillFront[1], PALETTE.hillFront[2], frontHillA);
    }

    // Stylized Castle Hill yagura / shrine roof silhouette perched on the ridge
    const rx = sx - castleCenterX;
    const ry = sy + 0.22;
    const roofBase = sdBox(rx, ry, 0, 0.012, 0.082, 0.028, 0.004);
    const roofMid = sdBox(rx, ry, 0, -0.028, 0.064, 0.024, 0.004);
    const roofTopEave = sdBox(rx, ry, 0, -0.060, 0.095 - Math.max(0, -ry - 0.060) * 1.9, 0.014, 0.006);
    const roofCap = sdBox(rx, ry, 0, -0.094, 0.060, 0.012, 0.005);
    // Curved upward eaves silhouette (keep simple & sharp)
    const eaveL = sdSegment(rx, ry, -0.105, -0.052, -0.045, -0.062) - 0.009;
    const eaveR = sdSegment(rx, ry, 0.105, -0.052, 0.045, -0.062) - 0.009;
    const finial = sdSegment(rx, ry, 0, -0.100, 0, -0.132) - 0.006;
    const castleSd = Math.min(roofBase, roofMid, roofTopEave, roofCap, eaveL, eaveR, finial);
    const castleA = cov(castleSd, aa);
    if (castleA > 0) {
      blendOver(inner, PALETTE.roofDark[0], PALETTE.roofDark[1], PALETTE.roofDark[2], castleA);
    }
    // Warm golden highlight line along castle upper eave
    const goldEaveSd = sdSegment(rx, ry, -0.088, -0.064, 0.088, -0.064) - 0.0055;
    const goldEaveA = cov(goldEaveSd, aa);
    if (goldEaveA > 0) {
      blendOver(inner, PALETTE.gold[0], PALETTE.gold[1], PALETTE.gold[2], goldEaveA * 0.9);
    }
    // Tiny warm lantern window inside the yagura
    const lanternA = cov(sdBox(rx, ry, 0, -0.025, 0.022, 0.012, 0.003), aa);
    if (lanternA > 0) {
      blendOver(inner, PALETTE.windowGlow[0], PALETTE.windowGlow[1], PALETTE.windowGlow[2], lanternA);
    }

    // Lower crest ground band below station deck
    const groundA = cov(0.085 - sy, aa);
    if (groundA > 0) {
      const gT = clamp((sy - 0.085) / 0.56, 0, 1);
      blendOver(
        inner,
        mix(PALETTE.plazaDark[0] + 8, PALETTE.plazaDark[0], gT),
        mix(PALETTE.plazaDark[1] + 10, PALETTE.plazaDark[1], gT),
        mix(PALETTE.plazaDark[2] + 14, PALETTE.plazaDark[2], gT),
        groundA,
      );
    }

    // 6. Sano Station (佐野駅 橋上駅舎) sweeping parabolic steel-and-glass arch
    const archSpan = 0.62;
    const archA_coef = 0.56; // opens downward: apex at sy = -0.175
    const archC = -0.165;
    // Semi-transparent station glass fill between arch curve and deck (sy <= 0.055)
    const archCurveY = archA_coef * sx * sx + archC;
    if (Math.abs(sx) <= archSpan && sy >= archCurveY && sy <= 0.065) {
      const glassA = cov(Math.max(archCurveY - sy, sy - 0.065), aa);
      blendOver(inner, 28, 44, 62, glassA * 0.72);

      // Warm station concourse window bays glowing along the deck
      const baySpacing = 0.145;
      const localBayX = ((sx + baySpacing * 0.5) % baySpacing + baySpacing) % baySpacing - baySpacing * 0.5;
      if (Math.abs(sx) < 0.48 && sy > -0.025 && sy < 0.048) {
        const winSd = sdBox(localBayX, sy, 0, 0.012, 0.048, 0.032, 0.006);
        const winA = cov(winSd, aa) * cov(archCurveY + 0.022 - sy, aa);
        if (winA > 0) {
          blendOver(inner, PALETTE.windowGlow[0], PALETTE.windowGlow[1], PALETTE.windowGlow[2], winA * 0.88);
        }
      }
      // Vertical steel mullions from arch down to deck (aligned between window bays)
      const mullDist = Math.abs(Math.abs(localBayX) - baySpacing * 0.5);
      const mullA = cov(mullDist - 0.009, aa);
      if (mullA > 0) {
        blendOver(inner, PALETTE.archShade[0], PALETTE.archShade[1], PALETTE.archShade[2], mullA * 0.9);
      }
    }

    // Main bright ivory station arch beam
    const archBeamSd = distToParabola(sx, sy, archA_coef, archC, archSpan) - 0.024;
    const archBeamA = cov(archBeamSd, aa);
    if (archBeamA > 0) {
      const beamShade = clamp((sy + 0.19) / 0.24, 0, 1);
      blendOver(
        inner,
        mix(PALETTE.archWhite[0], PALETTE.archShade[0], beamShade * 0.45),
        mix(PALETTE.archWhite[1], PALETTE.archShade[1], beamShade * 0.45),
        mix(PALETTE.archWhite[2], PALETTE.archShade[2], beamShade * 0.45),
        archBeamA,
      );
    }

    // Horizontal station deck girder + crisp gold rail accent line
    const deckBgA = cov(sdBox(sx, sy, 0, 0.072, 0.68, 0.026, 0.004), aa);
    if (deckBgA > 0) {
      blendOver(inner, PALETTE.deckSlate[0], PALETTE.deckSlate[1], PALETTE.deckSlate[2], deckBgA);
    }
    const deckTopA = cov(sdBox(sx, sy, 0, 0.056, 0.68, 0.011, 0.003), aa);
    if (deckTopA > 0) {
      blendOver(inner, PALETTE.archWhite[0], PALETTE.archWhite[1], PALETTE.archWhite[2], deckTopA);
    }
    const deckGoldA = cov(sdBox(sx, sy, 0, 0.092, 0.68, 0.008, 0.002), aa);
    if (deckGoldA > 0) {
      blendOver(inner, PALETTE.gold[0], PALETTE.gold[1], PALETTE.gold[2], deckGoldA * 0.92);
    }

    // 7. Stylized Sano Ramen Bowl (佐野ラーメン) emblem in lower foreground
    // Soft golden broth arc peeking above bowl rim
    const brothDist = Math.hypot(sx / 0.255, (sy - 0.258) / 0.068) - 1;
    const brothA = cov(brothDist, aa) * cov(sy - 0.268, aa);
    if (brothA > 0) {
      blendOver(inner, PALETTE.brothGold[0], PALETTE.brothGold[1], PALETTE.brothGold[2], brothA);
    }

    // Bowl lower porcelain body: clipped ellipse below y = 0.255
    const bowlBodyDist = Math.hypot(sx / 0.295, (sy - 0.255) / 0.225) - 1;
    const bowlBodyA = cov(Math.max(bowlBodyDist, 0.255 - sy), aa);
    // Bowl foot pedestal (kodai)
    const footSd = sdBox(sx, sy, 0, 0.495, 0.105, 0.030, 0.008);
    const footA = cov(footSd, aa);

    if (footA > 0) {
      blendOver(inner, PALETTE.bowlShade[0], PALETTE.bowlShade[1], PALETTE.bowlShade[2], footA);
    }
    if (bowlBodyA > 0) {
      const bShade = clamp((sy - 0.255) / 0.225, 0, 1);
      const sideHighlight = 1 - smoothstep(0.0, 0.28, Math.abs(sx + 0.09));
      blendOver(
        inner,
        mix(PALETTE.bowlIvory[0], PALETTE.bowlShade[0], bShade * 0.35) + sideHighlight * 6,
        mix(PALETTE.bowlIvory[1], PALETTE.bowlShade[1], bShade * 0.35) + sideHighlight * 5,
        mix(PALETTE.bowlIvory[2], PALETTE.bowlShade[2], bShade * 0.35) + sideHighlight * 4,
        bowlBodyA,
      );

      // Vermilion lacquer rim stripe across the upper bowl lip
      const rimStripeA = cov(Math.abs(sy - 0.286) - 0.022, aa);
      if (rimStripeA > 0) {
        blendOver(inner, PALETTE.vermilion[0], PALETTE.vermilion[1], PALETTE.vermilion[2], bowlBodyA * rimStripeA);
      }
      // Thin gold decorative band just below the vermilion stripe
      const goldBandA = cov(Math.abs(sy - 0.332) - 0.009, aa);
      if (goldBandA > 0) {
        blendOver(inner, PALETTE.gold[0], PALETTE.gold[1], PALETTE.gold[2], bowlBodyA * goldBandA * 0.92);
      }
    }

    // Crisp flared top lip bar on ramen bowl
    const lipSd = sdBox(sx, sy, 0, 0.255, 0.305, 0.015, 0.008);
    const lipA = cov(lipSd, aa);
    if (lipA > 0) {
      blendOver(inner, PALETTE.bowlIvory[0], PALETTE.bowlIvory[1], PALETTE.bowlIvory[2], lipA);
    }

    // Diagonal chopsticks accent resting lightly behind/across top-right rim? Keep clean:
    // Three gentle S-curve steam wisps rising from the bowl toward the station deck
    const steamSpecs = [
      { ox: -0.105, amp: 0.022, phase: 0.2 },
      { ox: 0.0, amp: 0.026, phase: 1.7 },
      { ox: 0.105, amp: 0.022, phase: 3.1 },
    ];
    for (let s = 0; s < steamSpecs.length; s++) {
      const sp = steamSpecs[s];
      let dSteam = Infinity;
      const y0 = 0.122;
      const y1 = 0.194;
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const sy0 = mix(y0, y1, t0);
        const sy1 = mix(y0, y1, t1);
        const sx0 = sp.ox + Math.sin(t0 * Math.PI * 1.9 + sp.phase) * sp.amp;
        const sx1 = sp.ox + Math.sin(t1 * Math.PI * 1.9 + sp.phase) * sp.amp;
        dSteam = Math.min(dSteam, sdSegment(sx, sy, sx0, sy0, sx1, sy1));
      }
      const wispA = cov(dSteam - 0.013, aa);
      if (wispA > 0) {
        blendOver(inner, PALETTE.steam[0], PALETTE.steam[1], PALETTE.steam[2], wispA * 0.92);
      }
    }

    // Composite interior emblem disc inside the gold crest ring
    blendOver(outRgb, inner[0], inner[1], inner[2], discA);
  }

  // Re-stroke thin outer bevel of gold ring slightly for razor crispness at small sizes
  const rimBevel = cov(Math.abs(r - 0.664) - 0.007, aa);
  if (rimBevel > 0) {
    blendOver(outRgb, PALETTE.gold[0], PALETTE.gold[1], PALETTE.gold[2], rimBevel * 0.65);
  }
}

/**
 * Render the Sano City Walk emblem into a Jimp instance with 4x4 stratified
 * supersampling so edges and hairlines stay crisp down to 180px/192px/512px.
 *
 * @param {number} size Square pixel dimension.
 * @param {{ maskable?: boolean }} [options]
 * @returns {Jimp}
 */
export function renderSanoIcon(size, options = {}) {
  const { maskable = false } = options;
  // Slightly tighter scale for explicit maskable icons; standard still keeps
  // every emblem stroke well inside the 80% W3C safe circle (0.77 <= 0.80).
  const scale = maskable ? 0.92 : 1.0;
  const ss = size <= 256 ? 4 : 3;
  const aa = 1.15 / size;

  const img = new Jimp({ width: size, height: size, color: 0x1a212bff });
  const data = img.bitmap.data;
  const sampleRgb = [0, 0, 0];
  const invSamples = 1 / (ss * ss);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;

      for (let sy = 0; sy < ss; sy++) {
        const ny = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
        for (let sx = 0; sx < ss; sx++) {
          const nx = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          sampleEmblem(nx, ny, sampleRgb, scale, aa);
          accR += sampleRgb[0];
          accG += sampleRgb[1];
          accB += sampleRgb[2];
        }
      }

      const idx = (py * size + px) * 4;
      data[idx] = clamp(Math.round(accR * invSamples), 0, 255);
      data[idx + 1] = clamp(Math.round(accG * invSamples), 0, 255);
      data[idx + 2] = clamp(Math.round(accB * invSamples), 0, 255);
      data[idx + 3] = 255; // opaque for iOS Apple Touch & maskable compliance
    }
  }

  return img;
}

/**
 * Infer icon pixel dimension from manifest sizes field or filename.
 */
function inferIconSize(src, explicitSizes) {
  if (explicitSizes) {
    const m = String(explicitSizes).match(/(\d+)\s*x\s*(\d+)/i);
    if (m) return Number.parseInt(m[1], 10);
  }
  const base = path.basename(src).toLowerCase();
  if (base.includes('apple-touch-icon')) return 180;
  const m = base.match(/(\d{2,4})/);
  if (m) {
    const n = Number.parseInt(m[1], 10);
    if (n >= 16 && n <= 1024) return n;
  }
  return 192;
}

/**
 * Read vite.config.js and index.html (read-only) to discover any local PNG
 * icon paths referenced under public/.
 *
 * @param {string} [projectRoot]
 * @returns {Array<{ relPath: string, size: number, maskable: boolean, source: string }>}
 */
export function discoverConfiguredIconTargets(projectRoot = PROJECT_ROOT) {
  const discovered = new Map();

  const register = (rawPath, size, maskable, source) => {
    const cleaned = rawPath.replace(/^\.?\//, '').split('?')[0].split('#')[0];
    if (!cleaned.toLowerCase().endsWith('.png')) return;
    const relPath = cleaned.startsWith('public/') ? cleaned : `public/${cleaned}`;
    if (!discovered.has(relPath)) {
      discovered.set(relPath, { relPath, size, maskable: Boolean(maskable), source });
    }
  };

  // 1. Inspect vite.config.js for VitePWA manifest icons & includeAssets
  const viteConfigPath = path.join(projectRoot, 'vite.config.js');
  if (fs.existsSync(viteConfigPath)) {
    const content = fs.readFileSync(viteConfigPath, 'utf8');
    // Match manifest icon objects: { src: '...', sizes: '192x192', purpose: '...' }
    const objRegex = /\{[^{}]*\bsrc\s*:\s*['"]([^'"]+\.png)['"][^{}]*\}/gi;
    let m;
    while ((m = objRegex.exec(content)) !== null) {
      const block = m[0];
      const src = m[1];
      const sizesMatch = block.match(/\bsizes\s*:\s*['"]([^'"]+)['"]/i);
      const purposeMatch = block.match(/\bpurpose\s*:\s*['"]([^'"]+)['"]/i);
      const isMaskable = Boolean(purposeMatch && purposeMatch[1].includes('maskable'));
      register(src, inferIconSize(src, sizesMatch?.[1]), isMaskable, 'vite.config.js');
    }
    // Match includeAssets entries referencing .png
    const includeMatch = content.match(/\bincludeAssets\s*:\s*\[([^\]]*)\]/s);
    if (includeMatch) {
      const strRegex = /['"]([^'"]+\.png)['"]/gi;
      let sm;
      while ((sm = strRegex.exec(includeMatch[1])) !== null) {
        register(sm[1], inferIconSize(sm[1]), sm[1].toLowerCase().includes('maskable'), 'vite.config.js');
      }
    }
  }

  // 2. Inspect index.html for local <link rel="icon|apple-touch-icon|shortcut icon" href="...png">
  const indexHtmlPath = path.join(projectRoot, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const linkRegex = /<link\b[^>]*>/gi;
    let lm;
    while ((lm = linkRegex.exec(html)) !== null) {
      const tag = lm[0];
      if (!/\brel\s*=\s*['"][^'"]*icon[^'"]*['"]/i.test(tag)) continue;
      const hrefMatch = tag.match(/\bhref\s*=\s*['"]([^'"]+)['"]/i);
      if (!hrefMatch) continue;
      const href = hrefMatch[1].trim();
      if (/^(data:|https?:|\/\/)/i.test(href)) continue;
      const sizesMatch = tag.match(/\bsizes\s*=\s*['"]([^'"]+)['"]/i);
      register(href, inferIconSize(href, sizesMatch?.[1]), false, 'index.html');
    }
  }

  return [...discovered.values()];
}

/**
 * Generate all base + configured PWA icons and write them cleanly to disk.
 *
 * @param {{ projectRoot?: string, dryRun?: boolean }} [options]
 * @returns {Promise<Array<{ relPath: string, absPath: string, size: number, maskable: boolean, bytes: number }>>}
 */
export async function generatePwaIcons(options = {}) {
  const { projectRoot = PROJECT_ROOT, dryRun = false } = options;

  const targetMap = new Map();
  for (const t of BASE_ICON_TARGETS) {
    targetMap.set(t.relPath, { ...t, source: 'default' });
  }
  for (const t of discoverConfiguredIconTargets(projectRoot)) {
    if (!targetMap.has(t.relPath)) {
      targetMap.set(t.relPath, t);
    }
  }

  const results = [];
  for (const target of targetMap.values()) {
    const absPath = path.join(projectRoot, target.relPath);
    const img = renderSanoIcon(target.size, { maskable: target.maskable });
    const buf = await img.getBuffer('image/png');
    if (!dryRun) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, buf);
    }
    results.push({
      relPath: target.relPath,
      absPath,
      size: target.size,
      maskable: target.maskable,
      source: target.source,
      bytes: buf.byteLength,
    });
  }
  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const dryRun = process.argv.includes('--dry-run');
  const startMs = Date.now();
  const generated = await generatePwaIcons({ projectRoot: PROJECT_ROOT, dryRun });
  const elapsedMs = Date.now() - startMs;
  for (const item of generated) {
    const mode = dryRun ? 'DRY-RUN' : 'WROTE';
    console.log(
      `[${mode}] ${item.relPath} (${item.size}x${item.size}, maskable=${item.maskable}, source=${item.source}, ${(item.bytes / 1024).toFixed(1)} KB)`,
    );
  }
  console.log(`Generated ${generated.length} PWA icon(s) in ${elapsedMs}ms.`);
}

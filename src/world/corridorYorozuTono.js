import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Exact mutually-exclusive OSM/BldA building IDs reconstructed or suppressed by
 * corridorYorozuTono.js for:
 *   - Corridor 05 (あいさつ通り・三日月通り・仲町通り, sano9.html)
 *   - Corridor 06 (ギオン小路・殿町通り・万町・例幣使街道, sano10.html)
 *
 * 100% disjoint from:
 *   - HONCHO_CORRIDOR_HERO_IDS (60,5211,227,391,576,389,644,45,721,114,1342,1879,4628,955,4213,1260,1841,803,1986,2616,2562,497,2492)
 *   - EKIMAE_CORRIDOR_HERO_IDS (1862,2676,160,3394,1236,2912,3539,1772,1228,2153,1291,730,2837,3114,2097,1804,555,4908,2696,1400,1314,356,1492,56,62,166,69,1674,174)
 *   - STATION_PLAZA_HERO_IDS (6,135,4432,5246,6183,6381,6427,6460)
 *   - landmarks.js (3080,2141,90,3696,4274,484,503,99,27)
 *   - Remaining Oomachi/Daishi IDs in corridorReiheishi.js (232,5,145,89,2273,219,3028,674,177,334,815,425,1835,3348,1172)
 *
 * Suppressed auxiliary polygons:
 *   - 5104: small shed behind relocated ヤシカア (id=602)
 *   - 3350: misplaced post-2013 NW corner building; らんか寿司（藍花）is relocated 22m north facing EAST onto 三日月通り
 */
export const YOROZU_TONO_CORRIDOR_HERO_IDS = Object.freeze([
  // Corridor 06 — 万町・殿町通り・ギオン小路・例幣使街道
  2469, // リオネットセンター佐野 補聴器
  409, // 佐野東石美術館（東京石灰工業株式会社）
  462, // 4Fオレンジ帯ビル（東石美術館東向かい）
  1949, // 至誠堂書店
  3446, // 殿町通り東側 クリーム・水色看板建築（フジヤ付近）
  671, // 殿町通り東側 金子（3Fレンガタイル看板建築）
  799, // 山口果実店
  494, // 山口果実店東隣 BEAUTY SALON / COSMETICS
  511, // 例幣使街道南側 古町家（ブルーシート補修）
  1691, // サントリーレッド 看板建築町家（魚良西隣）
  598, // 不二せんべい（東側）＋ 魚良（西側）看板建築・町家連棟
  4338, // 正一位 地久稲荷神社
  4102, // 味菜亭（JISATEI）

  // Corridor 05 — あいさつ通り（高砂町区間）
  67, // 群馬銀行 佐野支店（田沼支店同居）
  2030, // 印鑑・ハンコ店舗（群馬銀行東隣）
  3635, // クリーニング & 洋服のリフォーム
  1645, // 進学塾QUALIER 佐野校
  514, // 石井眼科医院
  106, // スーパーオバナ
  899, // 小島プロパンガス(株)

  // Corridor 05/06 — 三日月通り・仲町通り
  491, // ナカダのパン 本店（万町2785）
  843, // 山田屋酒店（高砂町2789）
  5054, // 大橋商事（贈答品・物産・一般食品）
  602, // ヤシカア（男子服・婦人服）
  5104, // suppressed small shed polygon behind relocated id=602
  1839, // 中田のパン工場
  3350, // らんか寿司（藍花）— relocated north to z=388 facing EAST; corner lot becomes カトウ薬局専用 parking & machiya
  438, // カトウ薬局（亀井町2670）
  198, // 医療法人 ヤマト医院（大和町2600）
  707, // 東和銀行 佐野支店（大和町2598-1）
]);

const SINK = 0.45;
const DEFAULT_SHADOW_CULL_DIST = 55;
const DEFAULT_GROUP_CULL_DIST = 440;

const JP_SANS = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
const JP_SERIF = '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';

/** Notable freestanding street-edge fixtures exported for tests & signoff. */
export const GION_GATEWAY_PILLARS = Object.freeze({
  px: Object.freeze([-173.6, -166.2]),
  pz: 294.5,
  centerX: -169.9,
  clearOpeningM: 7.4,
  northCurbZ: 296.7,
});

export const RIONET_BLADE_SIGN = Object.freeze({
  x: -182.2,
  z: 291.5,
  h: 5.8,
  text: 'リオネットセンター佐野',
});

export const ISHII_CURB_PYLON = Object.freeze({
  x: -103.5,
  z: 295.0,
  h: 5.4,
  text: '石井眼科',
});

export const TOWA_CURB_PYLON = Object.freeze({
  x: -238.0,
  z: 428.5,
  h: 9.8,
  text: 'TOWA 東和銀行',
});

function computeWorldBounds(cx, cz, w, d, yaw = 0) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const ex = (w * c + d * s) * 0.5;
  const ez = (w * s + d * c) * 0.5;
  return Object.freeze({
    minX: Number((cx - ex).toFixed(3)),
    maxX: Number((cx + ex).toFixed(3)),
    minZ: Number((cz - ez).toFixed(3)),
    maxZ: Number((cz + ez).toFixed(3)),
  });
}

const RAW_SPECS = [
  // --- Subgroup: yorozucho_tono ---
  {
    id: 2469,
    name: 'リオネットセンター佐野 補聴器',
    address: '栃木県佐野市高砂町2861-1',
    subgroup: 'yorozucho_tono',
    cx: -176.84,
    cz: 285.28,
    w: 9.5,
    d: 10.4,
    h: 6.9,
    yaw: 0,
    facing: 'SOUTH',
    notes:
      'Removed bogus east blue fascia sign; added east 2F balcony + sat dish + SW blade sign + west lot wall & pine.',
  },
  {
    id: 409,
    name: '佐野東石美術館（東京石灰工業株式会社）',
    address: '栃木県佐野市本町2892',
    subgroup: 'yorozucho_tono',
    cx: -248.4,
    cz: 280.85,
    w: 7.8,
    d: 24.5,
    h: 11.4,
    yaw: 0,
    facing: 'SOUTH',
    notes: 'Clamped east wall to x=-244.5 clearing Tonomachi curb; fixed buried east mosaic bay windows.',
  },
  {
    id: 462,
    name: '4Fオレンジ帯ビル（東石美術館東向かい）',
    address: '栃木県佐野市万町（殿町通り×例幣使街道 北東角）',
    subgroup: 'yorozucho_tono',
    cx: -223.57,
    cz: 284.26,
    w: 14.7,
    d: 15.1,
    h: 14.6,
    yaw: 0,
    facing: 'SOUTH_WEST',
    notes:
      'Quarter-circle swept SW corner extrusion with salmon piers, ribbon glass, orange spandrels, and E/SE HVAC louvers.',
  },
  {
    id: 1949,
    name: '至誠堂書店',
    address: '栃木県佐野市万町96',
    subgroup: 'yorozucho_tono',
    cx: -224.95,
    cz: 271.13,
    w: 9.7,
    d: 11.9,
    h: 7.1,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 3446,
    name: '殿町通り東側 クリーム・水色看板建築（フジヤ付近）',
    address: '栃木県佐野市万町（殿町通り東側・至誠堂書店北隣）',
    subgroup: 'yorozucho_tono',
    cx: -224.53,
    cz: 263.1,
    w: 5.88,
    d: 12.75,
    h: 7.8,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 671,
    name: '殿町通り東側 金子（3Fレンガタイル看板建築）',
    address: '栃木県佐野市万町（殿町通り東側）',
    subgroup: 'yorozucho_tono',
    cx: -222.37,
    cz: 254.94,
    w: 10.19,
    d: 16.84,
    h: 9.8,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 799,
    name: '山口果実店',
    address: '栃木県佐野市万町（殿町通り×例幣使街道 南東角）',
    subgroup: 'yorozucho_tono',
    cx: -232.0,
    cz: 323.5,
    w: 6.2,
    d: 23.0,
    h: 7.4,
    yaw: Math.PI,
    facing: 'NORTH',
    notes:
      'Clamped w=6.2 to clear BEAUTY SALON (494); striped gable + glossy red 3D apple + NW planter conifer.',
  },
  {
    id: 494,
    name: 'BEAUTY SALON / COSMETICS',
    address: '栃木県佐野市万町（山口果実店東隣）',
    subgroup: 'yorozucho_tono',
    cx: -224.9,
    cz: 324.08,
    w: 7.6,
    d: 26.86,
    h: 7.0,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 511,
    name: '例幣使街道南側 古町家（ブルーシート補修）',
    address: '栃木県佐野市万町',
    subgroup: 'yorozucho_tono',
    cx: -216.92,
    cz: 323.0,
    w: 7.96,
    d: 25.42,
    h: 6.4,
    yaw: Math.PI,
    facing: 'NORTH',
    notes: 'Adjusted width/center to [-220.90, -212.94] clearing 494 (0.20m) and 1691 (0.23m).',
  },
  {
    id: 1691,
    name: 'サントリーレッド 看板建築町家',
    address: '栃木県佐野市万町（ギオン小路南向かい・魚良西隣）',
    subgroup: 'yorozucho_tono',
    cx: -209.06,
    cz: 322.58,
    w: 7.3,
    d: 17.62,
    h: 6.8,
    yaw: Math.PI,
    facing: 'NORTH',
    notes: 'Adjusted width/center to [-212.71, -205.41] clearing 511 (0.23m) and 598 (0.235m).',
  },
  {
    id: 598,
    name: '不二せんべい（東側）＋ 魚良（西側）',
    address: '栃木県佐野市万町（ギオン小路・リオネットセンター南向かい）',
    subgroup: 'yorozucho_tono',
    cx: -200.94,
    cz: 317.6,
    w: 8.47,
    d: 16.5,
    h: 6.8,
    yaw: Math.PI,
    facing: 'NORTH',
    notes:
      'Adjusted east edge to x=-196.70 to clear Nakada Pan (491); split iconic double storefront matching t051001.jpg.',
  },
  {
    id: 4338,
    name: '正一位 地久稲荷神社',
    address: '栃木県佐野市万町（ギオン小路西側）',
    subgroup: 'yorozucho_tono',
    cx: -182.8,
    cz: 258.85,
    w: 8.5,
    d: 5.2,
    h: 5.8,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
    notes:
      'Narrowed gravel court to 5.2m local X clearing south neighbor (2646); added flanking trees & 正一位 地久稲荷神社 tablet.',
  },
  {
    id: 4102,
    name: '味菜亭（JISATEI）',
    address: '栃木県佐野市万町73',
    subgroup: 'yorozucho_tono',
    cx: -175.34,
    cz: 241.22,
    w: 9.6,
    d: 5.8,
    h: 9.6,
    yaw: 0,
    facing: 'EAST_SOUTH_CORNER',
    notes:
      'Added EAST (+X) gable-framed JISATEI sign & windows facing Gion Koji + red 止まれ stop sign at SW corner.',
  },

  // --- Subgroup: aisatsu_east ---
  {
    id: 67,
    name: '群馬銀行 佐野支店（田沼支店同居）',
    address: '栃木県佐野市高砂町5',
    subgroup: 'aisatsu_east',
    cx: -153.5,
    cz: 278.03,
    w: 18.8,
    d: 24.0,
    h: 9.2,
    yaw: 0,
    facing: 'SOUTH',
    notes:
      'Updated rosy-taupe piers (#b59e91), cream parapet, medium-grey east wall, fixed gunmaPylon offset, west steps/bollards/bike racks.',
  },
  {
    id: 2030,
    name: '印鑑・ハンコ店舗（群馬銀行東隣）',
    address: '栃木県佐野市高砂町',
    subgroup: 'aisatsu_east',
    cx: -135.22,
    cz: 288.16,
    w: 7.1,
    d: 15.95,
    h: 7.0,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 3635,
    name: 'クリーニング & 洋服のリフォーム',
    address: '栃木県佐野市高砂町',
    subgroup: 'aisatsu_east',
    cx: -128.31,
    cz: 290.56,
    w: 5.53,
    d: 12.35,
    h: 10.3,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1645,
    name: '進学塾QUALIER 佐野校',
    address: '栃木県佐野市高砂町22',
    subgroup: 'aisatsu_east',
    cx: -112.12,
    cz: 290.56,
    w: 8.8,
    d: 13.8,
    h: 7.4,
    yaw: 0,
    facing: 'SOUTH',
    notes: 'Fixed qualierBlade signDouble normal offset.',
  },
  {
    id: 514,
    name: '石井眼科医院',
    address: '栃木県佐野市高砂町8',
    subgroup: 'aisatsu_east',
    cx: -107.15,
    cz: 260.59,
    w: 14.4,
    d: 16.67,
    h: 7.4,
    yaw: 0,
    facing: 'SOUTH',
    notes:
      'Cream-white 2F clinic with hipped kawara roof, green curb pylon at (-103.5, 295.0), and white curved bike shelter; east edge clamped to x=-99.95 clearing 106 (0.25m).',
  },
  {
    id: 106,
    name: 'スーパーオバナ',
    address: '栃木県佐野市高砂町9',
    subgroup: 'aisatsu_east',
    cx: -93.3,
    cz: 270.06,
    w: 12.8,
    d: 31.0,
    h: 7.6,
    yaw: 0,
    facing: 'SOUTH',
    notes:
      'Extended depth to 31m; moved pylon (ry=PI/2, black frame, orange/black text) + red vending machine to EAST parking edge.',
  },
  {
    id: 899,
    name: '小島プロパンガス(株)',
    address: '栃木県佐野市高砂町2789',
    subgroup: 'aisatsu_east',
    cx: -118.92,
    cz: 320.54,
    w: 10.34,
    d: 15.47,
    h: 7.8,
    yaw: Math.PI,
    facing: 'NORTH',
  },

  // --- Subgroup: mikazuki_nakacho ---
  {
    id: 491,
    name: 'ナカダのパン 本店',
    address: '栃木県佐野市万町2785',
    subgroup: 'mikazuki_nakacho',
    cx: -192.6,
    cz: 323.2,
    w: 8.0,
    d: 24.4,
    h: 7.0,
    yaw: 0,
    facing: 'EAST_NORTH_CORNER',
    notes:
      'Shifted west so east wall is x=-188.6 (4.8m clear Mikazuki-dori gap to 843!); fixed 桜あんぱん banner offset, brown brick 2F wall, K showcase window, red vending machine.',
  },
  {
    id: 843,
    name: '山田屋酒店',
    address: '栃木県佐野市高砂町2789',
    subgroup: 'mikazuki_nakacho',
    cx: -179.6,
    cz: 318.55,
    w: 17.0,
    d: 8.4,
    h: 7.0,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
    notes:
      'Shifted east (west wall x=-183.8) & shortened depth to clear Mikazuki-dori AND unhide Ohashi Shoji (5054); moved 塩 sign to NORTH corner; added NE gable wing.',
  },
  {
    id: 5054,
    name: '大橋商事（贈答品・物産・一般食品）',
    address: '栃木県佐野市高砂町（三日月通り東側・山田屋酒店南隣）',
    subgroup: 'mikazuki_nakacho',
    cx: -181.5,
    cz: 331.2,
    w: 8.2,
    d: 4.6,
    h: 7.0,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 602,
    name: 'ヤシカア（男子服・婦人服）',
    address: '栃木県佐野市万町（三日月通り西側・ナカダのパン南隣）',
    subgroup: 'mikazuki_nakacho',
    cx: -192.2,
    cz: 343.0,
    w: 15.2,
    d: 8.4,
    h: 7.2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
    notes:
      'Relocated +10.2m east flush onto Mikazuki-dori (east wall x=-188.0); flat dark-brown brick parapet; separate crisp white 男子服 & 婦人服 boards.',
  },
  {
    id: 5104,
    name: 'ヤシカア裏 小屋（抑止）',
    address: '栃木県佐野市万町',
    subgroup: 'mikazuki_nakacho',
    cx: -194.41,
    cz: 350.46,
    w: 5.17,
    d: 4.56,
    h: 2.54,
    yaw: 0,
    facing: 'SUPPRESSED',
    suppressed: true,
  },
  {
    id: 1839,
    name: '中田のパン工場',
    address: '栃木県佐野市万町（三日月通り西側・らんか寿司北隣）',
    subgroup: 'mikazuki_nakacho',
    cx: -191.6,
    cz: 370.0,
    w: 12.0,
    d: 9.6,
    h: 6.8,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 3350,
    name: 'らんか寿司（藍花）',
    address: '栃木県佐野市大和町2677',
    subgroup: 'mikazuki_nakacho',
    cx: -191.2,
    cz: 388.0,
    w: 12.0,
    d: 9.4,
    h: 6.8,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
    notes:
      'Relocated 22m north from Nakacho corner facing EAST (+X) onto Mikazuki-dori; old corner lot modeled as カトウ薬局専用 carport + traditional dark-timber machiya.',
  },
  {
    id: 438,
    name: 'カトウ薬局',
    address: '栃木県佐野市亀井町2670（カトウ薬局ビル）',
    subgroup: 'mikazuki_nakacho',
    cx: -175.81,
    cz: 407.72,
    w: 12.03,
    d: 19.07,
    h: 10.5,
    yaw: 0,
    facing: 'SOUTH_WEST_CORNER',
    notes:
      'Upgraded to 3F white corner building with teal awnings, 健康の森 hanging sign, AED decal, DyDo vending machine, and south green blade sign.',
  },
  {
    id: 198,
    name: '医療法人 ヤマト医院',
    address: '栃木県佐野市大和町2600',
    subgroup: 'mikazuki_nakacho',
    cx: -199.0,
    cz: 437.35,
    w: 16.4,
    d: 15.8,
    h: 10.5,
    yaw: Math.PI,
    facing: 'NORTH',
    notes:
      'East edge clamped to x=-190.8 so narrow Nakacho south alley and Yamatoya grocery stay 100% clear.',
  },
  {
    id: 707,
    name: '東和銀行 佐野支店',
    address: '栃木県佐野市大和町2598-1',
    subgroup: 'mikazuki_nakacho',
    cx: -246.19,
    cz: 457.85,
    w: 16.36,
    d: 11.15,
    h: 8.2,
    yaw: Math.PI,
    facing: 'NORTH',
    notes:
      'Includes tall royal-blue vertical TOWA 東和銀行 curb pylon at (-238.0, 428.5, h=9.8) facing Nakacho-dori.',
  },
];

export const YOROZU_TONO_BUILDING_SPECS = Object.freeze(
  RAW_SPECS.map((sp) =>
    Object.freeze({
      ...sp,
      bounds: computeWorldBounds(sp.cx, sp.cz, sp.w, sp.d, sp.yaw),
    }),
  ),
);

const SPEC_BY_ID = new Map(YOROZU_TONO_BUILDING_SPECS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Canvas Atlas (shelf-packed single draw call for ALL signage, decals & awnings)
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 6, isColor = true) {
    this.maxWidth = maxWidth;
    this.pad = pad;
    this.isColor = isColor;
    this.entries = [];
    this.texture = null;
    this.material = null;
  }

  add(canvas, fallbackBg = '#202226') {
    const entry = {
      canvas,
      fallbackBg,
      w: canvas?.width || 128,
      h: canvas?.height || 64,
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
    };
    this.entries.push(entry);
    return entry;
  }

  build(materialOpts = {}) {
    if (this.entries.length === 0) return null;

    const sorted = [...this.entries].sort((a, b) => b.h - a.h);
    const pad = this.pad;
    const atlasW = this.maxWidth;
    let curX = pad;
    let curY = pad;
    let rowH = 0;

    for (const e of sorted) {
      if (e.w + pad * 2 > atlasW) {
        const scale = (atlasW - pad * 2) / e.w;
        e.drawW = Math.floor(e.w * scale);
        e.drawH = Math.max(1, Math.floor(e.h * scale));
      } else {
        e.drawW = e.w;
        e.drawH = e.h;
      }
      if (curX + e.drawW + pad > atlasW) {
        curX = pad;
        curY += rowH + pad;
        rowH = 0;
      }
      e.px = curX;
      e.py = curY;
      curX += e.drawW + pad;
      if (e.drawH > rowH) rowH = e.drawH;
    }

    const neededH = curY + rowH + pad;
    let atlasH = 256;
    while (atlasH < neededH) atlasH *= 2;

    const canvas = makeCanvas(atlasW, atlasH);
    let tex;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#202226';
        ctx.fillRect(0, 0, atlasW, atlasH);
        for (const e of this.entries) {
          if (e.fallbackBg) {
            ctx.fillStyle = e.fallbackBg;
            ctx.fillRect(e.px - pad * 0.5, e.py - pad * 0.5, e.drawW + pad, e.drawH + pad);
          }
          if (e.canvas && typeof ctx.drawImage === 'function') {
            ctx.drawImage(e.canvas, e.px, e.py, e.drawW, e.drawH);
          }
        }
      }
      tex = new THREE.CanvasTexture(canvas);
    } else {
      // Headless Node dry-run fallback
      const data = new Uint8Array([240, 240, 240, 255]);
      tex = new THREE.DataTexture(data, 1, 1);
    }

    for (const e of this.entries) {
      e.uMin = (e.px + 0.5) / atlasW;
      e.uMax = (e.px + e.drawW - 0.5) / atlasW;
      e.vMax = 1 - (e.py + 0.5) / atlasH;
      e.vMin = 1 - (e.py + e.drawH - 0.5) / atlasH;
    }

    tex.colorSpace = this.isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    this.texture = tex;
    const matConfig = { ...materialOpts, map: tex };
    if (matConfig.useEmissiveMap) {
      delete matConfig.useEmissiveMap;
      matConfig.emissiveMap = tex;
    }
    this.material = new THREE.MeshStandardMaterial(matConfig);
    return this.material;
  }
}

function remapUvToRect(geom, entry) {
  const uv = geom.attributes.uv;
  if (!uv) return;
  const du = entry.uMax - entry.uMin;
  const dv = entry.vMax - entry.vMin;
  for (let i = 0; i < uv.count; i++) {
    const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
    const v = THREE.MathUtils.clamp(uv.getY(i), 0, 1);
    uv.setXY(i, entry.uMin + u * du, entry.vMin + v * dv);
  }
  uv.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Canvas Signage Generators (color & typography matched to townphoto JPEGs)
// ---------------------------------------------------------------------------
function drawSignCanvas(bg, fg, title, subtitle = null, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 140;
  const c = makeCanvas(w, h);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.gradient) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (opts.ribbed) {
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    for (let x = 0; x < w; x += opts.ribStep || 12) {
      ctx.fillRect(x, 0, 2, h);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || Math.max(4, Math.round(h * 0.05));
    ctx.strokeRect(ctx.lineWidth * 0.5, ctx.lineWidth * 0.5, w - ctx.lineWidth, h - ctx.lineWidth);
  }

  if (opts.topBand) {
    const bh = Math.round(h * (opts.topBandFrac || 0.24));
    ctx.fillStyle = opts.topBand;
    ctx.fillRect(0, 0, w, bh);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;
  const titleSize = opts.titleSize || Math.round(h * (subtitle ? 0.36 : 0.48));
  ctx.font = `900 ${titleSize}px ${fontFam}`;
  const ty = subtitle ? h * 0.38 : h * 0.52;
  if (opts.stroke) {
    ctx.strokeStyle = opts.stroke;
    ctx.lineWidth = opts.strokeW || 4;
    ctx.strokeText(title, w * 0.5, ty, w - 24);
  }
  ctx.fillStyle = fg;
  ctx.fillText(title, w * 0.5, ty, w - 24);

  if (subtitle) {
    ctx.fillStyle = opts.subColor || fg;
    ctx.font = `700 ${opts.subSize || Math.round(h * 0.21)}px ${fontFam}`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 28);
  }
  return c;
}

function drawVerticalSignCanvas(bg, fg, lines, opts = {}) {
  const w = opts.w || 128;
  const h = opts.h || 512;
  const c = makeCanvas(w, h);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.topBand) {
    const bh = Math.round(h * (opts.topBandFrac || 0.14));
    ctx.fillStyle = opts.topBand;
    ctx.fillRect(0, 0, w, bh);
    if (opts.topText) {
      ctx.fillStyle = opts.topFg || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(w * (opts.topFontScale || 0.42))}px ${JP_SANS}`;
      ctx.fillText(opts.topText, w * 0.5, bh * 0.52, w - 10);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  const startY = opts.topBand ? Math.round(h * (opts.topBandFrac || 0.14)) + 16 : 22;
  const endY = h - 22;
  const availH = Math.max(40, endY - startY);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;

  const cols = lines.length;
  for (let col = 0; col < cols; col++) {
    const chars = [...lines[col]];
    const cx = w * (1 - (col + 0.5) / cols);
    const step = availH / Math.max(1, chars.length);
    const fontSize = Math.min(Math.round((w / cols) * 0.72), Math.round(step * 0.88));
    ctx.font = `900 ${fontSize}px ${fontFam}`;
    for (let i = 0; i < chars.length; i++) {
      const cy = startY + step * (i + 0.5);
      if (opts.stroke) {
        ctx.strokeStyle = opts.stroke;
        ctx.lineWidth = opts.strokeW || 4;
        ctx.strokeText(chars[i], cx, cy);
      }
      ctx.fillStyle = fg;
      ctx.fillText(chars[i], cx, cy);
    }
  }
  return c;
}

function drawClockFaceCanvas() {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f8f4ea';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#b4864b';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);
  ctx.strokeStyle = '#6f5129';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#2d241b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 20px ${JP_SERIF}`;
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(String(i), 128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76);
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 90, 128 + Math.sin(a) * 90);
    ctx.lineTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
    ctx.stroke();
  }
  ctx.strokeStyle = '#251e18';
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(166, 154);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(192, 146);
  ctx.stroke();
  ctx.fillStyle = '#b4864b';
  ctx.beginPath();
  ctx.arc(128, 128, 7, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function drawShiseidoPostersCanvas() {
  const c = makeCanvas(512, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#2a2a2d';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#2f5ca8';
  ctx.fillRect(14, 14, 148, 110);
  ctx.fillStyle = '#e5476e';
  ctx.fillRect(14, 14, 148, 28);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `900 18px ${JP_SANS}`;
  ctx.fillText('栃木ふるさと地図', 88, 32);
  ctx.font = `700 22px ${JP_SANS}`;
  ctx.fillText('最新版 発売中', 88, 78);
  ctx.fillStyle = '#fff5c8';
  ctx.fillRect(182, 14, 148, 228);
  ctx.strokeStyle = '#e5b828';
  ctx.lineWidth = 6;
  ctx.strokeRect(185, 17, 142, 222);
  ctx.fillStyle = '#333';
  ctx.font = `700 16px ${JP_SANS}`;
  ctx.fillText('さのまるの', 256, 40);
  ctx.fillText('たいせつな', 256, 62);
  ctx.fillText('たからもの', 256, 84);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(256, 128, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c83a32';
  ctx.fillRect(230, 98, 52, 14);
  ctx.fillStyle = '#111';
  ctx.font = `900 26px ${JP_SANS}`;
  ctx.fillText('発売中', 256, 186);
  ctx.fillStyle = '#222';
  ctx.fillRect(194, 206, 124, 26);
  ctx.fillStyle = '#fff';
  ctx.font = `700 15px ${JP_SANS}`;
  ctx.fillText('教科書販売店', 256, 224);
  ctx.fillStyle = '#c9bfb0';
  ctx.fillRect(350, 14, 148, 228);
  ctx.fillStyle = '#554d44';
  ctx.fillRect(362, 58, 124, 72);
  ctx.fillRect(362, 146, 124, 72);
  ctx.fillStyle = '#a82222';
  ctx.font = `900 24px ${JP_SERIF}`;
  ctx.fillText('足利・佐野の', 424, 38);
  ctx.font = `900 32px ${JP_SERIF}`;
  ctx.fillText('昭和', 424, 134);
  ctx.fillStyle = '#e7edf2';
  ctx.fillRect(14, 140, 148, 102);
  ctx.fillStyle = '#1f5a99';
  ctx.font = `900 16px ${JP_SANS}`;
  ctx.fillText('至誠堂書店', 88, 178);
  ctx.font = `700 13px ${JP_SANS}`;
  ctx.fillText('参考書・郷土史', 88, 208);
  ctx.fillStyle = '#3d332c';
  ctx.fillRect(0, 0, 8, 256);
  ctx.fillRect(168, 0, 8, 256);
  ctx.fillRect(336, 0, 8, 256);
  ctx.fillRect(504, 0, 8, 256);
  ctx.fillRect(0, 126, 512, 7);
  return c;
}

function drawStripedAwningCanvas(colA, colB, stripes = 12, text = null, textColor = '#1c1c1c') {
  const c = makeCanvas(256, 112);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fillRect(i * sw, 0, sw + 0.5, 112);
  }
  if (text) {
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillRect(12, 66, 232, 34);
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${JP_SANS}`;
    ctx.fillText(text, 128, 84, 224);
  }
  return c;
}

function drawNakadaShowcaseCanvas() {
  const c = makeCanvas(256, 192);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // Bright cream curtain & framed K artwork (matches t05906.jpg!)
  ctx.fillStyle = '#d4d0c5';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = 'rgba(130,122,108,0.35)';
  ctx.lineWidth = 6;
  for (let x = 18; x < 256; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 8, 192);
    ctx.stroke();
  }
  ctx.fillStyle = '#b45a36';
  ctx.font = `900 84px ${JP_SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('K', 20, 12);
  // Framed artwork along bottom sill
  ctx.fillStyle = '#243a56';
  ctx.fillRect(24, 134, 48, 42);
  ctx.strokeStyle = '#ece8df';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 134, 48, 42);
  ctx.fillStyle = '#8e2824';
  ctx.fillRect(184, 62, 52, 92);
  ctx.fillStyle = '#2e6a8e';
  ctx.fillRect(190, 108, 40, 40);
  // Dark mullions
  ctx.fillStyle = '#242628';
  ctx.fillRect(0, 0, 6, 192);
  ctx.fillRect(124, 0, 6, 192);
  ctx.fillRect(250, 0, 6, 192);
  ctx.fillRect(0, 186, 256, 6);
  return c;
}

function drawKirinRankaSignCanvas() {
  const c = makeCanvas(192, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f8f6f0';
  ctx.fillRect(0, 0, 192, 256);
  ctx.strokeStyle = '#2c2824';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 184, 248);
  ctx.fillStyle = '#c82026';
  ctx.fillRect(12, 12, 168, 66);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 40px "Arial", sans-serif`;
  ctx.fillText('KIRIN', 96, 46);
  ctx.fillStyle = '#1c1814';
  ctx.font = `700 20px ${JP_SANS}`;
  ctx.fillText('キリンビール', 96, 106);
  ctx.font = `900 34px ${JP_SERIF}`;
  ctx.fillText('らんか寿司', 96, 182, 166);
  return c;
}

function drawStopSignCanvas() {
  const c = makeCanvas(192, 192);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#c82220';
  ctx.fillRect(0, 0, 192, 192);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 176, 176);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 50px ${JP_SANS}`;
  ctx.fillText('止まれ', 96, 98, 160);
  return c;
}

function drawBeautySalonFasciaCanvas() {
  const c = makeCanvas(512, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f2f1ed';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#8b2428';
  ctx.fillRect(0, 16, 512, 54);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 30px "Arial", sans-serif`;
  ctx.fillText('BEAUTY SALON', 256, 44);
  ctx.fillStyle = '#282626';
  ctx.font = `800 24px "Arial", sans-serif`;
  ctx.fillText('COSMETICS  &  HAIR', 256, 98);
  return c;
}

function drawAedSignCanvas() {
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f6f6f4';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#c82422';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.fillStyle = '#c82422';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 40px "Arial", sans-serif`;
  ctx.fillText('AED', 64, 44);
  ctx.beginPath();
  ctx.arc(52, 86, 16, 0, Math.PI * 2);
  ctx.arc(76, 86, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(37, 90);
  ctx.lineTo(64, 118);
  ctx.lineTo(91, 90);
  ctx.closePath();
  ctx.fill();
  return c;
}

function drawYamatoDirCanvas() {
  const c = makeCanvas(384, 160);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, 384, 160);
  ctx.strokeStyle = '#1f3f7a';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 376, 152);
  ctx.fillStyle = '#1f3f7a';
  ctx.fillRect(0, 0, 384, 42);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 22px ${JP_SANS}`;
  ctx.fillText('医療法人 ヤマト医院', 192, 22);
  ctx.fillStyle = '#1f3f7a';
  ctx.textAlign = 'left';
  ctx.font = `700 20px ${JP_SANS}`;
  ctx.fillText('内科・外科・小児科', 20, 74);
  ctx.fillText('診療 9:00–12:00 / 14:00–18:00', 20, 110);
  ctx.fillStyle = '#1f3f7a';
  ctx.fillRect(302, 54, 64, 88);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = `900 44px "Arial", sans-serif`;
  ctx.fillText('P', 334, 88);
  ctx.font = `700 22px ${JP_SANS}`;
  ctx.fillText('←', 334, 126);
  return c;
}

// ---------------------------------------------------------------------------
// Strictly-CCW Subgroup Geometry Batch Builder (<= 5 draw calls per subgroup)
// ---------------------------------------------------------------------------
class SubgroupBatchBuilder {
  constructor(name, signAtlas) {
    this.name = name;
    this.signAtlas = signAtlas;
    this.opaque = [];
    this.metal = [];
    this.glass = [];
    this.glow = [];
    this.sign = [];
    this.stack = [new THREE.Matrix4()];
    this._tmpMat = new THREE.Matrix4();
    this._tmpPos = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpEuler = new THREE.Euler();
    this._tmpScale = new THREE.Vector3(1, 1, 1);
    this._tmpColor = new THREE.Color();
  }

  currentMatrix() {
    return this.stack[this.stack.length - 1];
  }

  push(x = 0, y = 0, z = 0, rotY = 0, rotX = 0, rotZ = 0) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rotX, rotY, rotZ, 'YXZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(1, 1, 1);
    this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    const next = new THREE.Matrix4().multiplyMatrices(this.currentMatrix(), this._tmpMat);
    this.stack.push(next);
  }

  pop() {
    if (this.stack.length > 1) this.stack.pop();
  }

  _normalize(geom, colorHex = null, uvEntry = null) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    if (g !== geom) geom.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (colorHex != null) {
      this._tmpColor.set(colorHex);
      const count = g.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = this._tmpColor.r;
        colors[i * 3 + 1] = this._tmpColor.g;
        colors[i * 3 + 2] = this._tmpColor.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    } else if (g.attributes.color) {
      g.deleteAttribute('color');
    }
    if (uvEntry) remapUvToRect(g, uvEntry);
    return g;
  }

  /** Verifies positive signed volume on closed BufferGeometry (ensures outward CCW normals). */
  _ensureOutwardCCW(geom) {
    const pos = geom.attributes.position;
    if (!pos) return geom;
    const idx = geom.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cross = new THREE.Vector3();
    let vol6 = 0;
    for (let i = 0; i < triCount; i++) {
      const i0 = idx ? idx.getX(i * 3) : i * 3;
      const i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
      const i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      cross.crossVectors(b, c);
      vol6 += a.dot(cross);
    }
    if (vol6 < 0) {
      const g = geom.index ? geom.toNonIndexed() : geom;
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i += 3) {
        const x1 = p.getX(i + 1),
          y1 = p.getY(i + 1),
          z1 = p.getZ(i + 1);
        p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
        p.setXYZ(i + 2, x1, y1, z1);
        if (uv) {
          const u1 = uv.getX(i + 1),
            v1 = uv.getY(i + 1);
          uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
          uv.setXY(i + 2, u1, v1);
        }
      }
      p.needsUpdate = true;
      if (uv) uv.needsUpdate = true;
      g.computeVertexNormals();
      return g;
    }
    return geom;
  }

  _pushTransformed(
    bucket,
    rawGeom,
    x,
    y,
    z,
    colorHex,
    rx = 0,
    ry = 0,
    rz = 0,
    uvEntry = null,
    verifyVolume = false,
  ) {
    const geom = verifyVolume ? this._ensureOutwardCCW(rawGeom) : rawGeom;
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'YXZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(1, 1, 1);
    this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._tmpMat.premultiply(this.currentMatrix());
    geom.applyMatrix4(this._tmpMat);
    bucket.push(this._normalize(geom, colorHex, uvEntry));
  }

  box(w, h, d, x, y, z, color, bucketName = 'opaque', rx = 0, ry = 0, rz = 0) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, new THREE.BoxGeometry(w, h, d), x, y, z, color, rx, ry, rz);
  }

  cyl(
    rt,
    rb,
    h,
    segs,
    x,
    y,
    z,
    color,
    bucketName = 'opaque',
    rx = 0,
    ry = 0,
    rz = 0,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
  ) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(
      b,
      new THREE.CylinderGeometry(rt, rb, h, segs, 1, false, thetaStart, thetaLength),
      x,
      y,
      z,
      color,
      rx,
      ry,
      rz,
    );
  }

  sphere(r, ws, hs, x, y, z, color, bucketName = 'opaque', sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, ws, hs);
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, g, x, y, z, color);
  }

  extrudeCCW(shape, depth, x, y, z, color, bucketName = 'opaque', ry = 0, rx = 0, rz = 0) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, g, x, y, z, color, rx, ry, rz, null, true);
  }

  /** Single-sided outward-facing UV-mapped sign quad (FrontSide safe). */
  signQuad(w, h, x, y, z, uvEntry, ry = 0, rx = 0, rz = 0) {
    if (!uvEntry) return;
    this._pushTransformed(this.sign, new THREE.PlaneGeometry(w, h), x, y, z, null, rx, ry, rz, uvEntry);
  }

  /**
   * FIXED double-sided sign panel: offsets front/back planes ALONG THE ROTATED
   * NORMAL (Math.sin(ry)*halfThick, 0, Math.cos(ry)*halfThick) so blade signs
   * rotated ±PI/2 NEVER z-fight or bury inside their box housings!
   */
  signDouble(w, h, x, y, z, uvEntry, ry = 0, halfThick = 0.03) {
    if (!uvEntry) return;
    const nx = Math.sin(ry) * halfThick;
    const nz = Math.cos(ry) * halfThick;
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(w, h),
      x + nx,
      y,
      z + nz,
      null,
      0,
      ry,
      0,
      uvEntry,
    );
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(w, h),
      x - nx,
      y,
      z - nz,
      null,
      0,
      ry + Math.PI,
      0,
      uvEntry,
    );
  }

  /** Strictly-CCW pitched gable roof with eave overhang & optional gable infill walls. */
  gableRoof(w, d, ridgeH, yBase, x, z, color, overhang = 0.55, ridgeAlongX = true, gableColor = null) {
    const rw = w + overhang * 2;
    const rd = d + overhang * 2;
    const shape = new THREE.Shape();
    if (ridgeAlongX) {
      // Strictly CCW triangle in XY: (-rd/2, 0) -> (rd/2, 0) -> (0, ridgeH)
      shape.moveTo(-rd * 0.5, 0);
      shape.lineTo(rd * 0.5, 0);
      shape.lineTo(0, ridgeH);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: rw, bevelEnabled: false });
      g.translate(0, 0, -rw * 0.5);
      g.rotateY(Math.PI * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, color, 0, 0, 0, null, true);
      if (gableColor) {
        const gs = new THREE.Shape();
        const gh = ridgeH * (d / rd);
        gs.moveTo(-d * 0.5, 0);
        gs.lineTo(d * 0.5, 0);
        gs.lineTo(0, gh);
        gs.closePath();
        const gg = new THREE.ExtrudeGeometry(gs, { depth: w, bevelEnabled: false });
        gg.translate(0, 0, -w * 0.5);
        gg.rotateY(Math.PI * 0.5);
        this._pushTransformed(this.opaque, gg, x, yBase, z, gableColor, 0, 0, 0, null, true);
      }
      this.box(rw + 0.14, 0.24, 0.32, x, yBase + ridgeH + 0.06, z, '#2c2f34');
    } else {
      shape.moveTo(-rw * 0.5, 0);
      shape.lineTo(rw * 0.5, 0);
      shape.lineTo(0, ridgeH);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: rd, bevelEnabled: false });
      g.translate(0, 0, -rd * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, color, 0, 0, 0, null, true);
      if (gableColor) {
        const gs = new THREE.Shape();
        const gh = ridgeH * (w / rw);
        gs.moveTo(-w * 0.5, 0);
        gs.lineTo(w * 0.5, 0);
        gs.lineTo(0, gh);
        gs.closePath();
        const gg = new THREE.ExtrudeGeometry(gs, { depth: d, bevelEnabled: false });
        gg.translate(0, 0, -d * 0.5);
        this._pushTransformed(this.opaque, gg, x, yBase, z, gableColor, 0, 0, 0, null, true);
      }
      this.box(0.32, 0.24, rd + 0.14, x, yBase + ridgeH + 0.06, z, '#2c2f34');
    }
  }

  /** Sloped lower kawara eave (下屋庇) projecting outward from +Z face. */
  geyaEave(w, proj, drop, yTop, zWall, roofHex = '#3a3d42', fasciaHex = '#28201b', addTiles = true) {
    const slopeLen = Math.hypot(proj, drop);
    const angle = Math.atan2(drop, proj);
    this.box(w, 0.16, slopeLen, 0, yTop - drop * 0.5, zWall + proj * 0.5, roofHex, 'opaque', angle);
    this.box(w, 0.22, 0.12, 0, yTop - drop - 0.04, zWall + proj + 0.02, fasciaHex);
    if (addTiles) {
      const count = Math.max(4, Math.floor(w / 0.65));
      const step = w / count;
      for (let i = 0; i < count; i++) {
        const tx = -w * 0.5 + step * (i + 0.5);
        this.cyl(
          0.06,
          0.06,
          0.11,
          6,
          tx,
          yTop - drop + 0.03,
          zWall + proj + 0.04,
          '#54585e',
          'opaque',
          Math.PI * 0.5,
        );
      }
    }
  }

  /** Framed window row on +Z face. */
  windowRow(
    count,
    winW,
    winH,
    spanW,
    yCenter,
    zFace,
    frameCol = '#34363a',
    glassCol = '#3d5266',
    depth = 0.08,
  ) {
    const step = spanW / count;
    for (let i = 0; i < count; i++) {
      const wx = -spanW * 0.5 + step * (i + 0.5);
      this.box(winW + 0.14, winH + 0.14, depth, wx, yCenter, zFace, frameCol);
      this.box(winW, winH, depth + 0.02, wx, yCenter, zFace + 0.015, glassCol, 'glass');
    }
  }

  /** Compact rear/side wall detailing so NO exterior elevation looks blank. */
  detailRearAndSides(w, d, h, wallTrimHex = '#56595e', winGlassHex = '#3a4c5c') {
    // Rear (-Z) windows + service door
    const rearCols = Math.max(1, Math.min(3, Math.floor(w / 3.4)));
    this.push(0, 0, 0, Math.PI);
    this.windowRow(
      rearCols,
      Math.min(1.8, (w * 0.65) / rearCols),
      1.25,
      w * 0.72,
      Math.min(h - 1.5, 5.1),
      d * 0.5 + 0.04,
      wallTrimHex,
      winGlassHex,
      0.06,
    );
    if (w >= 4.4) {
      this.box(1.15, 2.05, 0.09, -w * 0.28, 1.02, d * 0.5 + 0.04, '#6e7276', 'metal');
      this.box(0.82, 0.58, 0.34, w * 0.22, 0.62, d * 0.5 + 0.22, '#c8cac8', 'metal'); // AC outdoor unit
    }
    this.pop();
    // Side cornice caps & subtle rain downspouts
    this.box(0.08, h * 0.92, 0.08, -w * 0.5 - 0.04, h * 0.46, -d * 0.5 + 0.45, '#464a4e', 'metal');
    this.box(0.08, h * 0.92, 0.08, w * 0.5 + 0.04, h * 0.46, -d * 0.5 + 0.45, '#464a4e', 'metal');
  }

  finalize(materials) {
    const group = new THREE.Group();
    group.name = this.name;
    const shadowCasters = [];
    const meshes = [];
    let drawCalls = 0;

    const addBucket = (arr, mat, cast = false, receive = true, tag = '') => {
      if (arr.length === 0 || !mat) return;
      const merged = mergeGeometries(arr, false);
      for (const g of arr) g.dispose();
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${this.name}_${tag}`;
      // Strictly shadow-culled to <= 55m by update(); start disabled until near
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (cast) shadowCasters.push(mesh);
      meshes.push(mesh);
      group.add(mesh);
      drawCalls++;
    };

    addBucket(this.opaque, materials.opaque, true, true, 'opaque');
    addBucket(this.metal, materials.metal, true, true, 'metal');
    addBucket(this.glass, materials.glass, false, false, 'glass');
    addBucket(this.glow, materials.glow, false, false, 'glow');
    addBucket(this.sign, materials.sign, false, false, 'sign');

    return { group, shadowCasters, meshes, drawCalls };
  }
}

// ---------------------------------------------------------------------------
// Sign Atlas Registration
// ---------------------------------------------------------------------------
function registerAllSigns(a) {
  return {
    // Yorozucho / Tono / Gion
    rionetMain: a.add(
      drawSignCanvas('#1c79c7', '#ffffff', 'リオネットセンター佐野', 'FAX 0283-24-3122  9:00-18:00', {
        w: 512,
        h: 140,
      }),
      '#1c79c7',
    ),
    rionetRed: a.add(
      drawSignCanvas('#c82824', '#ffffff', '補聴器', null, { w: 256, h: 112, border: '#ffffff' }),
      '#c82824',
    ),
    rionetBlade: a.add(
      drawVerticalSignCanvas('#f4f6f8', '#1c5eb8', ['リオネットセンター佐野'], {
        w: 112,
        h: 448,
        border: '#1c5eb8',
      }),
      '#f4f6f8',
    ),
    tosekiSign: a.add(
      drawSignCanvas('#edeae4', '#2c221d', '佐野東石美術館', '東京石灰工業株式会社', {
        w: 512,
        h: 128,
        serif: true,
      }),
      '#edeae4',
    ),
    tosekiClock: a.add(drawClockFaceCanvas(), '#f8f4ea'),
    shiseidoPosters: a.add(drawShiseidoPostersCanvas(), '#2a2a2d'),
    shiseidoFascia: a.add(
      drawSignCanvas('#6f5850', '#f5f0e6', '至誠堂書店', null, { w: 384, h: 96, serif: true }),
      '#6f5850',
    ),
    fujiyaSign: a.add(
      drawSignCanvas('#eef2f6', '#2a4d78', 'フジヤ', 'TONOMACHI', { w: 320, h: 96, border: '#6d9ec8' }),
      '#eef2f6',
    ),
    kanekoSign: a.add(
      drawSignCanvas('#5a3b30', '#f2d98d', '金　子', null, { w: 256, h: 96, serif: true }),
      '#5a3b30',
    ),
    yamaguchiSign: a.add(
      drawSignCanvas('#9ab9c5', '#1d3240', '山口果実店', null, { w: 384, h: 96, serif: true }),
      '#9ab9c5',
    ),
    beautySalon: a.add(drawBeautySalonFasciaCanvas(), '#f2f1ed'),
    suntoryRed: a.add(
      drawSignCanvas('#8f9397', '#3a2420', 'サントリーレッド', null, {
        w: 512,
        h: 128,
        ribbed: true,
        ribStep: 14,
        titleSize: 56,
      }),
      '#8f9397',
    ),
    fujiSenbei: a.add(
      drawSignCanvas('#e4e1d8', '#3c3632', '不二せんべい', null, {
        w: 384,
        h: 96,
        serif: true,
        border: '#8c887e',
      }),
      '#e4e1d8',
    ),
    hanakichiP: a.add(
      drawVerticalSignCanvas('#f4f4f0', '#2b5e42', ['花きち', 'P'], { w: 96, h: 256, border: '#2b5e42' }),
      '#f4f4f0',
    ),
    harmonyStand: a.add(
      drawSignCanvas('#dcecf5', '#b82824', 'ハーモニーホール', '催事案内', {
        w: 192,
        h: 256,
        border: '#2a6aa8',
        titleSize: 28,
      }),
      '#dcecf5',
    ),
    uoyoshiSign: a.add(
      drawSignCanvas('#f2efe8', '#1d1c1a', '魚　良', null, {
        w: 384,
        h: 144,
        serif: true,
        titleSize: 82,
        border: '#2c2924',
        borderW: 8,
      }),
      '#f2efe8',
    ),
    inariTablet: a.add(
      drawVerticalSignCanvas('#d4d5cf', '#2b2d2f', ['正一位', '地久稲荷神社'], {
        w: 112,
        h: 320,
        serif: true,
      }),
      '#d4d5cf',
    ),
    jisateiSign: a.add(
      drawSignCanvas('#2d251e', '#f3dfb0', '味菜亭', 'JISATEI', {
        w: 384,
        h: 108,
        border: '#b89448',
        serif: true,
      }),
      '#2d251e',
    ),
    stopSign: a.add(drawStopSignCanvas(), '#c82220'),

    // Aisatsu-dori (Takasago-cho)
    gunmaPylon: a.add(
      drawVerticalSignCanvas('#009f7f', '#ffffff', ['群馬銀行'], {
        w: 128,
        h: 512,
        topBand: '#163834',
        topText: 'GB',
        topBandFrac: 0.16,
      }),
      '#009f7f',
    ),
    hankoBlade: a.add(
      drawVerticalSignCanvas('#f4f2ee', '#c42824', ['ハンコ'], { w: 96, h: 320, border: '#c42824' }),
      '#f4f2ee',
    ),
    hankoNobori: a.add(
      drawVerticalSignCanvas('#c82824', '#ffffff', ['実印はんこ'], { w: 96, h: 320 }),
      '#c82824',
    ),
    cleaningSign: a.add(
      drawSignCanvas('#e44d8a', '#ffffff', 'クリーニング', '洋服のリフォーム', {
        w: 512,
        h: 128,
        border: '#ffffff',
      }),
      '#e44d8a',
    ),
    qualierSign: a.add(
      drawSignCanvas('#1d6ab0', '#ffffff', '進学塾 QUALIER', null, { w: 384, h: 108 }),
      '#1d6ab0',
    ),
    qualierBlade: a.add(
      drawVerticalSignCanvas('#1d6ab0', '#ffffff', ['QUALIER', '進学塾'], { w: 112, h: 384 }),
      '#1d6ab0',
    ),
    ishiiWall: a.add(
      drawSignCanvas('#ece9e2', '#268a46', '石井眼科', null, { w: 384, h: 96, serif: true }),
      '#ece9e2',
    ),
    ishiiPylon: a.add(
      drawVerticalSignCanvas('#2b9b4b', '#ffffff', ['石井眼科'], { w: 112, h: 448, border: '#1d6c34' }),
      '#2b9b4b',
    ),
    obanaPylon: a.add(
      drawVerticalSignCanvas('#f2f1ed', '#c84624', ['スーパーオバナ'], {
        w: 128,
        h: 480,
        border: '#1f2326',
        borderW: 8,
        stroke: '#1f2326',
        strokeW: 3,
      }),
      '#f2f1ed',
    ),
    kojimaBlade: a.add(
      drawVerticalSignCanvas('#f0eee8', '#1e2c3a', ['小島プロパン㈱'], { w: 112, h: 448, border: '#384654' }),
      '#f0eee8',
    ),
    kojimaFascia: a.add(
      drawSignCanvas('#e6e4de', '#1e242a', '小島プロパンガス㈱', null, { w: 512, h: 96, border: '#46484c' }),
      '#e6e4de',
    ),

    // Mikazuki-dori & Nakacho-dori
    nakadaFascia: a.add(
      drawSignCanvas('#c8cbcf', '#b82822', 'ナカダパン', 'BAKERY NAKADA', { w: 448, h: 108 }),
      '#c8cbcf',
    ),
    nakadaBanner: a.add(
      drawVerticalSignCanvas('#b82c24', '#fff5d8', ['桜あんぱん'], { w: 112, h: 384 }),
      '#b82c24',
    ),
    nakadaShowcase: a.add(drawNakadaShowcaseCanvas(), '#d4d0c5'),
    yamadayaSign: a.add(
      drawSignCanvas('#8a8d91', '#222224', '山田屋酒店', null, { w: 384, h: 96, serif: true }),
      '#8a8d91',
    ),
    yamadayaBlade: a.add(
      drawVerticalSignCanvas('#f2f1eb', '#1e3858', ['山田屋酒店', '清酒松竹梅'], {
        w: 128,
        h: 420,
        serif: true,
        border: '#999999',
      }),
      '#f2f1eb',
    ),
    saltSign: a.add(
      drawSignCanvas('#1d1e20', '#ffffff', '塩', null, { w: 128, h: 128, titleSize: 84, border: '#ffffff' }),
      '#1d1e20',
    ),
    ohashiBlade: a.add(
      drawVerticalSignCanvas('#f4f4f0', '#242830', ['大橋商事', '贈答品一般食品'], {
        w: 128,
        h: 448,
        border: '#4a4e54',
      }),
      '#f4f4f0',
    ),
    yashikaaMens: a.add(
      drawSignCanvas('#f4f3ef', '#1e1c1a', '男子服', null, {
        w: 256,
        h: 96,
        titleSize: 54,
        border: '#383430',
      }),
      '#f4f3ef',
    ),
    yashikaaLadies: a.add(
      drawSignCanvas('#f4f3ef', '#1e1c1a', '婦人服', null, {
        w: 256,
        h: 96,
        titleSize: 54,
        border: '#383430',
      }),
      '#f4f3ef',
    ),
    yashikaaAwning: a.add(
      drawStripedAwningCanvas('#968c7c', '#dcd4c4', 10, 'ヤシカア LADIES & MENS', '#2b241e'),
      '#968c7c',
    ),
    nakadaFactorySign: a.add(
      drawSignCanvas('#dcd5c4', '#4a3d30', '中田のパン工場', null, {
        w: 512,
        h: 128,
        serif: true,
        border: '#6e6456',
      }),
      '#dcd5c4',
    ),
    rankaWall: a.add(
      drawSignCanvas('#e8e3d8', '#22201d', '藍　花', 'TEL 2-1518', { w: 448, h: 128, serif: true }),
      '#e8e3d8',
    ),
    kirinRanka: a.add(drawKirinRankaSignCanvas(), '#f8f6f0'),
    katoWall: a.add(drawSignCanvas('#eceee9', '#1e2824', 'カトウ薬局', null, { w: 448, h: 112 }), '#eceee9'),
    katoBlade: a.add(
      drawVerticalSignCanvas('#2a8d7e', '#ffffff', ['カトウ薬局'], { w: 112, h: 448, border: '#1d665b' }),
      '#2a8d7e',
    ),
    kenkoSign: a.add(
      drawSignCanvas('#f2c828', '#2b2418', '健康の森', '相談薬局', { w: 256, h: 112, border: '#8c6c18' }),
      '#f2c828',
    ),
    katoParkSign: a.add(
      drawSignCanvas('#f4f6f4', '#246b48', 'カトウ薬局専用', 'お客様駐車場', {
        w: 384,
        h: 112,
        border: '#246b48',
      }),
      '#f4f6f4',
    ),
    aedDecal: a.add(drawAedSignCanvas(), '#f6f6f4'),
    yamatoBlade: a.add(
      drawVerticalSignCanvas('#1d3e72', '#ffffff', ['ヤマト医院', '内科　外科'], {
        w: 128,
        h: 480,
        border: '#ffffff',
      }),
      '#1d3e72',
    ),
    yamatoDir: a.add(drawYamatoDirCanvas(), '#f4f6f8'),
    towaPylon: a.add(
      drawVerticalSignCanvas('#1d58a8', '#ffffff', ['東和銀行'], {
        w: 128,
        h: 512,
        topBand: '#ffffff',
        topFg: '#1d58a8',
        topText: 'TOWA',
        topBandFrac: 0.2,
        topFontScale: 0.28,
      }),
      '#1d58a8',
    ),
    yamatoyaSign: a.add(
      drawSignCanvas('#cabca6', '#b8882e', '大 和 屋', '食料品店', { w: 384, h: 108, serif: true }),
      '#cabca6',
    ),
    yamatoyaAwning: a.add(drawStripedAwningCanvas('#c8342e', '#f6f3ec', 14), '#c8342e'),
    mugiyaSign: a.add(
      drawVerticalSignCanvas('#f4e69a', '#2c2218', ['むぎや'], { w: 96, h: 256, border: '#463828' }),
      '#f4e69a',
    ),
    panasonicSign: a.add(
      drawSignCanvas('#1654a8', '#ffffff', 'Panasonic', 'eco ideas (有)落合電気商工社', {
        w: 448,
        h: 128,
        subSize: 22,
      }),
      '#1654a8',
    ),
    kyozomeBlade: a.add(
      drawVerticalSignCanvas('#7e2430', '#f6f2ea', ['京染のかとう'], { w: 96, h: 384, serif: true }),
      '#7e2430',
    ),
    unagiFlag: a.add(
      drawVerticalSignCanvas('#f6f5f0', '#24221f', ['うなぎ'], {
        w: 96,
        h: 320,
        serif: true,
        border: '#b82824',
      }),
      '#f6f5f0',
    ),
    nakachoBanner: a.add(
      drawVerticalSignCanvas('#f4f2ec', '#222830', ['仲町通り'], {
        w: 96,
        h: 288,
        serif: true,
        border: '#2c7bb6',
      }),
      '#f4f2ec',
    ),
  };
}

// ---------------------------------------------------------------------------
// Subgroup 1: 万町・殿町通り・ギオン小路 (Corridor 06)
// ---------------------------------------------------------------------------
function buildYorozuchoTono(b, s, getHeightAt) {
  // 0. FIXED Twin Wing-Arch Gateway Pillars (ギオン小路 — COMPLETELY OUTSIDE carriageway!)
  // North curb of 例幣使街道 is z=296.70; pillars sit on north sidewalk apron at z=294.5.
  for (const px of GION_GATEWAY_PILLARS.px) {
    const py = getHeightAt(px, GION_GATEWAY_PILLARS.pz);
    b.push(px, py, GION_GATEWAY_PILLARS.pz, px < GION_GATEWAY_PILLARS.centerX ? 0 : Math.PI);
    b.box(0.62, 1.35, 0.62, 0, 0.52, 0, '#44484d');
    b.box(0.5, 0.16, 0.5, 0, 1.24, 0, '#5a6066', 'metal');
    b.box(0.22, 3.65, 0.22, 0, 3.05, 0, '#32363a', 'metal');
    b.box(0.42, 0.26, 0.42, 0, 4.78, 0, '#b4b9be', 'metal');
    b.box(1.55, 0.08, 0.92, 0.65, 5.22, 0, '#c8ced4', 'metal', 0, 0, 0.34);
    b.box(1.25, 0.08, 0.72, 1.15, 5.72, 0, '#aeb5bc', 'metal', 0, 0, 0.52);
    b.box(0.32, 0.08, 0.32, 0.18, 4.92, 0, '#fff2c8', 'glow');
    b.pop();
  }

  // 1. id=2469 リオネットセンター佐野 (t051001..02.jpg)
  {
    const sp = SPEC_BY_ID.get(2469);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#dadbd8');
    b.box(w + 0.18, 0.28, d + 0.18, 0, h + 0.12, 0, '#62666b');
    // Cobalt blue fascia ONLY on SOUTH (+Z) wall (removed bogus east blue fascia per t051002.jpg!)
    b.signQuad(7.6, 1.18, 0, 3.65, d * 0.5 + 0.1, s.rionetMain);
    // Bold red 補聴器 corner projecting sign (fixed signDouble normal!)
    b.box(0.18, 0.96, 1.65, w * 0.5 + 0.45, 3.55, d * 0.5 - 0.1, '#c82824');
    b.signDouble(1.6, 0.88, w * 0.5 + 0.45, 3.55, d * 0.5 - 0.1, s.rionetRed, Math.PI * 0.5, 0.11);
    // East wall (+X): grey horizontal tile band, cantilevered 2F white balcony + railing + sat dish (t051002.jpg)
    b.box(0.12, h - 0.4, d - 0.4, w * 0.5 + 0.04, h * 0.5, 0, '#b5b8bc');
    b.box(0.95, 0.22, 4.6, w * 0.5 + 0.48, 4.15, -1.0, '#eceee9');
    b.box(0.08, 0.98, 4.5, w * 0.5 + 0.92, 4.72, -1.0, '#2e3236', 'metal');
    b.box(0.14, 1.6, 3.4, w * 0.5 + 0.06, 5.05, -1.0, '#3a4c5c', 'glass');
    b.cyl(0.36, 0.36, 0.08, 10, w * 0.5 + 0.72, 6.25, -3.6, '#eceef0', 'metal', 0, 0.4, Math.PI * 0.42);
    // 1F storefront glazing & 2F windows
    b.windowRow(1, 7.2, 2.5, 7.8, 1.4, d * 0.5 + 0.04, '#2e3135', '#2c3d4c');
    b.windowRow(2, 3.1, 1.45, 7.8, 5.2, d * 0.5 + 0.04, '#2e3135', '#3d5164');
    b.detailRearAndSides(w, d, h);
    b.pop();

    // Tall freestanding SW vertical blade sign 'リオネットセンター佐野' (t051001.jpg)
    const bx = RIONET_BLADE_SIGN.x,
      bz = RIONET_BLADE_SIGN.z,
      bh = RIONET_BLADE_SIGN.h;
    b.push(bx, getHeightAt(bx, bz), bz, 0);
    b.cyl(0.09, 0.11, bh, 8, 0, bh * 0.5, 0, '#787e84', 'metal');
    b.box(0.92, 3.4, 0.22, 0, bh - 1.7, 0, '#f4f6f8');
    b.signDouble(0.88, 3.3, 0, bh - 1.7, 0, s.rionetBlade, 0, 0.13);
    b.pop();

    // Low concrete-block perimeter wall & pine tree west of id=2469 (t051001.jpg)
    const wy = getHeightAt(-195.0, 293.0);
    b.box(26.0, 1.6, 0.28, -195.0, wy + 0.75, 293.0, '#9fa19c');
    b.box(26.2, 0.14, 0.36, -195.0, wy + 1.58, 293.0, '#b8bab5');
    b.cyl(0.18, 0.26, 2.8, 7, -187.5, wy + 1.4, 291.2, '#5a4332');
    b.sphere(1.65, 10, 7, -187.5, wy + 3.4, 291.2, '#345530', 'opaque', 1.35, 0.72, 1.15);
    b.sphere(1.2, 8, 6, -186.2, wy + 3.9, 290.8, '#3e6438', 'opaque', 1.1, 0.68, 1.0);
  }

  // 2. id=409 佐野東石美術館 (clamped east face x=-244.5, FIXED buried east window bug!)
  {
    const sp = SPEC_BY_ID.get(409);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ecebe6');
    b.box(w + 0.24, 0.36, d + 0.24, 0, h + 0.14, 0, '#9a9b99');
    b.box(5.0, 4.4, 0.46, 0, 2.2, d * 0.5 + 0.18, '#5c3329');
    b.box(3.5, 3.2, 0.5, 0, 1.65, d * 0.5 + 0.22, '#2d3740', 'glass');
    b.signQuad(4.8, 0.95, 0, 4.65, d * 0.5 + 0.34, s.tosekiSign);
    b.cyl(0.66, 0.66, 0.16, 14, 0, 6.25, d * 0.5 + 0.1, '#c89642', 'metal', Math.PI * 0.5);
    b.box(3.0, 3.0, 0.24, 0, 9.15, d * 0.5 + 0.1, '#b88854', 'metal');
    b.signQuad(2.64, 2.64, 0, 9.15, d * 0.5 + 0.25, s.tosekiClock);
    // FIXED: east mosaic bay windows rotated onto EAST (+X) face onto 殿町通り!
    for (const lz of [-6.0, 2.0, 7.5]) {
      b.box(0.22, 8.8, 3.8, w * 0.5 + 0.04, 6.2, lz, '#6a584c');
      b.push(w * 0.5 + 0.08, 0, lz, Math.PI * 0.5);
      b.windowRow(1, 2.6, 1.55, 2.8, 8.5, 0.08, '#3a3430', '#404c56', 0.08);
      b.windowRow(1, 2.6, 1.55, 2.8, 5.2, 0.08, '#3a3430', '#404c56', 0.08);
      b.pop();
    }
    for (const bx of [-3.1, -1.5, 1.5, 3.1]) {
      b.cyl(0.075, 0.075, 0.85, 8, bx, 0.42, d * 0.5 + 0.9, '#c8ced4', 'metal');
    }
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 3. id=462 4Fオレンジ帯ビル (quarter-circle swept SW corner extrusion + E/SE HVAC louvers!)
  {
    const sp = SPEC_BY_ID.get(462);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    const rad = 4.2;
    const makeSweptShape = (hw, hd, r) => {
      // Footprint extruded along Y after rotateX(-PI/2); keep XY CCW!
      const s2 = new THREE.Shape();
      s2.moveTo(-hw + r, -hd);
      s2.lineTo(hw, -hd);
      s2.lineTo(hw, hd);
      s2.lineTo(-hw, hd);
      s2.lineTo(-hw, -hd + r);
      // Quarter circle curving outward from (-hw, -hd+r) to (-hw+r, -hd)
      // Stop at segs - 1 so closePath() closes to moveTo(-hw + r, -hd) with no duplicate vertex.
      const segs = 10;
      for (let i = 1; i < segs; i++) {
        const a = Math.PI + (i / segs) * (Math.PI * 0.5);
        s2.lineTo(-hw + r + Math.cos(a) * r, -hd + r + Math.sin(a) * r);
      }
      s2.closePath();
      return s2;
    };
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // Core blush-pink swept body rotated so curved corner is at SW (-X, +Z)
    const bodyShape = makeSweptShape(w * 0.5, d * 0.5, rad);
    b.extrudeCCW(bodyShape, h + SINK, 0, -SINK, 0, '#dcc0bc', 'opaque', 0, -Math.PI * 0.5);
    for (const ry of [4.2, 7.4, 10.6, 13.8]) {
      const bandShape = makeSweptShape(w * 0.5 + 0.22, d * 0.5 + 0.22, rad + 0.15);
      b.extrudeCCW(bandShape, 0.88, 0, ry - 0.44, 0, '#df5b25', 'opaque', 0, -Math.PI * 0.5);
      if (ry < 13.5) {
        b.box(w - rad + 0.2, 2.15, 0.22, rad * 0.5, ry + 1.6, d * 0.5 + 0.04, '#4a5a6a', 'glass');
        b.box(0.22, 2.15, d - rad + 0.2, -w * 0.5 - 0.04, ry + 1.6, -rad * 0.5, '#4a5a6a', 'glass');
      }
      // Orange end-tabs on east wall (t051001.jpg)
      b.box(0.55, 0.88, 0.48, w * 0.5 + 0.22, ry, d * 0.5 - 0.65, '#df5b25');
    }
    // East wall (+X) 2 HVAC louver vent stacks & SE bay (+Z) 1 louver vent stack (t051012.jpg)
    for (let vy = 2.2; vy <= 12.2; vy += 3.2) {
      b.box(0.18, 2.2, 2.6, w * 0.5 + 0.08, vy, 2.5, '#6a6e72', 'metal');
      b.box(0.18, 2.2, 2.0, w * 0.5 + 0.08, vy, -3.2, '#6a6e72', 'metal');
      b.box(2.0, 2.2, 0.18, w * 0.5 - 2.4, vy, d * 0.5 + 0.08, '#6a6e72', 'metal');
    }
    // 1F dark salmon piers & cream double doors wrapping SW/W/S
    for (const px of [-2.8, 0.8, 4.4, 6.8]) {
      b.box(0.95, 3.8, 0.52, px, 1.9, d * 0.5 + 0.06, '#9c625b');
    }
    for (const pz of [-5.2, -1.6, 2.0]) {
      b.box(0.52, 3.8, 0.95, -w * 0.5 - 0.06, 1.9, pz, '#9c625b');
    }
    b.box(2.4, 2.8, 0.14, 2.6, 1.4, d * 0.5 + 0.08, '#e8e3be');
    b.box(0.14, 2.8, 2.4, -w * 0.5 - 0.08, 1.4, -3.4, '#e8e3be');
    b.box(w - rad, 0.1, 0.1, rad * 0.5, h + 0.95, d * 0.5 - 0.3, '#c8ced4', 'metal');
    b.box(0.1, 0.1, d - rad, -w * 0.5 + 0.3, h + 0.95, -rad * 0.5, '#c8ced4', 'metal');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 4. id=1949 至誠堂書店 (t051009.jpg)
  {
    const sp = SPEC_BY_ID.get(1949);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#9d7e76');
    b.box(1.5, h, 0.42, -w * 0.5 + 0.75, h * 0.5, d * 0.5 + 0.08, '#d8d5ce');
    b.signQuad(6.2, 2.95, 0.9, 1.85, d * 0.5 + 0.12, s.shiseidoPosters);
    b.signQuad(5.2, 0.92, 0.8, 3.9, d * 0.5 + 0.16, s.shiseidoFascia);
    b.windowRow(3, 1.8, 1.35, 7.6, 5.55, d * 0.5 + 0.06, '#443a35', '#3e5262');
    b.box(2.4, 0.18, 0.95, -2.5, 3.15, d * 0.5 + 0.48, '#55585c', 'metal');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 5. id=3446 フジヤ付近 クリーム・水色看板建築 (NEW — t051008.jpg!)
  {
    const sp = SPEC_BY_ID.get(3446);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ece8d8');
    // Sky-blue vertical pilasters & horizontal trim bands (t051008.jpg)
    b.box(0.55, h + 0.2, 0.22, -w * 0.5 + 0.28, h * 0.5, d * 0.5 + 0.08, '#8eaed0');
    b.box(0.55, h + 0.2, 0.22, w * 0.5 - 0.28, h * 0.5, d * 0.5 + 0.08, '#8eaed0');
    b.box(w + 0.18, 0.62, 0.34, 0, 3.45, d * 0.5 + 0.12, '#8eaed0');
    b.gableRoof(w, d, 1.9, h, 0, 0, '#96a0aa', 0.38, false, '#e4e0d2');
    b.signQuad(3.4, 0.86, 0, 3.95, d * 0.5 + 0.18, s.fujiyaSign);
    b.windowRow(2, 1.85, 1.38, w - 1.5, 5.45, d * 0.5 + 0.08, '#c8d4e0', '#3f5466');
    b.box(w - 0.8, 2.7, 0.16, 0, 1.35, d * 0.5 + 0.06, '#364654', 'glass');
    b.box(w - 0.2, 0.22, 1.1, 0, 3.05, d * 0.5 + 0.55, '#5a6672', 'metal', 0.12);
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 6. id=671 金子 3Fレンガタイル看板建築 (NEW — t051008.jpg!)
  {
    const sp = SPEC_BY_ID.get(671);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#6c4236');
    // White horizontal siding side wall visible along street perspective (t051008.jpg!)
    b.box(0.14, h - 0.4, d - 0.4, w * 0.5 + 0.03, h * 0.5, 0, '#e6e4de');
    b.gableRoof(w, d, 2.2, h, 0, 0, '#3a3e44', 0.35, false, '#6c4236');
    b.signQuad(3.4, 0.96, 0, 3.85, d * 0.5 + 0.14, s.kanekoSign);
    // 2F & 3F dark sliding windows with black iron balconies + satellite dish
    for (const wy of [5.4, 8.2]) {
      b.windowRow(2, 2.2, 1.4, w - 3.0, wy, d * 0.5 + 0.08, '#2b2624', '#384654');
      b.box(w - 2.6, 0.72, 0.08, 0, wy - 0.48, d * 0.5 + 0.42, '#222428', 'metal');
    }
    b.cyl(0.32, 0.32, 0.08, 10, 1.8, 7.6, d * 0.5 + 0.55, '#eceef0', 'metal', Math.PI * 0.45);
    b.box(w - 1.6, 2.95, 0.16, 0, 1.48, d * 0.5 + 0.06, '#90969c', 'metal'); // corrugated 1F shutter
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 7. id=799 山口果実店 (clamped w=6.2 + striped gable + NW corner planter conifer, t051013.jpg)
  {
    const sp = SPEC_BY_ID.get(799);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#b4cdd6');
    b.gableRoof(w, d, 2.35, h, 0, 0, '#4d4c49', 0.32, false, '#b4cdd6');
    // Pale horizontal stripe bands on gable pediment (t051013.jpg)
    b.box(w * 0.78, 0.24, 0.08, 0, h + 0.45, d * 0.5 + 0.04, '#cfd6da');
    b.box(w * 0.48, 0.24, 0.08, 0, h + 1.25, d * 0.5 + 0.04, '#cfd6da');
    // Iconic GIANT 3D glossy red apple emblem
    b.sphere(0.68, 14, 10, 0, h + 1.05, d * 0.5 + 0.18, '#b82d26', 'opaque', 1.05, 0.98, 0.42);
    b.box(0.08, 0.36, 0.08, 0.04, h + 1.75, d * 0.5 + 0.18, '#4a321d', 'opaque', 0, 0, -0.2);
    b.sphere(0.22, 8, 6, 0.22, h + 1.72, d * 0.5 + 0.2, '#3d7d38', 'opaque', 1.4, 0.55, 0.35);
    b.windowRow(4, 1.2, 1.55, w - 0.8, 5.4, d * 0.5 + 0.08, '#d4d8dc', '#4c5e6c');
    b.signQuad(4.8, 0.86, 0, 3.85, d * 0.5 + 0.12, s.yamaguchiSign);
    b.cyl(
      0.62,
      0.62,
      w - 0.3,
      8,
      0,
      2.85,
      d * 0.5 + 0.32,
      '#86aebc',
      'opaque',
      0,
      0,
      Math.PI * 0.5,
      0,
      Math.PI * 0.5,
    );
    b.box(w - 0.8, 2.45, 0.12, 0, 1.25, d * 0.5 + 0.06, '#2a3640', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();

    // NW corner planter with conifer (t051013.jpg)
    const py = getHeightAt(-236.2, 310.8);
    b.box(1.5, 0.62, 1.5, -236.2, py + 0.31, 310.8, '#989a94');
    b.cyl(0.12, 0.18, 1.2, 6, -236.2, py + 1.1, 310.8, '#4e392a');
    b.cyl(0.08, 1.15, 2.8, 9, -236.2, py + 2.6, 310.8, '#284a2a');
  }

  // 8. id=494 BEAUTY SALON / COSMETICS (NEW — t051013.jpg!)
  {
    const sp = SPEC_BY_ID.get(494);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ecebe6');
    b.box(w + 0.18, 0.32, d + 0.18, 0, h + 0.12, 0, '#b8b8b2');
    b.signQuad(w - 0.6, 1.18, 0, 4.35, d * 0.5 + 0.12, s.beautySalon);
    // Tall recessed 1F parking/entry portal
    b.box(w - 1.4, 3.3, 0.25, 0, 1.65, d * 0.5 - 0.85, '#262b30', 'glass');
    b.box(0.8, 3.5, 1.1, -w * 0.5 + 0.4, 1.75, d * 0.5 - 0.5, '#e2e0da');
    b.box(0.8, 3.5, 1.1, w * 0.5 - 0.4, 1.75, d * 0.5 - 0.5, '#e2e0da');
    b.box(w, 0.52, 1.2, 0, 3.45, d * 0.5 + 0.18, '#dfddd6');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 9. id=511 例幣使街道南側 古町家（ブルーシート補修, NEW — t051013.jpg!）
  {
    const sp = SPEC_BY_ID.get(511);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#4a3c30');
    b.gableRoof(w, d, 2.25, h, 0, 0, '#3e4248', 0.55, true, '#3e3228');
    // Signature draped folded blue repair tarps (east roof slope & 1F north doorway)
    b.box(4.2, 0.14, 3.6, -1.8, h + 0.95, 2.8, '#2862a8', 'opaque', 0.42);
    b.box(3.4, 1.85, 0.16, 1.4, 2.35, d * 0.5 + 0.18, '#245c9e', 'opaque', -0.14);
    b.geyaEave(w + 0.2, 1.05, 0.62, 3.65, d * 0.5, '#464a50', '#2b241e', true);
    b.windowRow(3, 1.8, 1.25, w - 1.6, 4.95, d * 0.5 + 0.06, '#2b231d', '#344048');
    b.box(w - 1.4, 2.3, 0.12, 0, 1.15, d * 0.5 + 0.06, '#2e261f');
    b.box(0.14, 0.16, 4.4, -w * 0.5 - 0.08, 2.8, d * 0.5 - 2.6, '#7a523e', 'metal', 0, 0, -0.22);
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 10. id=1691 サントリーレッド 看板建築町家 (NEW — t051001.jpg & t051013.jpg!)
  {
    const sp = SPEC_BY_ID.get(1691);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d - 1.2, 0, (h - SINK) * 0.5, -0.6, '#463b32');
    // Ribbed grey corrugated metal 2F parapet facade facing NORTH (-Z)
    b.box(w + 0.08, h + 0.8, 0.55, 0, (h + 0.8) * 0.5, d * 0.5 - 0.28, '#8a8e92', 'metal');
    b.signQuad(w - 0.3, 2.25, 0, 5.25, d * 0.5 + 0.08, s.suntoryRed);
    // Flat projecting lower eave over recessed dark 1F shutter/garage opening
    b.box(w + 0.18, 0.26, 1.15, 0, 3.2, d * 0.5 + 0.45, '#585c60', 'metal');
    b.box(w - 1.2, 2.65, 0.16, 0, 1.32, d * 0.5 - 0.35, '#2b2d30');
    b.gableRoof(w, d - 1.6, 2.0, h, 0, -0.8, '#3f4348', 0.45, true, '#3d342c');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 11. id=598 不二せんべい（東側）＋ 魚良（西側）ICONIC DOUBLE SHOPFRONT (NEW — t051001.jpg!)
  {
    const sp = SPEC_BY_ID.get(598);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp; // yaw=PI -> local -X is WORLD EAST (+X), local +X is WORLD WEST (-X)!
    b.push(sp.cx, y, sp.cz, sp.yaw);
    const halfW = w * 0.5;

    // EAST half (local x = -halfW..0): 不二せんべい white plastered 2F 看板建築
    b.box(halfW, h + SINK, d, -halfW * 0.5, (h - SINK) * 0.5, 0, '#e2e0d6');
    b.box(halfW + 0.12, 0.42, 0.48, -halfW * 0.5, h + 0.18, d * 0.5 - 0.16, '#dad7cc');
    b.gableRoof(halfW, d - 0.8, 1.9, h, -halfW * 0.5, -0.4, '#3a3e44', 0.38, true, '#d8d5ca');
    b.signQuad(halfW - 0.4, 0.84, -halfW * 0.5, 3.62, d * 0.5 + 0.08, s.fujiSenbei);
    b.box(halfW - 0.2, 0.16, 1.15, -halfW * 0.5, 2.95, d * 0.5 + 0.48, '#3e6246', 'metal', 0.24);
    b.windowRow(1, 2.1, 1.35, halfW - 0.8, 5.15, d * 0.5 + 0.06, '#484038', '#3c4c58');
    b.box(halfW - 0.7, 2.45, 0.14, -halfW * 0.5, 1.22, d * 0.5 + 0.04, '#3c3026');
    // White 花きち P parking board on east edge & Harmony Hall A-frame stand on sidewalk
    b.box(0.14, 1.55, 0.56, -halfW + 0.18, 2.25, d * 0.5 + 0.62, '#f2f2ee');
    b.signDouble(0.54, 1.48, -halfW + 0.18, 2.25, d * 0.5 + 0.62, s.hanakichiP, Math.PI * 0.5, 0.09);
    b.box(0.62, 0.96, 0.14, -halfW + 0.9, 0.48, d * 0.5 + 0.92, '#b8d4e8', 'opaque', -0.18);
    b.signQuad(0.58, 0.9, -halfW + 0.9, 0.49, d * 0.5 + 1.0, s.harmonyStand, 0, -0.18);

    // WEST half (local x = 0..+halfW): 魚良 dark timber 2F machiya
    b.box(halfW, h + SINK, d, halfW * 0.5, (h - SINK) * 0.5, 0, '#3e3229');
    b.gableRoof(halfW, d, 2.35, h, halfW * 0.5, 0, '#34383e', 0.62, true, '#382c24');
    b.geyaEave(halfW + 0.1, 1.15, 0.68, 3.65, d * 0.5, '#3c4046', '#28201a', true);
    // Iconic bold white/black signboard '魚 良' mounted above lower eave (t051001.jpg!)
    b.box(halfW - 0.55, 1.38, 0.22, halfW * 0.5, 4.35, d * 0.5 + 0.42, '#f2efe8');
    b.signQuad(halfW - 0.62, 1.3, halfW * 0.5, 4.35, d * 0.5 + 0.55, s.uoyoshiSign);
    b.windowRow(2, 1.45, 1.15, halfW - 0.8, 5.5, d * 0.5 + 0.06, '#282018', '#303b44');
    b.box(halfW - 0.6, 2.4, 0.14, halfW * 0.5, 1.2, d * 0.5 + 0.05, '#2e241d');

    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 12. id=4338 正一位 地久稲荷神社 (narrowed gravel base + flanking trees + updated tablet, t051003.jpg)
  {
    const sp = SPEC_BY_ID.get(4338);
    const y = getHeightAt(sp.cx, sp.cz);
    b.push(sp.cx, y, sp.cz, sp.yaw); // yaw=+PI/2 -> faces EAST (+X) onto Gion Koji
    // Narrowed local X to 5.2m (world Z span [256.25, 261.45]) clearing south neighbor id=2646!
    b.box(5.2, 0.55, 8.5, 0, 0.12, 0, '#969894');
    b.box(4.2, 3.2, 4.0, 0, 1.95, -1.7, '#5f4736');
    b.gableRoof(4.6, 4.6, 2.1, 3.55, 0, -1.7, '#45494e', 0.55, true, '#4c382a');
    b.box(0.24, 0.28, 0.24, -2.7, 5.72, -1.7, '#c8a64c', 'metal');
    b.box(0.24, 0.28, 0.24, 2.7, 5.72, -1.7, '#c8a64c', 'metal');
    b.box(1.3, 0.72, 0.62, 0, 0.76, 0.55, '#463224');
    b.cyl(0.06, 0.06, 2.0, 6, 0, 2.25, 0.52, '#ebe8e0');
    // Granite 神明鳥居 with updated '正一位 地久稲荷神社' tablet
    for (const tx of [-1.38, 1.38]) {
      b.box(0.46, 0.42, 0.46, tx, 0.55, 3.1, '#b0b2ac');
      b.cyl(0.18, 0.22, 3.55, 10, tx, 2.45, 3.1, '#c8c9c4');
    }
    b.box(4.0, 0.32, 0.36, 0, 4.18, 3.1, '#c8c9c4');
    b.box(3.4, 0.22, 0.24, 0, 3.45, 3.1, '#bebfb9');
    b.signDouble(0.56, 0.92, 0, 3.82, 3.1, s.inariTablet, 0, 0.14);
    // Stone lantern
    b.cyl(0.22, 0.3, 0.34, 6, 1.9, 0.55, 2.0, '#a4a6a0');
    b.cyl(0.11, 0.13, 1.12, 6, 1.9, 1.24, 2.0, '#b4b6b0');
    b.box(0.46, 0.36, 0.46, 1.9, 1.96, 2.0, '#9e9f99');
    b.cyl(0.08, 0.4, 0.32, 6, 1.9, 2.3, 2.0, '#8c8e88');
    // Prominent flanking sanctuary trees (deciduous south/left & evergreen north/right per t051003.jpg)
    b.cyl(0.24, 0.34, 3.6, 7, 2.05, 1.9, 2.6, '#584434');
    b.sphere(1.65, 9, 7, 2.05, 4.8, 2.6, '#6f6c4a', 'opaque', 1.25, 1.05, 1.15);
    b.cyl(0.22, 0.3, 3.4, 7, -2.05, 1.8, 2.4, '#4e3c2c');
    b.sphere(1.55, 9, 7, -2.05, 4.6, 2.4, '#2d4e2d', 'opaque', 1.15, 1.35, 1.15);
    b.sphere(0.75, 8, 6, -1.8, 0.65, 2.5, '#486832', 'opaque', 1.2, 0.65, 1.0);
    b.sphere(0.75, 8, 6, 1.8, 0.65, 2.5, '#486832', 'opaque', 1.2, 0.65, 1.0);
    b.pop();
  }

  // 13. id=4102 味菜亭 JISATEI (corner wrap: EAST +X sign & windows onto Gion Koji + stop sign!)
  {
    const sp = SPEC_BY_ID.get(4102);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, 3.2 + SINK, d, 0, (3.2 - SINK) * 0.5, 0, '#dfbe82');
    b.box(w + 0.35, 3.1, d + 0.35, 0, 4.75, 0.08, '#356e51');
    b.box(w - 1.6, 2.6, d - 1.1, -0.6, 7.6, -0.35, '#e5d282');
    b.gableRoof(w - 1.4, d - 0.9, 1.85, 8.9, -0.6, -0.35, '#6a655a', 0.45, true, '#e5d282');
    b.box(2.2, 0.95, 0.1, 3.3, 6.75, d * 0.5 - 0.2, '#8b5c34');
    // South (+Z) face
    b.signQuad(3.4, 0.92, 0, 2.75, d * 0.5 + 0.1, s.jisateiSign);
    b.windowRow(2, 1.35, 1.25, 6.2, 4.85, d * 0.5 + 0.28, '#2d312e', '#3e4f5a');
    b.windowRow(2, 1.35, 1.35, 6.2, 1.55, d * 0.5 + 0.08, '#2d312e', '#3e4f5a');
    // EAST (+X) face onto ギオン小路 (t051003.jpg!)
    b.push(w * 0.5 + 0.22, 0, 0.08, Math.PI * 0.5);
    b.signQuad(3.2, 0.92, 0, 2.75, 0.06, s.jisateiSign);
    b.windowRow(2, 1.25, 1.2, 4.2, 4.85, 0.06, '#2d312e', '#3e4f5a');
    b.windowRow(1, 1.4, 1.3, 2.6, 1.55, -0.08, '#2d312e', '#3e4f5a');
    b.pop();
    b.detailRearAndSides(w, d, h);
    b.pop();

    // Red triangular 止まれ stop sign at SW corner next to shrine (t051003.jpg!)
    const sy = getHeightAt(-171.2, 250.5);
    b.cyl(0.04, 0.04, 2.5, 6, -171.2, sy + 1.25, 250.5, '#c4c8cc', 'metal');
    b.box(0.68, 0.68, 0.06, -171.2, sy + 2.45, 250.5, '#c82220');
    b.signDouble(0.64, 0.64, -171.2, sy + 2.45, 250.5, s.stopSign, 0, 0.05);
  }
}

// ---------------------------------------------------------------------------
// Subgroup 2: あいさつ通り 高砂町区間 (Corridor 05)
// ---------------------------------------------------------------------------
function buildAisatsuEast(b, s, getHeightAt) {
  // 1. id=67 群馬銀行 佐野支店 (rosy-taupe fluted piers, cream parapet, fixed gunmaPylon!)
  {
    const sp = SPEC_BY_ID.get(67);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, -2.0, '#b59e91');
    // Cream top parapet (#e8e5dc) & medium-grey east concrete wall (#7d8084)
    b.box(w + 0.25, 1.15, d + 0.25, 0, h - 0.35, -2.0, '#e8e5dc');
    b.box(0.14, h - 1.1, d - 0.4, w * 0.5 + 0.03, (h - 1.1) * 0.5, -2.0, '#7d8084');
    // 4 deep rosy-taupe fluted structural bay piers
    for (const px of [-8.8, -3.0, 3.0, 8.8]) {
      b.box(1.25, h - 0.8, 0.95, px, (h - 0.8) * 0.5, d * 0.5 - 1.7, '#b59e91');
    }
    b.box(w - 0.6, 1.55, 0.45, 0, 4.95, d * 0.5 - 1.9, '#9a968b');
    b.windowRow(3, 4.6, 3.1, 16.8, 7.2, d * 0.5 - 2.02, '#5a5a58', '#68767e', 0.14);
    b.windowRow(3, 4.6, 3.7, 16.8, 2.1, d * 0.5 - 2.02, '#5a5a58', '#58666e', 0.14);
    b.box(5.6, 0.45, 2.25, -0.5, 3.55, d * 0.5 - 0.9, '#6a645d');
    // FIXED: gunmaPylon signDouble offset cleanly OUTSIDE 0.42m teal housing (halfThick=0.24!)
    b.cyl(0.14, 0.16, 10.2, 8, 7.8, 5.0, d * 0.5 + 3.4, '#8c9094', 'metal');
    b.box(1.38, 5.8, 0.42, 7.8, 6.7, d * 0.5 + 3.4, '#009f7f');
    b.signDouble(1.34, 5.6, 7.8, 6.7, d * 0.5 + 3.4, s.gunmaPylon, 0, 0.24);
    // West wall louvers + entrance steps + bollards + bike racks (t051002.jpg)
    for (const lz of [-6.0, -1.0, 4.0]) {
      b.box(0.18, 2.2, 2.4, -w * 0.5 - 0.08, 2.1, lz, '#7e8082', 'metal');
      b.cyl(0.06, 0.06, 0.85, 6, -w * 0.5 - 1.15, 0.42, lz, '#f0f2f4', 'metal');
    }
    b.box(1.2, 0.24, 3.2, -w * 0.5 - 0.6, 0.12, 1.5, '#b6b8b4');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 2. id=2030 印鑑・ハンコ店舗 (NEW — t05903.jpg!)
  {
    const sp = SPEC_BY_ID.get(2030);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#dcdad4');
    b.box(w + 0.16, 0.28, d + 0.16, 0, h + 0.12, 0, '#8f8d88');
    b.windowRow(2, 2.0, 1.35, w - 1.4, 5.2, d * 0.5 + 0.06, '#484642', '#3c4d5c');
    b.box(w - 1.0, 0.2, 1.2, 0, 2.95, d * 0.5 + 0.58, '#8a5a3c', 'opaque', 0.2);
    b.box(w - 1.2, 2.5, 0.14, 0, 1.25, d * 0.5 + 0.05, '#34424e', 'glass');
    // Vertical red/white ハンコ blade sign & curb 実印はんこ nobori flag
    b.box(0.16, 2.4, 0.78, -w * 0.5 + 0.65, 2.55, d * 0.5 + 0.78, '#f4f2ee');
    b.signDouble(0.74, 2.32, -w * 0.5 + 0.65, 2.55, d * 0.5 + 0.78, s.hankoBlade, Math.PI * 0.5, 0.11);
    b.cyl(0.03, 0.03, 2.6, 5, w * 0.5 - 0.6, 1.3, d * 0.5 + 1.5, '#d8d8d4', 'metal');
    b.signDouble(0.62, 1.75, w * 0.5 - 0.6 + 0.26, 1.65, d * 0.5 + 1.5, s.hankoNobori, 0, 0.03);
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 3. id=3635 クリーニング & 洋服のリフォーム (NEW — 3F white tile + rounded balcony + pink fascia, t05903.jpg!)
  {
    const sp = SPEC_BY_ID.get(3635);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e8e8e6');
    b.box(w + 0.18, 0.3, d + 0.18, 0, h + 0.12, 0, '#b6b8ba');
    // Bright pink horizontal fascia sign
    b.signQuad(w - 0.3, 1.15, 0, 3.65, d * 0.5 + 0.12, s.cleaningSign);
    // Rounded SW/SE curved balconies on 2F & 3F
    for (const by of [5.4, 8.2]) {
      b.cyl(
        1.4,
        1.4,
        1.0,
        10,
        -w * 0.5 + 1.4,
        by,
        d * 0.5 + 0.12,
        '#eef0ee',
        'opaque',
        0,
        Math.PI,
        0,
        0,
        Math.PI,
      );
      b.box(w - 1.2, 1.45, 0.14, 0, by + 0.4, d * 0.5 + 0.04, '#3c4d5c', 'glass');
    }
    b.box(w - 0.9, 2.6, 0.14, 0, 1.3, d * 0.5 + 0.06, '#384654', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 4. id=1645 進学塾QUALIER (fixed qualierBlade signDouble normal!)
  {
    const sp = SPEC_BY_ID.get(1645);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#b7a99f');
    b.box(w + 0.2, 0.35, d + 0.2, 0, h + 0.12, 0, '#8f847c');
    b.signQuad(6.2, 1.02, 0, 3.55, d * 0.5 + 0.12, s.qualierSign);
    b.box(0.18, 3.3, 0.92, w * 0.5 + 0.65, 5.15, d * 0.5 - 1.0, '#1d6ab0');
    b.signDouble(0.86, 3.2, w * 0.5 + 0.65, 5.15, d * 0.5 - 1.0, s.qualierBlade, Math.PI * 0.5, 0.12);
    b.windowRow(2, 2.2, 1.25, 6.2, 5.35, d * 0.5 + 0.08, '#4a4642', '#3c4e5e');
    b.box(4.8, 2.55, 0.14, 0, 1.3, d * 0.5 + 0.06, '#364652', 'glass');
    // Side horizontal dark-framed windows on west wall (t05905.jpg!)
    b.push(-w * 0.5 - 0.06, 0, 0, -Math.PI * 0.5);
    b.windowRow(3, 2.2, 1.1, 8.8, 5.35, 0.04, '#363432', '#364654');
    b.pop();
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 5. id=514 石井眼科医院 (NEW — cream-white 2F clinic, hipped kawara roof, green curb pylon, t05818.jpg!)
  {
    const sp = SPEC_BY_ID.get(514);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#ece9e2');
    b.gableRoof(w, d, 2.4, h, 0, 0, '#55595e', 0.68, true, '#e6e3dc');
    b.signQuad(5.2, 0.96, 0, 3.65, d * 0.5 + 0.12, s.ishiiWall);
    b.windowRow(4, 2.1, 1.38, w - 2.6, 5.45, d * 0.5 + 0.08, '#4a4c4f', '#3d5162');
    b.box(w - 1.8, 0.24, 1.45, 0, 3.05, d * 0.5 + 0.72, '#e8e5de');
    b.box(4.8, 2.45, 0.14, 0, 1.22, d * 0.5 + 0.06, '#364652', 'glass');
    // Curved white bicycle shelter in front parking lot (t05818.jpg)
    b.cyl(
      1.15,
      1.15,
      4.6,
      10,
      -w * 0.5 - 2.2,
      2.15,
      d * 0.5 + 14.0,
      '#d8e0e6',
      'glass',
      0,
      0,
      Math.PI * 0.5,
      0,
      Math.PI,
    );
    b.cyl(0.05, 0.05, 2.15, 6, -w * 0.5 - 2.2, 1.08, d * 0.5 + 12.1, '#c8ced4', 'metal');
    b.cyl(0.05, 0.05, 2.15, 6, -w * 0.5 - 2.2, 1.08, d * 0.5 + 15.9, '#c8ced4', 'metal');
    b.detailRearAndSides(w, d, h);
    b.pop();

    // Tall bright-green vertical freestanding pylon at street edge (-103.5, 295.0)
    const py = getHeightAt(ISHII_CURB_PYLON.x, ISHII_CURB_PYLON.z);
    b.push(ISHII_CURB_PYLON.x, py, ISHII_CURB_PYLON.z, 0);
    b.cyl(0.1, 0.12, ISHII_CURB_PYLON.h, 8, 0, ISHII_CURB_PYLON.h * 0.5, 0, '#7c8288', 'metal');
    b.box(0.86, 3.2, 0.24, 0, ISHII_CURB_PYLON.h - 1.6, 0, '#2b9b4b');
    b.signDouble(0.82, 3.1, 0, ISHII_CURB_PYLON.h - 1.6, 0, s.ishiiPylon, 0, 0.14);
    b.pop();
  }

  // 6. id=106 スーパーオバナ (FIXED: east edge pylon ry=PI/2, black steel frame, orange/black text, red vending machine, d=31m!)
  {
    const sp = SPEC_BY_ID.get(106);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, -2.0, '#d8e1e6');
    b.gableRoof(w, d, 2.15, h, 0, -2.0, '#6a584c', 0.48, false, '#d8e1e6');
    // Thick pale-mint fascia overhang
    b.box(w + 0.8, 0.78, 1.85, 0, 3.55, d * 0.5 - 1.2, '#d2e2da');
    b.box(w - 1.4, 2.95, 0.16, 0, 1.5, d * 0.5 - 2.0, '#3a4a56', 'glass');
    b.windowRow(3, 1.9, 1.45, 9.2, 5.45, d * 0.5 - 1.92, '#4c5256', '#455a6a');
    // FIXED: Pylon & bright red vending machine on EAST edge of parking lot (t05817..18.jpg!)
    b.cyl(0.12, 0.14, 7.6, 8, 5.6, 3.7, 15.5, '#1f2326', 'metal');
    b.box(0.32, 4.6, 1.32, 5.6, 5.1, 15.5, '#1f2326', 'metal');
    b.signDouble(1.22, 4.4, 5.6, 5.1, 15.5, s.obanaPylon, Math.PI * 0.5, 0.19);
    b.box(1.05, 1.85, 0.72, 4.9, 0.92, 14.9, '#c82c26');
    b.box(0.88, 0.82, 0.08, 4.9, 1.25, 15.28, '#f0f4f8', 'glow');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 7. id=899 小島プロパンガス(株) (NEW — white 2F kanban-kenchiku, stepped parapet, blind arch on west wall, t05903.jpg!)
  {
    const sp = SPEC_BY_ID.get(899);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw); // yaw=PI -> faces NORTH (-Z) onto あいさつ通り
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e6e4de');
    // Stepped flat parapet crest
    b.box(w + 0.2, 0.95, 0.55, 0, h + 0.42, d * 0.5 - 0.24, '#e6e4de');
    b.box(w * 0.62, 0.62, 0.55, 0, h + 1.05, d * 0.5 - 0.24, '#e6e4de');
    b.signQuad(w - 0.8, 0.92, 0, 3.65, d * 0.5 + 0.12, s.kojimaFascia);
    // Tall vertical blade sign '小島プロパン㈱'
    b.box(0.18, 4.0, 0.92, -w * 0.5 + 0.5, 5.2, d * 0.5 + 0.95, '#f0eee8');
    b.signDouble(0.88, 3.9, -w * 0.5 + 0.5, 5.2, d * 0.5 + 0.95, s.kojimaBlade, Math.PI * 0.5, 0.12);
    // Large recessed blind arch relief on west wall (local +X under yaw=PI!)
    b.box(0.18, 3.2, 4.4, w * 0.5 + 0.04, 4.8, 1.5, '#d4d1c8');
    b.cyl(2.2, 2.2, 0.18, 12, w * 0.5 + 0.04, 6.4, 1.5, '#d4d1c8', 'opaque', 0, 0, Math.PI * 0.5, 0, Math.PI);
    b.windowRow(2, 2.4, 1.5, w - 2.4, 5.45, d * 0.5 + 0.06, '#484a4c', '#3c4e5c');
    b.box(w - 1.6, 2.55, 0.14, 0, 1.28, d * 0.5 + 0.06, '#424a52', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }
}

// ---------------------------------------------------------------------------
// Subgroup 3: 三日月通り・仲町通り (Corridor 05/06)
// ---------------------------------------------------------------------------
function buildMikazukiNakacho(b, s, getHeightAt) {
  // 1. id=491 ナカダのパン 本店 (SEPARATED west: east wall x=-188.6! 4.8m clear Mikazuki-dori gap!)
  {
    const sp = SPEC_BY_ID.get(491);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // 1F cream base + 2F brown brick upper wall behind glazed ribbon (t05907.jpg!)
    b.box(w, 3.6 + SINK, d, 0, (3.6 - SINK) * 0.5, 0, '#dfd8ca');
    b.box(w, h - 3.6, d, 0, 3.6 + (h - 3.6) * 0.5, 0, '#6b4a3b');
    // Blue corner plinth band
    b.box(w + 0.12, 0.62, d + 0.12, 0, 0.31, 0, '#1e4b8f');
    // NE rounded showcase corner with bright curtain & K artwork (t05906.jpg)
    b.cyl(1.45, 1.45, 3.6, 12, w * 0.5 - 1.45, 1.8, -d * 0.5 + 1.45, '#dfd8ca');
    b.signQuad(3.8, 2.35, -0.6, 1.85, -d * 0.5 - 0.06, s.nakadaShowcase, Math.PI);
    // Silver fascia canopy along east wall (三日月通り) with red ナカダパン lettering
    b.box(0.88, 0.72, d - 2.0, w * 0.5 + 0.38, 3.55, 0, '#c8cbcf', 'metal');
    b.signQuad(5.8, 0.68, w * 0.5 + 0.85, 3.55, -5.0, s.nakadaFascia, Math.PI * 0.5);
    // Blue roller shutters & 2F glazed ribbon extension
    b.box(0.16, 2.8, 7.2, w * 0.5 + 0.06, 1.55, -4.2, '#2a4f8a');
    b.box(0.16, 1.65, d - 4.0, w * 0.5 + 0.1, 5.2, 0, '#44586a', 'glass');
    // Red vending machine on east wall south of blue shutters (t05908.jpg)
    b.box(0.65, 1.85, 1.05, w * 0.5 + 0.32, 0.92, 1.4, '#c82824');
    // FIXED: 桜あんぱん red vertical banner offset OUTSIDE 0.16m box along ±X!
    b.box(0.16, 3.2, 0.92, w * 0.5 + 0.95, 4.9, -d * 0.5 + 3.2, '#b82c24');
    b.signDouble(0.88, 3.1, w * 0.5 + 0.95, 4.9, -d * 0.5 + 3.2, s.nakadaBanner, Math.PI * 0.5, 0.12);
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 2. id=843 山田屋酒店 (SEPARATED east: west wall x=-183.8! Shortened depth clearing id=5054!)
  {
    const sp = SPEC_BY_ID.get(843);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp; // yaw=-PI/2 -> local +Z faces WEST (-X), local +X faces NORTH (-Z)!
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#8a8d91');
    // Tall gable-end side wing visible behind grey facade on NE gravel lot side (t05906.jpg!)
    b.gableRoof(w, d, 2.2, h, -0.5, -0.6, '#4c5056', 0.38, false, '#9ea2a6');
    b.signQuad(5.8, 0.95, -2.5, 3.55, d * 0.5 + 0.12, s.yamadayaSign);
    b.windowRow(3, 2.0, 1.42, 9.2, 5.25, d * 0.5 + 0.06, '#2b2d30', '#3d4d5a');
    // Dark wrought-iron balcony railing
    b.box(9.4, 0.85, 0.08, -1.8, 4.75, d * 0.5 + 0.42, '#222428', 'metal');
    // FIXED: 清酒松竹梅 山田屋酒店 vertical blade signDouble offset along ±X (local Z under ry=PI/2)!
    b.box(0.18, 3.5, 1.04, 2.5, 4.8, d * 0.5 + 0.65, '#f2f1eb');
    b.signDouble(1.0, 3.4, 2.5, 4.8, d * 0.5 + 0.65, s.yamadayaBlade, Math.PI * 0.5, 0.12);
    // FIXED: Black enamel '塩' sign moved to NORTH corner (local +X = +7.4!) per t05906.jpg!
    b.signQuad(0.68, 0.68, w * 0.5 - 1.1, 2.25, d * 0.5 + 0.12, s.saltSign);
    b.box(6.8, 2.55, 0.14, -2.2, 1.3, d * 0.5 + 0.06, '#36444e', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 3. id=5054 大橋商事（贈答品・物産・一般食品, NEW — flushed directly south of 山田屋酒店, t05906..08.jpg!）
  {
    const sp = SPEC_BY_ID.get(5054);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#6f7b89');
    b.box(w + 0.14, 0.28, d + 0.14, 0, h + 0.12, 0, '#4f5862');
    b.windowRow(2, 1.85, 1.35, w - 1.6, 5.2, d * 0.5 + 0.06, '#2b2d30', '#3a4a58');
    b.box(w - 1.2, 2.55, 0.14, 0, 1.28, d * 0.5 + 0.06, '#323c44', 'glass');
    // Projecting white vertical blade sign '大橋商事 贈答品一般食品'
    b.box(0.16, 3.2, 0.88, 2.6, 4.55, d * 0.5 + 0.62, '#f4f4f0');
    b.signDouble(0.84, 3.1, 2.6, 4.55, d * 0.5 + 0.62, s.ohashiBlade, Math.PI * 0.5, 0.11);
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 4. id=602 ヤシカア（RELOCATED +10.2m EAST flush onto Mikazuki-dori! t05908.jpg!）
  {
    const sp = SPEC_BY_ID.get(602);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp; // yaw=+PI/2 -> local +Z faces EAST (+X), local -X faces NORTH (-Z)
    b.push(sp.cx, y, sp.cz, sp.yaw);
    // Flat dark-brown brick 2F parapet (#4f382b) — REMOVED wrong burgundy cornice!
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#4f382b');
    b.box(w + 0.18, 0.34, d + 0.18, 0, h + 0.08, 0, '#3e2c22');
    // Red-orange glazed brick 1F corner pilasters (#9b5038)
    for (const px of [-w * 0.5 + 0.65, w * 0.5 - 0.65]) {
      b.box(1.15, 3.4, 0.34, px, 1.7, d * 0.5 + 0.08, '#9b5038');
    }
    b.windowRow(3, 2.2, 1.38, 10.2, 5.15, d * 0.5 + 0.08, '#38302c', '#3d4c58');
    // Two separate crisp white signs '男子服' (north/left) and '婦人服' (south/right)!
    b.signQuad(3.6, 0.96, -3.4, 3.55, d * 0.5 + 0.12, s.yashikaaMens);
    b.signQuad(3.6, 0.96, 3.4, 3.55, d * 0.5 + 0.12, s.yashikaaLadies);
    // Striped canvas awning 'ヤシカア LADIES & MENS' over grey roller shutters
    b.box(w - 2.4, 0.16, 1.25, 0, 2.82, d * 0.5 + 0.6, '#b8ae9e', 'opaque', 0.22);
    b.signQuad(w - 2.6, 1.22, 0, 2.86, d * 0.5 + 0.64, s.yashikaaAwning, 0, -Math.PI * 0.5 + 0.22);
    b.box(w - 2.6, 2.45, 0.14, 0, 1.22, d * 0.5 + 0.06, '#8a8e92', 'metal');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 5. id=1839 中田のパン工場 (NEW — retro blue-teal corrugated upper siding, t05909..10.jpg!)
  {
    const sp = SPEC_BY_ID.get(1839);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, 3.3 + SINK, d, 0, (3.3 - SINK) * 0.5, 0, '#5a5046');
    b.box(w, h - 3.3, d, 0, 3.3 + (h - 3.3) * 0.5, 0, '#528395');
    b.gableRoof(w, d, 1.75, h, 0, 0, '#5b3c32', 0.42, true, '#528395');
    b.signQuad(w - 1.4, 1.32, 0, 4.45, d * 0.5 + 0.14, s.nakadaFactorySign);
    b.box(w - 0.6, 0.18, 0.95, 0, 2.95, d * 0.5 + 0.45, '#2b6a4e', 'metal', 0.2);
    b.box(w - 1.6, 2.55, 0.14, 0, 1.28, d * 0.5 + 0.06, '#3c4a52', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 6. id=3350 らんか寿司（藍花）— RELOCATED 22m north facing EAST (+X) onto Mikazuki-dori (t05910..11.jpg!)
  {
    const sp = SPEC_BY_ID.get(3350);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e8e3d8');
    b.gableRoof(w, d, 1.85, h, 0, 0, '#554d46', 0.45, true, '#e8e3d8');
    // Continuous 2F dark vertical lattice window bars (t05910.jpg)
    b.box(w - 1.0, 1.75, 0.14, 0, 5.25, d * 0.5 + 0.06, '#2b343c', 'glass');
    for (let i = -12; i <= 12; i++) {
      b.box(0.06, 1.82, 0.12, i * 0.42, 5.25, d * 0.5 + 0.16, '#22201d');
    }
    b.signQuad(6.2, 1.08, 0, 3.35, d * 0.5 + 0.12, s.rankaWall);
    // Sliding entrance + wooden eave + tanuki statue + red/white KIRIN standing sign
    b.box(2.8, 0.18, 0.85, 0, 2.55, d * 0.5 + 0.42, '#4a3a2d');
    b.box(2.4, 2.35, 0.12, 0, 1.18, d * 0.5 + 0.05, '#2c251e');
    b.sphere(0.32, 8, 6, 2.2, 0.48, d * 0.5 + 0.55, '#6e523c', 'opaque', 0.9, 1.35, 0.85);
    b.box(0.58, 1.05, 0.24, -w * 0.5 + 0.8, 0.54, d * 0.5 + 0.72, '#f8f6f0');
    b.signDouble(0.56, 1.02, -w * 0.5 + 0.8, 0.54, d * 0.5 + 0.72, s.kirinRanka, Math.PI * 0.5, 0.14);
    b.detailRearAndSides(w, d, h);
    b.pop();

    // Old corner lot (z=400..416): traditional dark-timber gabled machiya + カトウ薬局専用 carport (t05911 & t05913.jpg)
    const my = getHeightAt(-192.5, 401.2);
    b.push(-192.5, my, 401.2, Math.PI * 0.5);
    b.box(7.8, 5.8, 8.2, 0, 2.8, 0, '#4d3b2d');
    b.gableRoof(8.0, 8.4, 2.0, 5.7, 0, 0, '#3e4246', 0.55, false, '#463628');
    b.windowRow(2, 1.8, 1.35, 5.6, 4.1, 4.15, '#2b221a', '#35404a');
    b.pop();
    const cy = getHeightAt(-189.2, 411.5);
    b.box(5.6, 0.14, 6.2, -189.2, cy + 2.45, 411.5, '#a8b8c4', 'glass');
    for (const px of [-191.6, -186.8]) {
      b.cyl(0.06, 0.06, 2.45, 6, px, cy + 1.22, 414.2, '#787e84', 'metal');
      b.cyl(0.06, 0.06, 2.45, 6, px, cy + 1.22, 408.8, '#787e84', 'metal');
    }
    b.signDouble(3.4, 0.96, -188.6, cy + 1.55, 415.4, s.katoParkSign, 0, 0.06);
  }

  // 7. id=438 カトウ薬局 (NEW — prominent 3F white corner building, teal awnings, AED, DyDo, t05911..12.jpg!)
  {
    const sp = SPEC_BY_ID.get(438);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#eceee9');
    b.box(w + 0.18, 0.34, d + 0.18, 0, h + 0.12, 0, '#b4b8b4');
    // South (+Z) face onto 仲町通り: teal awning + tall green vertical blade + DyDo vending machine
    b.box(w - 0.8, 0.88, 1.35, 0, 3.05, d * 0.5 + 0.65, '#2a8d7e', 'opaque', 0.25);
    b.box(0.2, 4.4, 0.96, w * 0.5 - 1.2, 6.2, d * 0.5 + 0.85, '#2a8d7e');
    b.signDouble(0.92, 4.3, w * 0.5 - 1.2, 6.2, d * 0.5 + 0.85, s.katoBlade, 0, 0.13);
    b.box(1.02, 1.85, 0.68, w * 0.5 - 2.4, 0.92, d * 0.5 + 0.42, '#f0f2f4'); // DyDo vending
    b.windowRow(3, 1.9, 1.4, w - 2.4, 5.6, d * 0.5 + 0.06, '#585c60', '#3d5162');
    b.windowRow(3, 1.9, 1.4, w - 2.4, 8.6, d * 0.5 + 0.06, '#585c60', '#3d5162');
    // West (-X) face onto 三日月通り: teal awnings + dark カトウ薬局 lettering + 健康の森 + AED
    b.push(-w * 0.5 - 0.06, 0, 0, -Math.PI * 0.5);
    b.box(d - 1.6, 0.88, 1.32, 0, 3.05, 0.64, '#2a8d7e', 'opaque', 0.25);
    b.signQuad(6.4, 1.15, 1.5, 4.45, 0.1, s.katoWall);
    b.box(1.1, 0.72, 0.12, -2.2, 2.75, 1.15, '#f2c828');
    b.signDouble(1.06, 0.68, -2.2, 2.75, 1.15, s.kenkoSign, 0, 0.08);
    b.signQuad(0.56, 0.56, 4.2, 1.95, 0.1, s.aedDecal);
    b.windowRow(4, 1.8, 1.38, d - 3.6, 6.1, 0.06, '#585c60', '#3d5162');
    b.windowRow(4, 1.8, 1.38, d - 3.6, 8.9, 0.06, '#585c60', '#3d5162');
    b.pop();
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 8. id=198 医療法人 ヤマト医院 (NEW — 3F brutalist grey concrete clinic + 2F box annex, t05913..14.jpg!)
  {
    const sp = SPEC_BY_ID.get(198);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp; // yaw=PI -> faces NORTH (-Z) onto 仲町通り
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w - 5.2, h + SINK, d, -2.6, (h - SINK) * 0.5, 0, '#9a9b99');
    b.box(w - 5.0, 0.42, d + 0.25, -2.6, h + 0.16, 0, '#7c7e7c');
    // 2F box annex on west end (local +X under yaw=PI!)
    b.box(5.6, 7.2 + SINK, d - 2.0, w * 0.5 - 2.8, (7.2 - SINK) * 0.5, -1.0, '#949694');
    b.windowRow(4, 1.9, 1.35, w - 7.4, 5.6, d * 0.5 + 0.08, '#46484a', '#354554');
    b.windowRow(4, 1.9, 1.35, w - 7.4, 8.7, d * 0.5 + 0.08, '#46484a', '#354554');
    // Tall navy-blue vertical sign '内科 外科 ヤマト医院'
    b.box(0.22, 4.4, 1.12, w * 0.5 - 0.85, 4.85, d * 0.5 + 0.15, '#1d3e72');
    b.signDouble(1.06, 4.3, w * 0.5 - 0.85, 4.85, d * 0.5 + 0.15, s.yamatoBlade, 0, 0.14);
    // Ground-level blue clinic directory board facing 仲町通り
    b.box(0.12, 1.65, 0.12, -2.8, 0.82, d * 0.5 + 1.4, '#c4c8cc', 'metal');
    b.box(0.12, 1.65, 0.12, -0.4, 0.82, d * 0.5 + 1.4, '#c4c8cc', 'metal');
    b.signDouble(2.8, 1.15, -1.6, 1.35, d * 0.5 + 1.4, s.yamatoDir, 0, 0.08);
    b.box(w - 9.0, 2.75, 0.16, -2.6, 1.38, d * 0.5 + 0.06, '#364652', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();
  }

  // 9. id=707 東和銀行 佐野支店 + tall royal-blue vertical TOWA pylon on Nakacho-dori curb (t05914.jpg!)
  {
    const sp = SPEC_BY_ID.get(707);
    const y = getHeightAt(sp.cx, sp.cz);
    const { w, d, h } = sp;
    b.push(sp.cx, y, sp.cz, sp.yaw);
    b.box(w, h + SINK, d, 0, (h - SINK) * 0.5, 0, '#e6e8ec');
    b.box(w + 0.25, 0.85, d + 0.25, 0, h - 0.25, 0, '#1d58a8');
    b.windowRow(4, 2.5, 1.6, w - 2.6, 5.4, d * 0.5 + 0.08, '#46505a', '#3c5268');
    b.box(w - 2.8, 2.8, 0.14, 0, 1.4, d * 0.5 + 0.06, '#34485c', 'glass');
    b.detailRearAndSides(w, d, h);
    b.pop();

    // Freestanding royal-blue TOWA 東和銀行 curb pylon at (-238.0, 428.5, h=9.8)
    const py = getHeightAt(TOWA_CURB_PYLON.x, TOWA_CURB_PYLON.z);
    b.push(TOWA_CURB_PYLON.x, py, TOWA_CURB_PYLON.z, 0);
    b.cyl(0.16, 0.18, TOWA_CURB_PYLON.h, 8, 0, TOWA_CURB_PYLON.h * 0.5, 0, '#7c8288', 'metal');
    b.box(1.38, 6.2, 0.42, 0, TOWA_CURB_PYLON.h - 3.1, 0, '#1d58a8');
    b.signDouble(1.34, 6.0, 0, TOWA_CURB_PYLON.h - 3.1, 0, s.towaPylon, Math.PI * 0.5, 0.24);
    b.pop();
  }

  // 10. 仲町通り 南伸路地ペア: 大和屋食料品店 (west) / (有)落合電気商工社 Panasonic (east) (t05915..16.jpg!)
  {
    // West corner: 大和屋食料品店 (east wall x=-185.8, clear of ヤマト医院 xMax=-190.8!)
    const wy = getHeightAt(-188.1, 431.6);
    b.push(-188.1, wy, 431.6, Math.PI * 0.5);
    b.box(6.4, 6.8 + SINK, 4.6, 0, (6.8 - SINK) * 0.5, 0, '#cabca6');
    b.signQuad(4.8, 0.96, 0, 3.85, 2.4, s.yamatoyaSign);
    b.box(5.8, 0.18, 1.15, 0, 2.75, 2.8, '#c8342e', 'opaque', 0.26);
    b.signQuad(5.7, 1.18, 0, 2.78, 2.84, s.yamatoyaAwning, 0, -Math.PI * 0.5 + 0.26);
    b.box(4.8, 2.35, 0.14, 0, 1.18, 2.34, '#36444e', 'glass');
    // Yellow むぎや hanging lamp sign
    b.box(0.14, 1.25, 0.48, -2.5, 3.45, 3.05, '#f4e69a');
    b.signDouble(0.46, 1.2, -2.5, 3.45, 3.05, s.mugiyaSign, Math.PI * 0.5, 0.09);
    b.pop();

    // East corner: (有)落合電気商工社 (Panasonic) + 京染のかとう + white うなぎ flags (west wall x=-182.0!)
    const ey = getHeightAt(-179.0, 435.8);
    b.push(-179.0, ey, 435.8, -Math.PI * 0.5);
    b.box(11.0, 6.8 + SINK, 6.0, 0, (6.8 - SINK) * 0.5, 0, '#dcded8');
    b.signQuad(4.8, 1.15, -2.2, 3.65, 3.1, s.panasonicSign);
    b.box(0.18, 2.8, 0.72, 2.6, 4.4, 3.55, '#7e2430');
    b.signDouble(0.68, 2.7, 2.6, 4.4, 3.55, s.kyozomeBlade, Math.PI * 0.5, 0.11);
    for (const fx of [0.8, 4.2]) {
      b.cyl(0.03, 0.03, 2.4, 5, fx, 1.2, 3.45, '#d8d8d4', 'metal');
      b.signDouble(0.56, 1.65, fx + 0.24, 1.55, 3.45, s.unagiFlag, Math.PI * 0.5, 0.03);
    }
    b.box(8.8, 2.4, 0.14, 0, 1.2, 3.05, '#3a4652', 'glass');
    b.pop();
  }

  // 11. 仲町通り blue bicycle lanes + black bollards + double-white-globe retro lamps (t05912..14.jpg!)
  // Batched into the exact same merged subgroup buffers = ZERO extra draw calls!
  {
    const laneZNorth = 419.6;
    const laneZSouth = 425.2;
    const yL = getHeightAt(-195.0, 422.4) + 0.04;
    // West & east blue strips leaving 三日月通り crosswalk clean
    b.box(52.0, 0.03, 0.82, -214.5, yL, laneZNorth, '#2c7bb6');
    b.box(52.0, 0.03, 0.82, -214.5, yL, laneZSouth, '#2c7bb6');
    b.box(24.0, 0.03, 0.82, -166.5, yL, laneZNorth, '#2c7bb6');
    b.box(24.0, 0.03, 0.82, -166.5, yL, laneZSouth, '#2c7bb6');
    // Dark cylindrical bollards flanking sidewalks
    for (let bx = -238; bx <= -156; bx += 6.0) {
      if (bx > -189 && bx < -179) continue;
      b.cyl(0.06, 0.065, 0.78, 6, bx, yL + 0.39, laneZNorth - 0.58, '#282c30', 'metal');
      b.cyl(0.06, 0.065, 0.78, 6, bx, yL + 0.39, laneZSouth + 0.58, '#282c30', 'metal');
    }
    // Signature double-white-globe retro lamps along 仲町通り
    for (const lx of [-230, -210, -196, -168]) {
      const ly = getHeightAt(lx, laneZSouth + 0.9);
      b.cyl(0.065, 0.085, 4.4, 7, lx, ly + 2.2, laneZSouth + 0.9, '#6c7278', 'metal');
      b.box(1.15, 0.07, 0.07, lx, ly + 4.25, laneZSouth + 0.9, '#6c7278', 'metal');
      b.sphere(0.24, 10, 8, lx - 0.55, ly + 4.5, laneZSouth + 0.9, '#f6f2e8', 'glow');
      b.sphere(0.24, 10, 8, lx + 0.55, ly + 4.5, laneZSouth + 0.9, '#f6f2e8', 'glow');
      b.signDouble(0.42, 1.35, lx, ly + 3.25, laneZSouth + 0.9, s.nakachoBanner, 0, 0.04);
    }
  }
}

// ---------------------------------------------------------------------------
// Factory API (matches createHonchoCorridor)
// ---------------------------------------------------------------------------
export function createYorozuTonoCorridor(options = {}) {
  const {
    scene = null,
    terrain = null,
    cityManager = null,
    shadowCullDist = DEFAULT_SHADOW_CULL_DIST,
    groupCullDist = DEFAULT_GROUP_CULL_DIST,
  } = options;

  const getHeightAt = (x, z) =>
    terrain && typeof terrain.getHeightAt === 'function' ? terrain.getHeightAt(x, z) : 0;

  // Register mutually-exclusive custom hero IDs (keep footprint colliders active)
  cityManager?.registerCustomHeroIds?.(YOROZU_TONO_CORRIDOR_HERO_IDS, {
    keepFootprintCollider: true,
  });

  const group = new THREE.Group();
  group.name = 'YorozuTonoCorridorHeroes';
  if (scene) scene.add(group);

  const signAtlas = new CanvasAtlas(2048, 6, true);
  const signs = registerAllSigns(signAtlas);
  const signMat = signAtlas.build({
    roughness: 0.55,
    metalness: 0.04,
    emissive: 0xffffff,
    useEmissiveMap: true,
    emissiveIntensity: 0.06,
    side: THREE.FrontSide,
  });

  const materials = {
    opaque: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.04,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.3,
      metalness: 0.72,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.09,
      metalness: 0.38,
      emissive: 0x1e2c3a,
      emissiveIntensity: 0.05,
    }),
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0xfff0cc,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    }),
    sign: signMat,
  };

  const bYorozu = new SubgroupBatchBuilder('YorozuchoTonoGionHeroes', signAtlas);
  const bAisatsu = new SubgroupBatchBuilder('AisatsuEastHeroes', signAtlas);
  const bMikazuki = new SubgroupBatchBuilder('MikazukiNakachoHeroes', signAtlas);

  buildYorozuchoTono(bYorozu, signs, getHeightAt);
  buildAisatsuEast(bAisatsu, signs, getHeightAt);
  buildMikazukiNakacho(bMikazuki, signs, getHeightAt);

  const rYorozu = bYorozu.finalize(materials);
  const rAisatsu = bAisatsu.finalize(materials);
  const rMikazuki = bMikazuki.finalize(materials);

  group.add(rYorozu.group);
  group.add(rAisatsu.group);
  group.add(rMikazuki.group);

  const shadowCasters = [...rYorozu.shadowCasters, ...rAisatsu.shadowCasters, ...rMikazuki.shadowCasters];
  const allMeshes = [...rYorozu.meshes, ...rAisatsu.meshes, ...rMikazuki.meshes];
  const drawCalls = rYorozu.drawCalls + rAisatsu.drawCalls + rMikazuki.drawCalls;

  const cullEntries = [
    {
      subgroup: rYorozu.group,
      shadowCasters: rYorozu.shadowCasters,
      minX: -258,
      maxX: -162,
      minZ: 235,
      maxZ: 342,
      shadowsOn: true,
    },
    {
      subgroup: rAisatsu.group,
      shadowCasters: rAisatsu.shadowCasters,
      minX: -166,
      maxX: -82,
      minZ: 250,
      maxZ: 332,
      shadowsOn: true,
    },
    {
      subgroup: rMikazuki.group,
      shadowCasters: rMikazuki.shadowCasters,
      minX: -256,
      maxX: -165,
      minZ: 308,
      maxZ: 466,
      shadowsOn: true,
    },
  ];

  /**
   * Distance-culls subgroups at 440m and strictly limits castShadow to <= 55m.
   * Accepts update(playerPos) OR update(dt, nightMix, playerPos).
   */
  function update(dtOrPlayerPos, nightMix = 0, maybePlayerPos = null) {
    let playerPos = maybePlayerPos;
    let n = nightMix;
    if (dtOrPlayerPos && typeof dtOrPlayerPos === 'object' && 'x' in dtOrPlayerPos && 'z' in dtOrPlayerPos) {
      playerPos = dtOrPlayerPos;
      n = 0;
    }

    const mix = THREE.MathUtils.clamp(Number.isFinite(n) ? n : 0, 0, 1);
    if (materials.sign) materials.sign.emissiveIntensity = THREE.MathUtils.lerp(0.06, 0.72, mix);
    if (materials.glass) materials.glass.emissiveIntensity = THREE.MathUtils.lerp(0.05, 0.38, mix);
    if (materials.glow) materials.glow.emissiveIntensity = THREE.MathUtils.lerp(0.25, 1.85, mix);

    if (playerPos) {
      const px = playerPos.x;
      const pz = playerPos.z;
      for (const entry of cullEntries) {
        const dx = px < entry.minX ? entry.minX - px : px > entry.maxX ? px - entry.maxX : 0;
        const dz = pz < entry.minZ ? entry.minZ - pz : pz > entry.maxZ ? pz - entry.maxZ : 0;
        const dist = Math.hypot(dx, dz);
        const visible = dist < groupCullDist;
        entry.subgroup.visible = visible;
        const wantShadows = visible && dist <= shadowCullDist;
        if (wantShadows !== entry.shadowsOn) {
          entry.shadowsOn = wantShadows;
          for (const m of entry.shadowCasters) m.castShadow = wantShadows;
        }
      }
    }
  }

  function dispose() {
    for (const m of allMeshes) m.geometry?.dispose?.();
    signAtlas.texture?.dispose?.();
    for (const mat of Object.values(materials)) mat?.dispose?.();
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    heroIds: YOROZU_TONO_CORRIDOR_HERO_IDS,
    buildings: YOROZU_TONO_BUILDING_SPECS,
    gionGatewayPillars: GION_GATEWAY_PILLARS,
    rionetBladeSign: RIONET_BLADE_SIGN,
    ishiiCurbPylon: ISHII_CURB_PYLON,
    towaCurbPylon: TOWA_CURB_PYLON,
    drawCalls,
    shadowCasters,
    update,
    dispose,
  };
}

// ---------------------------------------------------------------------------
// Class API (matches ReiheishiCorridorHeroes / EkimaeCorridorHeroes)
// ---------------------------------------------------------------------------
export class YorozuTonoCorridorHeroes {
  constructor(scene, terrain, cityManager, meta = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    const instance = createYorozuTonoCorridor({ scene, terrain, cityManager });
    this._instance = instance;
    this.group = instance.group;
    this.heroIds = instance.heroIds;
    this.buildings = instance.buildings;
    this.totalDrawCalls = instance.drawCalls;
    this.shadowCasters = instance.shadowCasters;
  }

  update(dt, nightMix = 0, playerPos = null) {
    this._instance.update(dt, nightMix, playerPos);
  }

  dispose() {
    this._instance.dispose();
  }
}

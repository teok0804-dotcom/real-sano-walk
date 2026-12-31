import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSharedMapSynthTexture } from './materials.js';

/**
 * Exact building IDs reconstructed by corridorSouthAndTaisho.js spanning:
 * - Corridor 09 (大師通り・金井上町, loc_fix_09_daishi_kanai.json)
 * - Corridor 10 (大祝町・金屋仲町, loc_fix_10_oiwai_kanaya.json)
 * - Corridor 11 (天明町・中橋・天明大橋, loc_fix_11_tenmyo.json)
 * - Corridor 12 (大正通り・二条通り・相生町, loc_fix_12_taisho_shiroyama.json)
 *
 * Explicitly EXCLUDES landmarks.js hero IDs to guarantee zero z-fighting/duplication:
 * - 27 (佐野市観光物産会館), 90 (惣宗寺 本堂), 99, 223, 484, 503, 2511, 3696, 4274
 * - 466 & 4621 (日本キリスト教団 佐野教会 — distinct from カトリック佐野教会 id=396!)
 *
 * Integration note: 815, 425, 1835, 3348, 1172 supersede legacy entries in
 * corridorReiheishi.js (remove from REIHEISHI_CORRIDOR_HERO_IDS when wiring).
 */
export const SOUTH_TAISHO_HERO_IDS = Object.freeze(
  new Set([
    // --- Corridor 09: 大師通り・金井上町 ---
    715, // 佐野ラーメン 大師庵 (BUG-1: moved from 815 to 715 west of 物産会館)
    4624, // 佐野ラーメン 大師庵 2F西妻壁
    815, // 伝統和風2F黒瓦住宅（物産会館東隣・大師庵看板撤去）
    2397, // 麺家 らっかせい 旧店舗 (BUG-3: moved from 1675 to 2397)
    4504, // 麺家 らっかせい 南側パティオ（suppress）
    1675, // 青瓦屋根2F住宅（観音寺北向かい・らっかせい看板撤去）
    535, // 佐野名物 いもフライ（厄除け大師通り）(BUG-2: moved from 715 to 535)
    1852, // メンズショップ チャンピオン
    619, // 鶴里青竹打ちラーメン 造元直売 あおやま (BUG-8: not ほりこし)
    2043, // 中華そば ほりこし (BUG-8: west-facing on lane east of 観音寺)
    425, // 観音寺 本堂（七福神・六地蔵・銅造阿弥陀如来坐像）
    1898, // 青竹打ち さのラーメン 秀吉

    // --- Corridor 10: 大祝町・金屋仲町 ---
    396, // カトリック佐野教会（大祝町2393 — distinct from 466 日本キリスト教団）
    4892, // カトリック佐野教会 北玄関庇（absorbed into 396）
    826, // 小林商店（家具・冷）(swapped from 1293 to 826, facing W -X)
    608, // レトロ和家 なごみや（S +Z 琺瑯看板正面 / E +X 白漆喰・なまこ壁）
    2494, // さのらーめん しんざん（facing E +X）
    2176, // メガネのシマダ
    3329, // 白漆喰蔵（土蔵）
    3122, // SHARP電器店
    757, // 茶・セトモノ 川村園
    3193, // 大祝町通り SE角 タイル2F（緑庇）

    // --- Corridor 11: 天明町・中橋・天明大橋 ---
    244, // 天明山 根本院 涅槃寺 ＋ 東側道路沿い 日限地蔵尊（WEST side facing +X）
    4325, // 涅槃寺角 白ガレージボックス
    3348, // 東側一般2F住宅（de-heroed from wrongly placed 日限地蔵尊）
    1172, // 青竹手打ち佐野ラーメンの店 ラー (Ra) + 3Dさのまる像
    4704, // Ra ポリカーボネート庇（absorbed into 1172）
    1835, // 十三屋（菓道一筋百余年）
    3453, // 総合食品 うおたけ・たけしの餃子と唐揚
    722, // 株式会社第二須藤（青3F鉄骨倉庫）
    5558, // 第二須藤 車庫前庇（absorbed into 722）
    1456, // おみやげとお食事処 手打ち さのラーメン（天明町交差点南東角）

    // --- Corridor 12: 大正通り・二条通り・相生町 ---
    422, // さしみ定食 小暮食堂（＋東側 こぐれ鮮魚店）(swapped from 1738, facing W/N)
    1738, // ゆう美容室（青スペイン瓦二段庇）
    532, // 安西食料品店 ＋ 珈琲専門店 ラ・ネージュ（SOUTH side facing N -Z）
    1100, // 大正通り北側 靴店（赤傾斜テント庇）
    1410, // アマゾンカバン店
    2035, // 新聞販売店（下野・産経・東京新聞）
    863, // 創業明治十年 矢沢本店（うなぎ）
    2965, // CREPE・DRINK ブローニュの森（＋玉屋 洋品の店）(moved 47m E from 567)
    620, // 中塚仏具店
    4030, // 居酒屋パブ あいりん（二条通り角）
    3825, // 白鶴 田舎 / 酒処 関所（二条通り南路地）
    2900, // 既存2F町家復元（スーパーホテル旧誤割当を解除）
    9001, // 天然温泉 秀郷の湯 スーパーホテル佐野藤岡（新規7F合成タワー）
    // Note: 1009 (KAIRIN予備校) and 3171 (てら岡不動産) are exclusively owned by corridorEkimae.js (#199, #204)
  ]),
);

const SINK = 0.45;
const DEFAULT_SHADOW_CULL_DIST = 55;
const DEFAULT_GROUP_CULL_DIST = 460;

const JP_SANS = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
const JP_SERIF = '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';

/**
 * Verified hero building specs exported for inspection and unit tests.
 */
export const SOUTH_TAISHO_BUILDING_SPECS = Object.freeze([
  // Corridor 09
  {
    id: 715,
    corridor: '09_daishi_kanai',
    name: '佐野ラーメン 大師庵',
    cx: -636.69,
    cz: 502.05,
    w: 10.58,
    d: 16.67,
    h: 3.8,
    levels: 1,
    yaw: 0,
    facing: 'SOUTH_AND_WEST',
  },
  {
    id: 4624,
    corridor: '09_daishi_kanai',
    name: '佐野ラーメン 大師庵（2F西妻壁）',
    cx: -638.7,
    cz: 491.78,
    w: 6.73,
    d: 6.24,
    h: 7.1,
    levels: 2,
    yaw: 0,
    facing: 'WEST',
  },
  {
    id: 815,
    corridor: '09_daishi_kanai',
    name: '伝統和風2F黒瓦住宅（物産会館東隣）',
    cx: -590.29,
    cz: 502.44,
    w: 10.47,
    d: 17.38,
    h: 6.9,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 2397,
    corridor: '09_daishi_kanai',
    name: '麺家 らっかせい（旧店舗）',
    cx: -580.33,
    cz: 499.95,
    w: 7.7,
    d: 12.83,
    h: 3.8,
    levels: 1,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1675,
    corridor: '09_daishi_kanai',
    name: '青瓦屋根2F住宅（観音寺北向かい）',
    cx: -565.66,
    cz: 500.28,
    w: 10.23,
    d: 12.23,
    h: 6.6,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 535,
    corridor: '09_daishi_kanai',
    name: '佐野名物 いもフライ（厄除け大師通り）',
    cx: -518.76,
    cz: 507.37,
    w: 14.0,
    d: 12.5,
    h: 6.8,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1852,
    corridor: '09_daishi_kanai',
    name: 'メンズショップ チャンピオン',
    cx: -501.33,
    cz: 510.6,
    w: 8.9,
    d: 12.59,
    h: 6.9,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 619,
    corridor: '09_daishi_kanai',
    name: '鶴里青竹打ちラーメン 造元直売 あおやま',
    cx: -496.83,
    cz: 533.99,
    w: 16.2,
    d: 10.6,
    h: 6.8,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 2043,
    corridor: '09_daishi_kanai',
    name: '中華そば ほりこし',
    cx: -501.54,
    cz: 544.26,
    w: 10.4,
    d: 11.4,
    h: 6.6,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 425,
    corridor: '09_daishi_kanai',
    name: '観音寺',
    cx: -562.63,
    cz: 549.53,
    w: 15.0,
    d: 12.0,
    h: 4.8,
    levels: 1,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 1898,
    corridor: '09_daishi_kanai',
    name: '青竹打ち さのラーメン 秀吉',
    cx: -390.87,
    cz: 514.04,
    w: 8.54,
    d: 12.83,
    h: 3.8,
    levels: 1,
    yaw: 0,
    facing: 'SOUTH',
  },

  // Corridor 10
  {
    id: 396,
    corridor: '10_oiwai_kanaya',
    name: 'カトリック佐野教会',
    cx: -190.95,
    cz: 612.59,
    w: 14.6,
    d: 16.5,
    h: 19.5,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 826,
    corridor: '10_oiwai_kanaya',
    name: '小林商店（家具・冷）',
    cx: -351.53,
    cz: 566.51,
    w: 8.9,
    d: 18.0,
    h: 6.8,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 608,
    corridor: '10_oiwai_kanaya',
    name: 'レトロ和家 なごみや',
    cx: -385.44,
    cz: 632.15,
    w: 19.2,
    d: 10.8,
    h: 6.9,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH_AND_EAST',
  },
  {
    id: 2494,
    corridor: '10_oiwai_kanaya',
    name: 'さのらーめん しんざん',
    cx: -382.07,
    cz: 687.12,
    w: 9.3,
    d: 11.0,
    h: 6.8,
    levels: 2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 2176,
    corridor: '10_oiwai_kanaya',
    name: 'メガネのシマダ',
    cx: -381.52,
    cz: 660.47,
    w: 8.1,
    d: 13.4,
    h: 6.9,
    levels: 2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 3329,
    corridor: '10_oiwai_kanaya',
    name: '白漆喰蔵（土蔵）',
    cx: -381.5,
    cz: 671.7,
    w: 6.8,
    d: 12.8,
    h: 6.9,
    levels: 2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 3122,
    corridor: '10_oiwai_kanaya',
    name: 'SHARP電器店',
    cx: -382.09,
    cz: 678.02,
    w: 6.9,
    d: 12.2,
    h: 6.8,
    levels: 2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 757,
    corridor: '10_oiwai_kanaya',
    name: '茶・セトモノ 川村園',
    cx: -394.55,
    cz: 808.73,
    w: 11.2,
    d: 15.5,
    h: 6.9,
    levels: 2,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
  },
  {
    id: 3193,
    corridor: '10_oiwai_kanaya',
    name: '大祝町通り SE角 タイル2F（緑庇）',
    cx: -361.01,
    cz: 653.66,
    w: 9.6,
    d: 8.2,
    h: 6.9,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },

  // Corridor 11
  {
    id: 244,
    corridor: '11_tenmyo',
    name: '涅槃寺 本堂',
    cx: -754.85,
    cz: 484.87,
    w: 20.0,
    d: 13.5,
    h: 5.2,
    levels: 1,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 'higiri_jizoson',
    corridor: '11_tenmyo',
    name: '日限地蔵尊（涅槃寺東側・西側歩道沿い）',
    cx: -746.0,
    cz: 482.5,
    w: 9.1,
    d: 7.0,
    h: 4.8,
    levels: 1,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
    side: 'WEST',
  },
  {
    id: 4325,
    corridor: '11_tenmyo',
    name: '涅槃寺角 白ガレージボックス',
    cx: -746.37,
    cz: 490.88,
    w: 5.77,
    d: 7.2,
    h: 3.4,
    levels: 1,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 3348,
    corridor: '11_tenmyo',
    name: '東側2F一般住宅（日限地蔵尊旧誤割当解除）',
    cx: -729.67,
    cz: 452.45,
    w: 7.4,
    d: 11.2,
    h: 6.6,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 1172,
    corridor: '11_tenmyo',
    name: '青竹手打ち佐野ラーメンの店 ラー (Ra)',
    cx: -756.5,
    cz: 454.2,
    w: 10.2,
    d: 8.6,
    h: 3.6,
    levels: 1,
    yaw: Math.PI * 0.5,
    facing: 'EAST',
    hasSanomaru: true,
  },
  {
    id: 1835,
    corridor: '11_tenmyo',
    name: '十三屋（菓道一筋百余年）',
    cx: -745.11,
    cz: 385.05,
    w: 9.5,
    d: 12.5,
    h: 7.2,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH_AND_EAST',
  },
  {
    id: 3453,
    corridor: '11_tenmyo',
    name: '総合食品 うおたけ・たけしの餃子と唐揚',
    cx: -780.13,
    cz: 405.05,
    w: 9.0,
    d: 8.0,
    h: 3.9,
    levels: 1,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 722,
    corridor: '11_tenmyo',
    name: '株式会社第二須藤',
    cx: -712.72,
    cz: 380.82,
    w: 13.0,
    d: 17.8,
    h: 10.3,
    levels: 3,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1456,
    corridor: '11_tenmyo',
    name: 'おみやげとお食事処 手打ち さのラーメン',
    cx: -727.48,
    cz: 523.7,
    w: 10.8,
    d: 12.3,
    h: 6.8,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH_AND_WEST',
  },

  // Corridor 12
  {
    id: 422,
    corridor: '12_taisho_shiroyama',
    name: 'さしみ定食 小暮食堂（＋こぐれ鮮魚店）',
    cx: 82.74,
    cz: 34.02,
    w: 14.32,
    d: 14.75,
    h: 6.8,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST_AND_NORTH',
  },
  {
    id: 1738,
    corridor: '12_taisho_shiroyama',
    name: 'ゆう美容室',
    cx: 94.05,
    cz: 33.38,
    w: 7.94,
    d: 15.11,
    h: 6.8,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 532,
    corridor: '12_taisho_shiroyama',
    name: '安西食料品店 ＋ 珈琲専門店 ラ・ネージュ',
    cx: 112.0,
    cz: 33.43,
    w: 13.95,
    d: 16.43,
    h: 7.0,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 1100,
    corridor: '12_taisho_shiroyama',
    name: '大正通り北側 靴店',
    cx: 117.69,
    cz: 11.83,
    w: 9.62,
    d: 15.82,
    h: 6.6,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 1410,
    corridor: '12_taisho_shiroyama',
    name: 'アマゾンカバン店',
    cx: 76.58,
    cz: 8.35,
    w: 8.06,
    d: 16.91,
    h: 7.0,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 2035,
    corridor: '12_taisho_shiroyama',
    name: '新聞販売店（下野・産経・東京新聞）',
    cx: 82.77,
    cz: 9.26,
    w: 5.06,
    d: 22.0,
    h: 7.0,
    levels: 2,
    yaw: 0,
    facing: 'SOUTH',
  },
  {
    id: 863,
    corridor: '12_taisho_shiroyama',
    name: '創業明治十年 矢沢本店（うなぎ）',
    cx: 159.43,
    cz: 37.09,
    w: 9.86,
    d: 18.82,
    h: 7.2,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 2965,
    corridor: '12_taisho_shiroyama',
    name: 'CREPE・DRINK ブローニュの森',
    cx: 170.5,
    cz: 29.51,
    w: 8.42,
    d: 11.51,
    h: 4.2,
    levels: 1,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 620,
    corridor: '12_taisho_shiroyama',
    name: '中塚仏具店',
    cx: 192.83,
    cz: 32.9,
    w: 11.06,
    d: 17.63,
    h: 7.0,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 4030,
    corridor: '12_taisho_shiroyama',
    name: '居酒屋パブ あいりん',
    cx: 80.35,
    cz: 50.32,
    w: 8.55,
    d: 6.24,
    h: 6.9,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST_AND_SOUTH',
  },
  {
    id: 3825,
    corridor: '12_taisho_shiroyama',
    name: '白鶴 田舎 / 酒処 関所',
    cx: 115.17,
    cz: 90.49,
    w: 6.26,
    d: 10.55,
    h: 6.8,
    levels: 2,
    yaw: -Math.PI * 0.5,
    facing: 'WEST',
  },
  {
    id: 2900,
    corridor: '12_taisho_shiroyama',
    name: '相生町 2F町家（スーパーホテル旧誤割当解除）',
    cx: 336.8,
    cz: 339.45,
    w: 8.42,
    d: 10.55,
    h: 7.0,
    levels: 2,
    yaw: Math.PI,
    facing: 'NORTH',
  },
  {
    id: 9001,
    corridor: '12_taisho_shiroyama',
    name: '天然温泉 秀郷の湯 スーパーホテル佐野藤岡',
    cx: 347.0,
    cz: 354.5,
    w: 13.0,
    d: 43.0,
    h: 23.0,
    levels: 7,
    yaw: Math.PI,
    facing: 'NORTH',
  },
]);

export const SOUTH_TAISHO_BRIDGE_SPECS = Object.freeze([
  {
    id: 'nakahashi',
    name: '中橋',
    x1: -786.55,
    z1: 394.83,
    x2: -838.03,
    z2: 392.79,
    width: 7.8,
    hasBlueTrussSouth: true,
  },
  {
    id: 'tenmei_ohashi',
    name: '天明大橋',
    x1: -796.65,
    z1: 512.7,
    x2: -847.53,
    z2: 524.45,
    width: 11.4,
    hasKoiMural: true,
  },
]);

// ---------------------------------------------------------------------------
// Canvas Atlas (shelf-packed shared signage texture — safe under Node/Vitest)
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { width: w, height: h, getContext: () => null };
  }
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

  add(canvas, fallbackBg = null) {
    const entry = {
      canvas,
      fallbackBg,
      w: canvas?.width || 256,
      h: canvas?.height || 128,
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      px: 0,
      py: 0,
      drawW: 0,
      drawH: 0,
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
    const ctx = canvas.getContext?.('2d') || null;
    if (ctx) {
      ctx.fillStyle = '#202226';
      ctx.fillRect(0, 0, atlasW, atlasH);
      for (const e of this.entries) {
        if (e.fallbackBg) {
          ctx.fillStyle = e.fallbackBg;
          ctx.fillRect(e.px - pad * 0.5, e.py - pad * 0.5, e.drawW + pad, e.drawH + pad);
        }
        if (typeof ctx.drawImage === 'function') {
          try {
            ctx.drawImage(e.canvas, e.px, e.py, e.drawW, e.drawH);
          } catch {
            // Mock canvas stubs in headless unit tests may skip drawImage
          }
        }
      }
    }

    for (const e of this.entries) {
      e.uMin = (e.px + 0.5) / atlasW;
      e.uMax = (e.px + e.drawW - 0.5) / atlasW;
      e.vMax = 1 - (e.py + 0.5) / atlasH;
      e.vMin = 1 - (e.py + e.drawH - 0.5) / atlasH;
    }

    const matConfig = { ...materialOpts };
    if (ctx) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = this.isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      this.texture = tex;
      matConfig.map = tex;
      if (matConfig.useEmissiveMap) {
        delete matConfig.useEmissiveMap;
        matConfig.emissiveMap = tex;
      }
    } else {
      delete matConfig.useEmissiveMap;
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
// Crisp Japanese Signage Canvas Generators (weathered, authentic proportions)
// ---------------------------------------------------------------------------
function drawSignCanvas(bg, fg, title, subtitle = null, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 144;
  const c = makeCanvas(w, h);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.weather !== false) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.03)');
    g.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (opts.stripes) {
    const sw = w / opts.stripes.length;
    for (let i = 0; i < opts.stripes.length; i++) {
      ctx.fillStyle = opts.stripes[i];
      ctx.fillRect(i * sw, 0, sw + 1, h);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || Math.max(4, Math.round(h * 0.06));
    ctx.strokeRect(ctx.lineWidth * 0.5, ctx.lineWidth * 0.5, w - ctx.lineWidth, h - ctx.lineWidth);
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;
  const titleSize = opts.titleSize || Math.round(h * (subtitle ? 0.36 : 0.48));
  ctx.font = `${opts.weight || 900} ${titleSize}px ${fontFam}`;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.38 : h * 0.52, w - 24);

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
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  const startY = 20;
  const endY = h - 20;
  const availH = Math.max(40, endY - startY);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontFam = opts.serif ? JP_SERIF : JP_SANS;
  const cols = lines.length;
  for (let col = 0; col < cols; col++) {
    const str = lines[col];
    const chars = [...str];
    const cx = w * (1 - (col + 0.5) / cols);
    const step = availH / Math.max(1, chars.length);
    const fontSize = Math.min(Math.round((w / cols) * 0.72), Math.round(step * 0.88));
    ctx.font = `900 ${fontSize}px ${fontFam}`;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cx, startY + step * (i + 0.5));
    }
  }
  return c;
}

function drawNorenCanvas(bg, fg, count, label) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  const pw = 512 / count;
  for (let i = 0; i < count; i++) {
    const px = i * pw;
    if (i > 0) {
      ctx.fillStyle = 'rgba(18,16,14,0.68)';
      ctx.fillRect(px - 2, 16, 4, 112);
    }
    if (label && i < label.length) {
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.min(48, Math.round(pw * 0.65))}px ${JP_SERIF}`;
      ctx.fillText(label[i], px + pw * 0.5, 72);
    }
  }
  return c;
}

function drawEnamelCollageCanvas() {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#332820';
  ctx.fillRect(0, 0, 512, 224);
  const tiles = [
    { x: 10, y: 12, w: 92, h: 92, bg: '#c92e28', fg: '#ffffff', text: 'オロナミン' },
    { x: 110, y: 12, w: 92, h: 92, bg: '#1e4a8c', fg: '#f8f0c8', text: 'ボンカレー' },
    { x: 210, y: 12, w: 92, h: 92, bg: '#e8c424', fg: '#26201a', text: '金鳥蚊取' },
    { x: 310, y: 12, w: 92, h: 92, bg: '#1e6e48', fg: '#ffffff', text: 'キンチョール' },
    { x: 410, y: 12, w: 92, h: 92, bg: '#a82e24', fg: '#f5efe0', text: 'キッコーマン' },
    { x: 10, y: 116, w: 118, h: 92, bg: '#e8dfd0', fg: '#8c221b', text: '大村崑' },
    { x: 136, y: 116, w: 118, h: 92, bg: '#183a66', fg: '#ffffff', text: 'アース渦巻' },
    { x: 262, y: 116, w: 118, h: 92, bg: '#d45824', fg: '#fff8e8', text: 'ファンタグレープ' },
    { x: 388, y: 116, w: 114, h: 92, bg: '#305c88', fg: '#f6d848', text: '昭和レトロ' },
  ];
  for (const t of tiles) {
    ctx.fillStyle = t.bg;
    ctx.fillRect(t.x, t.y, t.w, t.h);
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = 3;
    ctx.strokeRect(t.x + 2, t.y + 2, t.w - 4, t.h - 4);
    ctx.fillStyle = t.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 18px ${JP_SANS}`;
    ctx.fillText(t.text, t.x + t.w * 0.5, t.y + t.h * 0.5, t.w - 10);
  }
  return c;
}

function drawNamakoKabeCanvas() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#2d3136';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#eceae2';
  ctx.lineWidth = 7;
  const step = 32;
  for (let x = -128; x <= 384; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 128, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 128, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  return c;
}

function drawBoulogneAwningCanvas() {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#eceee9';
  ctx.fillRect(0, 0, 512, 224);
  ctx.strokeStyle = '#266b46';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 208);
  ctx.fillStyle = '#266b46';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 38px "Georgia", serif`;
  ctx.fillText('CREPE・DRINK', 256, 54);
  // Stylized green broadleaf tree emblem
  ctx.beginPath();
  ctx.arc(256, 108, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(250, 126, 12, 22);
  ctx.font = `900 54px ${JP_SANS}`;
  ctx.fillText('ブローニュの森', 256, 178, 460);
  return c;
}

function drawKoiMuralCanvas() {
  const c = makeCanvas(384, 160);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#2d4b5a';
  ctx.fillRect(0, 0, 384, 160);
  ctx.strokeStyle = '#d4b468';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 374, 150);
  // Stylized water waves & koi silhouettes
  ctx.strokeStyle = '#8cc2d8';
  ctx.lineWidth = 4;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(24, 118 + i * 14);
    ctx.quadraticCurveTo(120, 102 + i * 14, 210, 118 + i * 14);
    ctx.quadraticCurveTo(290, 132 + i * 14, 360, 114 + i * 14);
    ctx.stroke();
  }
  ctx.fillStyle = '#e06c3a';
  ctx.beginPath();
  ctx.ellipse(140, 76, 46, 18, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2f0e6';
  ctx.beginPath();
  ctx.ellipse(250, 62, 42, 16, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 28px ${JP_SERIF}`;
  ctx.fillText('秋山川・天明大橋', 192, 28);
  return c;
}

function drawStripedAwningCanvas(colA, colB, colC = null, count = 10) {
  const c = makeCanvas(256, 96);
  const ctx = c.getContext?.('2d');
  if (!ctx) return c;
  const sw = 256 / count;
  const cols = colC ? [colA, colB, colC] : [colA, colB];
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = cols[i % cols.length];
    ctx.fillRect(i * sw, 0, sw + 1, 96);
  }
  return c;
}

// ---------------------------------------------------------------------------
// Batched Geometry Builder (strict CCW outward winding, zero negative scale)
// ---------------------------------------------------------------------------
class SouthBatchBuilder {
  constructor(name) {
    this.name = name;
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
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') {
        g.deleteAttribute(k);
      }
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
    if (uvEntry) {
      remapUvToRect(g, uvEntry);
    }
    return g;
  }

  _pushTransformed(bucket, rawGeom, x, y, z, colorHex, rx = 0, ry = 0, rz = 0, uvEntry = null) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'YXZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(1, 1, 1);
    this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._tmpMat.premultiply(this.currentMatrix());
    rawGeom.applyMatrix4(this._tmpMat);
    bucket.push(this._normalize(rawGeom, colorHex, uvEntry));
  }

  box(w, h, d, x, y, z, color, bucketName = 'opaque', rx = 0, ry = 0, rz = 0) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(
      b,
      new THREE.BoxGeometry(Math.abs(w), Math.abs(h), Math.abs(d)),
      x,
      y,
      z,
      color,
      rx,
      ry,
      rz,
    );
  }

  cyl(rt, rb, h, segs, x, y, z, color, bucketName = 'opaque', rx = 0, ry = 0, rz = 0) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(
      b,
      new THREE.CylinderGeometry(Math.abs(rt), Math.abs(rb), Math.abs(h), segs),
      x,
      y,
      z,
      color,
      rx,
      ry,
      rz,
    );
  }

  cone(r, h, segs, x, y, z, color, bucketName = 'opaque', ry = 0) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(
      b,
      new THREE.ConeGeometry(Math.abs(r), Math.abs(h), segs),
      x,
      y,
      z,
      color,
      0,
      ry,
      0,
    );
  }

  sphere(r, ws, hs, x, y, z, color, bucketName = 'opaque', sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(Math.abs(r), ws, hs);
    const px = Math.abs(sx);
    const py = Math.abs(sy);
    const pz = Math.abs(sz);
    if (px !== 1 || py !== 1 || pz !== 1) g.scale(px, py, pz);
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, g, x, y, z, color);
  }

  signQuad(w, h, x, y, z, uvEntry, ry = 0, rx = 0, rz = 0) {
    if (!uvEntry) return;
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(Math.abs(w), Math.abs(h)),
      x,
      y,
      z,
      null,
      rx,
      ry,
      rz,
      uvEntry,
    );
  }

  signDouble(w, h, x, y, z, uvEntry, ry = 0, halfThick = 0.03) {
    if (!uvEntry) return;
    const ox = Math.sin(ry) * halfThick;
    const oz = Math.cos(ry) * halfThick;
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(Math.abs(w), Math.abs(h)),
      x + ox,
      y,
      z + oz,
      null,
      0,
      ry,
      0,
      uvEntry,
    );
    this._pushTransformed(
      this.sign,
      new THREE.PlaneGeometry(Math.abs(w), Math.abs(h)),
      x - ox,
      y,
      z - oz,
      null,
      0,
      ry + Math.PI,
      0,
      uvEntry,
    );
  }

  gableRoof(w, d, ridgeH, yBase, x, z, color, overhang = 0.52, ridgeAlongX = true, gableColor = null) {
    const rw = Math.abs(w) + overhang * 2;
    const rd = Math.abs(d) + overhang * 2;
    const rh = Math.abs(ridgeH);
    const makePrism = (span, depth, h, alongX, col) => {
      const shape = new THREE.Shape();
      // Strict CCW winding in XY plane for outward normals & positive signed volume
      shape.moveTo(-span * 0.5, 0);
      shape.lineTo(span * 0.5, 0);
      shape.lineTo(0, h);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      g.translate(0, 0, -depth * 0.5);
      if (alongX) g.rotateY(Math.PI * 0.5);
      this._pushTransformed(this.opaque, g, x, yBase, z, col);
    };

    if (ridgeAlongX) {
      makePrism(rd, rw, rh, true, color);
      if (gableColor) {
        makePrism(d, w, rh * (d / rd), true, gableColor);
      }
      this.box(rw + 0.12, 0.24, 0.3, x, yBase + rh + 0.08, z, '#2c2f34');
    } else {
      makePrism(rw, rd, rh, false, color);
      if (gableColor) {
        makePrism(w, d, rh * (w / rw), false, gableColor);
      }
      this.box(0.3, 0.24, rd + 0.12, x, yBase + rh + 0.08, z, '#2c2f34');
    }
  }

  geyaEave(w, proj, drop, yTop, zWall, roofHex = '#3a3d42', fasciaHex = '#28201b') {
    const slopeLen = Math.hypot(proj, drop);
    const angle = Math.atan2(drop, proj);
    this.box(w, 0.16, slopeLen, 0, yTop - drop * 0.5, zWall + proj * 0.5, roofHex, 'opaque', angle);
    this.box(w, 0.2, 0.12, 0, yTop - drop - 0.04, zWall + proj + 0.02, fasciaHex);
  }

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

  /** Build a simple authentic 3D nobori flag (pole + double-sided banner). */
  nobori(x, z, uvEntry, height = 2.6, ry = 0) {
    this.cyl(0.03, 0.035, height, 6, x, height * 0.5, z, '#d8dad6', 'metal');
    const ox = Math.cos(ry) * 0.3;
    const oz = -Math.sin(ry) * 0.3;
    this.signDouble(0.56, 1.72, x + ox, height * 0.62, z + oz, uvEntry, ry, 0.018);
  }

  /** Vending machine standing flush at ground level. */
  vending(x, z, bodyCol = '#eceee9', accentCol = '#1c5ea8', ry = 0) {
    this.push(x, 0, z, ry);
    this.box(0.98, 1.84, 0.72, 0, 0.92, 0, bodyCol);
    this.box(0.84, 0.88, 0.06, 0, 1.32, 0.35, accentCol, 'glow');
    this.box(0.82, 0.28, 0.08, 0, 0.38, 0.35, '#25292e');
    this.pop();
  }

  /** Classic red cylindrical JP postbox (〒). */
  postbox(x, z) {
    this.cyl(0.22, 0.24, 1.24, 10, x, 0.62, z, '#c82b24');
    this.sphere(0.22, 10, 8, x, 1.24, z, '#c82b24');
    this.box(0.24, 0.06, 0.14, x, 1.06, z + 0.19, '#1f2022');
  }

  /** Signature twin white-globe Japanese shopping-street lamp (大祝町通り / 金仲通り). */
  twinGlobeLamp(x, z, poleCol = '#485058') {
    this.cyl(0.065, 0.095, 4.4, 7, x, 2.2, z, poleCol, 'metal');
    this.box(1.1, 0.07, 0.07, x, 4.35, z, poleCol, 'metal');
    this.sphere(0.22, 8, 6, x - 0.52, 4.62, z, '#fff4dc', 'glow');
    this.sphere(0.22, 8, 6, x + 0.52, 4.62, z, '#fff4dc', 'glow');
  }

  /** Signature 大正通り white cube-box gooseneck streetlamp. */
  cubeStreetLamp(x, z, ry = 0) {
    this.push(x, 0, z, ry);
    this.cyl(0.06, 0.09, 4.6, 7, 0, 2.3, 0, '#dfe2e4', 'metal');
    this.box(0.08, 0.08, 0.72, 0, 4.55, 0.36, '#dfe2e4', 'metal');
    this.box(0.36, 0.44, 0.36, 0, 4.28, 0.7, '#fff4d8', 'glow');
    this.box(0.4, 0.06, 0.4, 0, 4.52, 0.7, '#5a6066', 'metal');
    this.pop();
  }

  /** 3D Sanomaru mascot statue standing on a wooden bench platform (Ra, t05411.jpg). */
  sanomaruStatue(x, yBase, z) {
    this.push(x, yBase, z, 0);
    // Wooden bench platform
    this.box(1.25, 0.42, 0.68, 0, 0.21, 0, '#8e6b43');
    // Boots & white plush body
    this.sphere(0.36, 10, 8, 0, 0.88, 0, '#f4f2ec', 'opaque', 1.0, 1.15, 0.92);
    // Green neck collar + red sash
    this.cyl(0.28, 0.31, 0.14, 10, 0, 1.16, 0, '#2a8c52');
    // Golden-yellow ramen noodle bangs
    this.box(0.56, 0.16, 0.12, 0, 1.48, 0.31, '#e8bc2c');
    // Large smiling round head
    this.sphere(0.34, 10, 8, 0, 1.38, 0, '#f8f6f0');
    // Eyes & pink cheeks
    this.sphere(0.04, 6, 6, -0.11, 1.38, 0.31, '#1e1c1a');
    this.sphere(0.04, 6, 6, 0.11, 1.38, 0.31, '#1e1c1a');
    this.sphere(0.055, 6, 6, -0.2, 1.31, 0.28, '#e88a96');
    this.sphere(0.055, 6, 6, 0.2, 1.31, 0.28, '#e88a96');
    // Inverted ramen bowl kasagasa hat with crimson band
    this.cyl(0.38, 0.48, 0.24, 12, 0, 1.72, 0, '#ece8dc');
    this.cyl(0.42, 0.45, 0.06, 12, 0, 1.66, 0, '#c82b24');
    // Iconic imo-fry sword tucked at waist
    this.cyl(0.05, 0.05, 0.72, 7, -0.32, 0.96, 0.1, '#c98e3c', 'opaque', 0, 0, 0.65);
    this.pop();
  }

  /** Bronze standing statue of 宗祖 一遍上人像 (Nehan-ji, t05403/t05404). */
  bronzeStatue(x, yBase, z) {
    this.box(1.4, 1.2, 1.4, x, yBase + 0.6, z, '#5a5c58');
    this.box(1.05, 0.22, 1.05, x, yBase + 1.3, z, '#3e4240');
    this.cyl(0.24, 0.34, 1.45, 10, x, yBase + 2.12, z, '#455a50', 'metal');
    this.sphere(0.22, 10, 8, x, yBase + 3.05, z, '#4d6459', 'metal');
    // Pilgrim staff
    this.cyl(0.025, 0.025, 2.0, 6, x + 0.32, yBase + 2.38, z + 0.12, '#3d4f46', 'metal');
  }

  finalize(materials) {
    const group = new THREE.Group();
    group.name = this.name;
    const shadowCasters = [];
    const meshes = [];
    let drawCalls = 0;
    let triangleCount = 0;
    let vertexCount = 0;

    const addBucket = (arr, mat, cast = false, receive = true, tag = '') => {
      if (arr.length === 0 || !mat) return;
      const merged = mergeGeometries(arr, false);
      for (const g of arr) g.dispose();
      if (!merged) return;
      const posAttr = merged.attributes.position;
      if (posAttr) {
        vertexCount += posAttr.count;
        triangleCount += Math.floor(posAttr.count / 3);
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${this.name}_${tag}`;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (cast) shadowCasters.push(mesh);
      group.add(mesh);
      meshes.push(mesh);
      drawCalls += 1;
    };

    addBucket(this.opaque, materials.opaque, true, true, 'opaque');
    addBucket(this.metal, materials.metal, true, true, 'metal');
    addBucket(this.glass, materials.glass, false, false, 'glass');
    addBucket(this.glow, materials.glow, false, false, 'glow');
    addBucket(this.sign, materials.sign, false, false, 'sign');

    return { group, shadowCasters, meshes, drawCalls, triangleCount, vertexCount };
  }
}

function tryGetSharedTexture(filename, rx, ry, isColor) {
  if (typeof Image === 'undefined') return null;
  try {
    return getSharedMapSynthTexture(filename, rx, ry, isColor);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Main Builder Export (follows corridorHoncho.js convention)
// ---------------------------------------------------------------------------
export function buildCorridorSouthAndTaisho(deps = {}) {
  const terrain = deps.terrain || null;
  const getHeightAt =
    typeof deps.getHeightAt === 'function'
      ? deps.getHeightAt
      : typeof deps.groundY === 'function'
        ? deps.groundY
        : terrain && typeof terrain.getHeightAt === 'function'
          ? (x, z) => terrain.getHeightAt(x, z)
          : () => 0;
  const shadowCullDist = Number.isFinite(deps.castShadowDistance)
    ? deps.castShadowDistance
    : DEFAULT_SHADOW_CULL_DIST;
  const groupCullDist = Number.isFinite(deps.cullDistance) ? deps.cullDistance : DEFAULT_GROUP_CULL_DIST;

  const group = new THREE.Group();
  group.name = 'CorridorSouthAndTaisho';

  if (deps.scene && typeof deps.scene.add === 'function') {
    deps.scene.add(group);
  }
  if (deps.cityManager && typeof deps.cityManager.registerCustomHeroIds === 'function') {
    deps.cityManager.registerCustomHeroIds(SOUTH_TAISHO_HERO_IDS, {
      keepFootprintCollider: true,
    });
  }

  // -------------------------------------------------------------------------
  // Shared shelf-packed CanvasAtlas for ALL Japanese signage across 4 corridors
  // -------------------------------------------------------------------------
  const atlas = new CanvasAtlas(2048, 4, true);
  const a = atlas;
  const s = {
    // Corridor 09: 大師通り・金井上町
    daishianFascia: a.add(
      drawSignCanvas('#f0b624', '#1d1c1a', '佐野ラーメン', '手打ち 大師庵', {
        w: 448,
        h: 128,
        border: '#b82820',
      }),
      '#f0b624',
    ),
    daishianWest: a.add(
      drawSignCanvas('#f0b624', '#1d1c1a', '手打ち 佐野ラーメン 大師庵', '佐野らーめん会加盟店', {
        w: 512,
        h: 128,
        border: '#2a241e',
      }),
      '#f0b624',
    ),
    daishianPark: a.add(
      drawVerticalSignCanvas('#f0b624', '#1d1c1a', ['有料駐車場', '大師庵'], {
        w: 96,
        h: 288,
        border: '#1d1c1a',
      }),
      '#f0b624',
    ),
    rakkaseiNoren: a.add(drawNorenCanvas('#e8be2c', '#201c16', 4, 'らっかせ'), '#e8be2c'),
    imofryBanner: a.add(
      drawSignCanvas('#f6f5f0', '#b82420', '佐野名物 いもフライ', '厄除け大師通り', {
        w: 448,
        h: 120,
        border: '#1d5a8a',
      }),
      '#f6f5f0',
    ),
    imofryFlag: a.add(
      drawVerticalSignCanvas('#f2c822', '#b82420', ['いもフライ'], { w: 80, h: 256, border: '#b82420' }),
      '#f2c822',
    ),
    championBlade: a.add(
      drawVerticalSignCanvas('#f4f2ec', '#22385c', ['チャンピオン', 'メンズショップ'], {
        w: 96,
        h: 320,
        border: '#22385c',
      }),
      '#f4f2ec',
    ),
    aoyamaFascia: a.add(
      drawSignCanvas('#ece9e0', '#2d3a4a', '鶴里青竹打ちラーメン あおやま', '造元直売', {
        w: 480,
        h: 112,
        border: '#7a5b4a',
      }),
      '#ece9e0',
    ),
    horikoshiAwning: a.add(
      drawSignCanvas('#b82820', '#fff8e8', '中華そば ほりこし', '佐野ラーメン', { w: 420, h: 108 }),
      '#b82820',
    ),
    kannonjiPost: a.add(
      drawVerticalSignCanvas('#dcdad2', '#20201e', ['観音寺'], { w: 80, h: 240, serif: true }),
      '#dcdad2',
    ),
    shichifukuFlag: a.add(
      drawVerticalSignCanvas('#c82b24', '#fff5d8', ['佐野七福神'], { w: 80, h: 256, serif: true }),
      '#c82b24',
    ),
    hideyoshiBlade: a.add(
      drawVerticalSignCanvas('#b82420', '#ffffff', ['ラーメン秀吉', '青竹打ち'], { w: 96, h: 320 }),
      '#b82420',
    ),

    // Corridor 10: 大祝町・金屋仲町
    catholicSign: a.add(
      drawSignCanvas('#f2efe6', '#2c4c3e', 'カトリック佐野教会', '大祝町2393', {
        w: 420,
        h: 112,
        border: '#4d7c68',
        serif: true,
      }),
      '#f2efe6',
    ),
    kobayashiFascia: a.add(
      drawSignCanvas('#dad8d2', '#1c4678', '家具・冷 小林商店', null, { w: 480, h: 108, titleSize: 52 }),
      '#dad8d2',
    ),
    daishiP12: a.add(
      drawVerticalSignCanvas('#1d5da8', '#ffffff', ['大師駐車場', '無料No12'], { w: 96, h: 320 }),
      '#1d5da8',
    ),
    nagomiyaSign: a.add(
      drawSignCanvas('#463226', '#f2e8d2', 'レトロ和家 なごみや', '大祝町2272', {
        w: 420,
        h: 112,
        serif: true,
        border: '#a88c5e',
      }),
      '#463226',
    ),
    enamelCollage: a.add(drawEnamelCollageCanvas(), '#332820'),
    namakoKabe: a.add(drawNamakoKabeCanvas(), '#2d3136'),
    shinzanSign: a.add(
      drawSignCanvas('#322a24', '#f2ece0', 'さのらーめん しんざん', null, { w: 448, h: 104, serif: true }),
      '#322a24',
    ),
    shimadaBlade: a.add(
      drawVerticalSignCanvas('#f4f4f0', '#c82824', ['メガネの', 'シマダ'], {
        w: 96,
        h: 320,
        border: '#1c4e8a',
      }),
      '#f4f4f0',
    ),
    sharpFascia: a.add(
      drawSignCanvas('#eaebe8', '#c82420', 'SHARP', '横塚電器', { w: 384, h: 104 }),
      '#eaebe8',
    ),
    kawamuraBlade: a.add(
      drawVerticalSignCanvas('#f4f2ec', '#2c2824', ['茶セトモノ', '川村園'], {
        w: 96,
        h: 320,
        serif: true,
        border: '#a8412f',
      }),
      '#f4f2ec',
    ),
    tabacoBlade: a.add(
      drawVerticalSignCanvas('#c82824', '#ffffff', ['たばこ'], { w: 80, h: 240 }),
      '#c82824',
    ),
    horyujiPostL: a.add(
      drawVerticalSignCanvas('#d8d6ce', '#1e1c1a', ['寶龍寺'], { w: 80, h: 240, serif: true }),
      '#d8d6ce',
    ),
    horyujiPostR: a.add(
      drawVerticalSignCanvas('#d8d6ce', '#1e1c1a', ['浄土宗'], { w: 80, h: 240, serif: true }),
      '#d8d6ce',
    ),

    // Corridor 11: 天明町・中橋・天明大橋
    higiriPlaque: a.add(
      drawSignCanvas('#382b22', '#f2d98e', '日限地蔵尊', 'お願ひがかなうお地蔵さん', {
        w: 420,
        h: 120,
        serif: true,
        border: '#a88442',
      }),
      '#382b22',
    ),
    higiriFlag: a.add(
      drawVerticalSignCanvas('#c92822', '#fff8e8', ['奉納日限地蔵'], { w: 80, h: 256, serif: true }),
      '#c92822',
    ),
    raSignL: a.add(
      drawSignCanvas('#f2c822', '#1d1c1a', '青竹手打ち', '佐野ラーメンの店', {
        w: 480,
        h: 144,
        border: '#c82420',
      }),
      '#f2c822',
    ),
    raSignR: a.add(
      drawSignCanvas('#f2c822', '#c82420', 'ラー　Ra', 'さのまるのいる店', {
        w: 480,
        h: 144,
        border: '#c82420',
        titleSize: 64,
      }),
      '#f2c822',
    ),
    raNoren: a.add(drawNorenCanvas('#b82420', '#fff8e8', 4, 'ラーメン'), '#b82420'),
    nehanjiPostL: a.add(
      drawVerticalSignCanvas('#d6d4cc', '#1d1c1a', ['涅槃寺'], { w: 80, h: 240, serif: true }),
      '#d6d4cc',
    ),
    nehanjiPostR: a.add(
      drawVerticalSignCanvas('#d6d4cc', '#1d1c1a', ['時宗'], { w: 80, h: 240, serif: true }),
      '#d6d4cc',
    ),
    jusanyaSouth: a.add(
      drawSignCanvas('#ede8dc', '#24201c', '菓道一筋百余年 十三屋', '天明町2214', {
        w: 512,
        h: 112,
        serif: true,
      }),
      '#ede8dc',
    ),
    jusanyaEast: a.add(
      drawSignCanvas('#ede8dc', '#24201c', '御菓子処 十三屋', null, { w: 448, h: 112, serif: true }),
      '#ede8dc',
    ),
    jusanyaFlag: a.add(
      drawVerticalSignCanvas('#c9383c', '#ffffff', ['いちご大福'], { w: 80, h: 256 }),
      '#c9383c',
    ),
    uotakeFascia: a.add(
      drawSignCanvas('#f2f4f6', '#185498', '総合食品 うおたけ', 'TEL.22-0797 FAX.24-9791', {
        w: 480,
        h: 120,
        border: '#185498',
      }),
      '#f2f4f6',
    ),
    takeshiFascia: a.add(
      drawSignCanvas('#b82420', '#fff6dc', 'たけしの餃子', 'と唐揚', { w: 320, h: 120, border: '#f2d06b' }),
      '#b82420',
    ),
    blueStripeAwning: a.add(drawStripedAwningCanvas('#1c60a8', '#f2f4f6', null, 10), '#1c60a8'),
    sudoFascia: a.add(
      drawSignCanvas('#87b6df', '#143868', '第二須藤', '株式会社第二須藤', {
        w: 420,
        h: 112,
        border: '#143868',
      }),
      '#87b6df',
    ),
    tenmyoSeRamen: a.add(
      drawSignCanvas('#9e3028', '#f6f0e4', '手打ち さのラーメン', 'おみやげとお食事処', { w: 448, h: 108 }),
      '#9e3028',
    ),
    bridgeNakahashi: a.add(
      drawSignCanvas('#d6d4cc', '#1e2022', '中 橋', null, {
        w: 224,
        h: 96,
        serif: true,
        border: '#4d5054',
        titleSize: 56,
      }),
      '#d6d4cc',
    ),
    bridgeTenmei: a.add(
      drawSignCanvas('#d6d4cc', '#1e2022', '天明大橋', null, {
        w: 288,
        h: 96,
        serif: true,
        border: '#2b4036',
        titleSize: 50,
      }),
      '#d6d4cc',
    ),
    koiMural: a.add(drawKoiMuralCanvas(), '#2d4b5a'),

    // Corridor 12: 大正通り・二条通り・相生町
    kogureWest: a.add(
      drawSignCanvas('#d6e6f2', '#1d3a5c', 'さしみ定食 小暮食堂', 'TEL 22-0618', {
        w: 480,
        h: 128,
        border: '#2d5f94',
      }),
      '#d6e6f2',
    ),
    kogureNoren: a.add(drawNorenCanvas('#1d2e4a', '#f2f4f6', 3, 'お食事'), '#1d2e4a'),
    kogureFish: a.add(
      drawSignCanvas('#2d5f94', '#f2f4f6', '氷 おさしみの店 こぐれ', null, { w: 420, h: 96 }),
      '#2d5f94',
    ),
    yuBeauty: a.add(
      drawSignCanvas('#f4f2ec', '#224a72', 'ゆう美容室', 'WELLA', { w: 320, h: 96, border: '#1c4868' }),
      '#f4f2ec',
    ),
    anzaiFascia: a.add(
      drawSignCanvas('#9e7c58', '#f6f2e8', '安西食料品店', '若松町355', { w: 448, h: 112 }),
      '#9e7c58',
    ),
    laNeigeBlade: a.add(
      drawVerticalSignCanvas('#6a4836', '#f6ede0', ['ラ・ネージュ', '珈琲専門店'], {
        w: 96,
        h: 320,
        serif: true,
      }),
      '#6a4836',
    ),
    laNeigeAwning: a.add(drawStripedAwningCanvas('#c23828', '#247852', '#f2f2ee', 9), '#c23828'),
    amazonBlade: a.add(
      drawVerticalSignCanvas('#7a2a24', '#f4f2ec', ['アマゾン', 'カバン店'], { w: 96, h: 320 }),
      '#7a2a24',
    ),
    newsBlade: a.add(
      drawVerticalSignCanvas('#f2f4f6', '#183e78', ['下野新聞', '産経・東京'], {
        w: 96,
        h: 320,
        border: '#183e78',
      }),
      '#f2f4f6',
    ),
    yazawaSign: a.add(
      drawSignCanvas('#3a2e26', '#f2e8d4', '矢澤本店 うなぎ 鯉', '創業明治十年', {
        w: 448,
        h: 112,
        serif: true,
        border: '#c8a65c',
      }),
      '#3a2e26',
    ),
    boulogneAwning: a.add(drawBoulogneAwningCanvas(), '#eceee9'),
    tamayaPlaque: a.add(
      drawVerticalSignCanvas('#5a4230', '#f4ece0', ['玉屋洋品の店'], { w: 80, h: 256, serif: true }),
      '#5a4230',
    ),
    nakatsukaBlade: a.add(
      drawVerticalSignCanvas('#f2f2ee', '#1e4c36', ['中塚仏具店', '22-2136'], {
        w: 96,
        h: 320,
        border: '#1e4c36',
      }),
      '#f2f2ee',
    ),
    airinFascia: a.add(
      drawSignCanvas('#f4e8ea', '#8a243a', '居酒屋パブ あいりん', '愛鈴 24-8778', {
        w: 384,
        h: 104,
        border: '#c95c78',
      }),
      '#f4e8ea',
    ),
    inakaBanner: a.add(
      drawVerticalSignCanvas('#f2ece0', '#1d1c1a', ['清酒 白鶴', '季節料理田舎'], {
        w: 96,
        h: 320,
        serif: true,
        border: '#3d332d',
      }),
      '#f2ece0',
    ),
    superHotelSign: a.add(
      drawSignCanvas('#f2c600', '#183c7c', 'スーパーホテル佐野藤岡', '天然温泉 秀郷の湯', {
        w: 512,
        h: 144,
        border: '#183c7c',
      }),
      '#f2c600',
    ),
  };

  // Shared materials (MapSynth normal/roughness reused safely when running in browser)
  const sharedRough = tryGetSharedTexture('facade_rough.webp', 2, 2, false);
  const signMat = atlas.build({
    roughness: 0.46,
    metalness: 0.04,
    emissive: new THREE.Color('#fff5e0'),
    emissiveIntensity: 0.08,
    useEmissiveMap: true,
  });
  const materials = {
    opaque: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.05,
      ...(sharedRough ? { roughnessMap: sharedRough } : {}),
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.68,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0.45,
      emissive: new THREE.Color('#ffe1b4'),
      emissiveIntensity: 0.06,
    }),
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.25,
      metalness: 0.05,
      emissive: new THREE.Color('#ffefc4'),
      emissiveIntensity: 0.45,
    }),
    sign: signMat,
  };

  // Four district batch builders (strictly < 25 total draw calls!)
  const daishiB = new SouthBatchBuilder('SouthDaishiKanai');
  const oiwaiB = new SouthBatchBuilder('SouthOiwaiKanaya');
  const tenmyoB = new SouthBatchBuilder('SouthTenmyoBridges');
  const taishoB = new SouthBatchBuilder('SouthTaishoShiroyama');

  // =========================================================================
  // 1. 大師通り / 金井上町 (loc_fix_09_daishi_kanai.json)
  // =========================================================================
  {
    const b = daishiB;

    // 715 (+4624) 佐野ラーメン 大師庵 — moved to WEST of 観光物産会館!
    {
      const y = getHeightAt(-636.69, 502.05);
      b.push(-636.69, y, 502.05, 0);
      b.box(10.58, 3.8 + SINK, 16.67, 0, (3.8 - SINK) * 0.5, 0, '#e8e6de');
      b.geyaEave(11.1, 1.2, 0.55, 3.5, 8.34, '#3d4248', '#22201d');
      b.signQuad(6.8, 1.65, -0.6, 3.65, 8.48, s.daishianFascia);
      // Secondary bold yellow sign on WEST (-X) wall facing 有料駐車場 & t05318.jpg!
      b.signQuad(7.6, 1.55, -5.36, 3.0, 2.2, s.daishianWest, -Math.PI * 0.5);
      b.windowRow(2, 2.8, 2.1, 6.2, 1.15, 8.36, '#362e28', '#3c4d5c');
      // 3 white vending machines facing SOUTH (+Z)
      for (const vx of [1.8, 3.05, 4.3]) b.vending(vx, 8.95, '#eceee9', '#1c5ea8', 0);
      b.nobori(-4.6, 9.2, s.imofryFlag, 2.6, 0);
      b.signDouble(0.75, 2.2, -6.2, 1.6, 8.8, s.daishianPark, 0);
      b.pop();
      // Rear 2F white plaster gable (4624) with WEST mural
      const yR = getHeightAt(-638.7, 491.78);
      b.push(-638.7, yR, 491.78, 0);
      b.box(6.73, 7.1 + SINK, 6.24, 0, (7.1 - SINK) * 0.5, 0, '#ebe9e4');
      b.gableRoof(6.73, 6.24, 1.8, 7.1, 0, 0, '#3d4248', 0.48, false, '#ebe9e4');
      b.signQuad(4.8, 1.4, -3.44, 5.2, 0, s.daishianWest, -Math.PI * 0.5);
      b.pop();
      // Red cylindrical postbox at exact OSM node 6818694612 (-625.30, 509.01)
      b.push(-625.3, getHeightAt(-625.3, 509.01), 509.01, 0);
      b.postbox(0, 0);
      b.pop();
    }

    // 815 伝統和風2F黒瓦住宅 (物産会館東隣 — 大師庵看板を完全撤去)
    {
      const y = getHeightAt(-590.29, 502.44);
      b.push(-590.29, y, 502.44, 0);
      b.box(10.47, 6.9 + SINK, 17.38, 0, (6.9 - SINK) * 0.5, 0, '#ded8cd');
      b.box(10.55, 1.8, 17.46, 0, 0.9, 0, '#4a3d32');
      b.gableRoof(10.47, 17.38, 2.2, 6.9, 0, 0, '#3b3f44', 0.55, true, '#ded8cd');
      b.windowRow(2, 2.2, 1.35, 6.8, 5.05, 8.72, '#342c24', '#384652');
      b.box(10.6, 1.05, 0.25, 0, 0.52, 9.25, '#8c8d8a'); // low concrete block fence
      b.pop();
    }

    // 2397 (+4504) 麺家 らっかせい（旧店舗・L=1 crisp white flat-roof box）
    {
      const y = getHeightAt(-580.33, 499.95);
      b.push(-580.33, y, 499.95, 0);
      b.box(7.7, 3.8 + SINK, 12.83, 0, (3.8 - SINK) * 0.5, 0, '#f0eee8');
      b.box(7.9, 0.35, 13.03, 0, 3.95, 0, '#4a4b4d');
      b.box(7.8, 0.22, 1.2, 0, 2.85, 6.95, '#343638');
      b.signDouble(3.8, 0.85, 0, 2.25, 6.65, s.rakkaseiNoren, 0);
      b.box(2.2, 1.65, 0.14, -1.8, 1.4, 6.45, '#324250', 'glass');
      // Small front patio pad (4504)
      b.box(6.0, 0.16, 5.6, 0, 0.08, 9.2, '#b8b6b0');
      b.pop();
    }

    // 1675 青瓦屋根2F住宅（観音寺北向かい）
    {
      const y = getHeightAt(-565.66, 500.28);
      b.push(-565.66, y, 500.28, 0);
      b.box(10.23, 6.6 + SINK, 12.23, 0, (6.6 - SINK) * 0.5, 0, '#dfd9cc');
      b.gableRoof(10.23, 12.23, 2.1, 6.6, 0, 0, '#1d5a8a', 0.52, true, '#dfd9cc');
      b.windowRow(2, 2.0, 1.3, 6.2, 4.9, 6.14, '#36322d', '#384652');
      b.pop();
    }

    // 535 佐野名物 いもフライ（金井通り — rebound from 715）
    {
      const y = getHeightAt(-518.76, 507.37);
      b.push(-518.76, y, 507.37, 0);
      b.box(14.0, 6.8 + SINK, 12.5, 0, (6.8 - SINK) * 0.5, 0, '#e6e2d8');
      b.box(14.1, 3.2, 12.6, 0, 1.6, 0, '#7f735d');
      b.gableRoof(14.0, 12.5, 2.2, 6.8, 0, 0, '#44484e', 0.5, true, '#e6e2d8');
      b.geyaEave(14.4, 1.25, 0.55, 3.55, 6.28, '#1d5a8a', '#164266');
      b.signQuad(7.4, 1.38, -1.2, 3.65, 6.45, s.imofryBanner);
      b.vending(4.8, 6.85, '#e8ece8', '#1d6db0', 0);
      b.nobori(-5.6, 7.1, s.imofryFlag, 2.5, 0);
      b.nobori(3.2, 7.1, s.imofryFlag, 2.5, 0);
      b.pop();
    }

    // 1852 メンズショップ チャンピオン
    {
      const y = getHeightAt(-501.33, 510.6);
      b.push(-501.33, y, 510.6, 0);
      b.box(8.9, 6.9 + SINK, 12.59, 0, (6.9 - SINK) * 0.5, 0, '#d8be74');
      b.geyaEave(9.2, 1.15, 0.48, 3.45, 6.32, '#5e6268', '#3e4246');
      b.windowRow(2, 2.1, 1.3, 5.6, 5.05, 6.34, '#383632', '#384652');
      b.box(0.2, 3.4, 0.88, -3.6, 4.9, 7.05, '#f4f2ec');
      b.signDouble(0.84, 3.3, -3.6, 4.9, 7.05, s.championBlade, Math.PI * 0.5, 0.11);
      b.pop();
    }

    // 619 鶴里青竹打ちラーメン 造元直売 あおやま (facing NORTH -Z)
    {
      const y = getHeightAt(-496.83, 533.99);
      b.push(-496.83, y, 533.99, Math.PI);
      b.box(16.2, 6.8 + SINK, 10.6, 0, (6.8 - SINK) * 0.5, 0, '#dedad0');
      b.gableRoof(16.2, 10.6, 2.1, 6.8, 0, 0, '#7a5b4a', 0.52, true, '#dedad0');
      b.signQuad(8.6, 1.35, 0, 3.7, 5.38, s.aoyamaFascia);
      b.windowRow(3, 2.4, 2.0, 10.8, 1.2, 5.34, '#36322d', '#364654');
      b.vending(6.2, 5.9, '#eceee9', '#1c5ea8', 0);
      b.pop();
    }

    // 2043 中華そば ほりこし (relocated south on narrow N-S lane, facing WEST -X!)
    {
      const y = getHeightAt(-501.54, 544.26);
      b.push(-501.54, y, 544.26, -Math.PI * 0.5);
      b.box(11.4, 6.6 + SINK, 10.4, 0, (6.6 - SINK) * 0.5, 0, '#e4e0d8');
      b.gableRoof(11.4, 10.4, 2.0, 6.6, 0, 0, '#44484d', 0.48, true, '#e4e0d8');
      b.box(7.2, 0.92, 1.45, 0, 2.95, 5.92, '#b82820', 'opaque', 0.25);
      b.signQuad(6.8, 1.15, 0, 3.0, 6.62, s.horikoshiAwning);
      b.windowRow(2, 2.1, 1.9, 5.4, 1.15, 5.24, '#342c24', '#384652');
      b.pop();
    }

    // 425 観音寺 (facing NORTH -Z, 阿弥陀如来坐像 + 6 Jizo statues + 七福神 flags)
    {
      const y = getHeightAt(-562.63, 549.53);
      b.push(-562.63, y, 549.53, Math.PI);
      b.box(13.2, 4.8 + SINK, 10.5, 0, (4.8 - SINK) * 0.5, -1.5, '#e9e6de');
      b.gableRoof(14.0, 11.4, 3.2, 4.8, 0, -1.5, '#42464a', 0.88, true, '#dfd9cc');
      // Low white-plaster wall & granite gatepost
      b.box(15.6, 1.35, 0.42, 0, 0.68, 9.8, '#e8e5dd');
      b.box(15.9, 0.26, 0.68, 0, 1.46, 9.8, '#42464a');
      b.box(0.56, 2.1, 0.56, -2.8, 1.05, 10.1, '#d4d5ce');
      b.signQuad(0.48, 1.35, -2.8, 1.12, 10.42, s.kannonjiPost);
      // Row of 6 small stone Jizo statues
      for (let i = 0; i < 6; i++) {
        const jx = 1.6 + i * 0.95;
        b.box(0.46, 0.36, 0.46, jx, 0.18, 7.6, '#90928d');
        b.cyl(0.14, 0.18, 0.62, 7, jx, 0.67, 7.6, '#9e9f9a');
        b.sphere(0.12, 7, 6, jx, 1.06, 7.6, '#9e9f9a');
      }
      b.nobori(-4.8, 8.8, s.shichifukuFlag, 2.6, 0);
      b.nobori(4.8, 8.8, s.shichifukuFlag, 2.6, 0);
      // Bronze seated Amida Buddha under wooden shelter
      b.cyl(1.3, 1.45, 1.0, 8, -3.5, 0.5, 6.2, '#8c8e8a');
      b.sphere(0.84, 10, 8, -3.5, 1.85, 6.2, '#4a645a', 'metal', 1.12, 0.88, 0.94);
      b.sphere(0.38, 8, 8, -3.5, 2.68, 6.2, '#4e685e', 'metal');
      b.box(3.6, 0.22, 3.2, -3.5, 3.55, 6.2, '#42464a');
      b.pop();
    }

    // 1898 青竹打ち さのラーメン 秀吉
    {
      const y = getHeightAt(-390.87, 514.04);
      b.push(-390.87, y, 514.04, 0);
      b.box(8.54, 3.8 + SINK, 12.83, 0, (3.8 - SINK) * 0.5, 0, '#4a382c');
      b.gableRoof(8.54, 12.83, 1.8, 3.8, 0, 0, '#3c4044', 0.5, true, '#4a382c');
      b.box(0.18, 2.8, 0.85, -3.2, 3.6, 6.95, '#b82420');
      b.signDouble(0.8, 2.7, -3.2, 3.6, 6.95, s.hideyoshiBlade, Math.PI * 0.5, 0.1);
      b.pop();
    }
  }

  // =========================================================================
  // 2. 大祝町 / 金屋仲町 (loc_fix_10_oiwai_kanaya.json)
  // =========================================================================
  {
    const b = oiwaiB;

    // 396 (+4892) カトリック佐野教会（大祝町2393 — distinct from 466 日本キリスト教団!）
    {
      const y = getHeightAt(-190.95, 612.59);
      b.push(-190.95, y, 612.59, Math.PI);
      // Cross-shaped nave + transept with pale cream stucco walls
      b.box(10.6, 7.6 + SINK, 16.4, 0, (7.6 - SINK) * 0.5, 0, '#e4e0d6');
      b.box(15.2, 7.2 + SINK, 6.8, 0, (7.2 - SINK) * 0.5, -1.2, '#e4e0d6');
      // Verdigris-green standing-seam steep pitched roofs
      b.gableRoof(10.8, 16.6, 4.6, 7.6, 0, 0, '#4d7c68', 0.6, false, '#e4e0d6');
      b.gableRoof(15.4, 7.0, 3.8, 7.2, 0, -1.2, '#4d7c68', 0.5, true, '#e4e0d6');
      // Tall square tower & verdigris spire (~19.5m peak visible from t05208.jpg!)
      b.box(3.4, 12.2 + SINK, 3.4, 0, (12.2 - SINK) * 0.5, 6.8, '#e4e0d6');
      b.box(3.7, 0.3, 3.7, 0, 12.2, 6.8, '#f0eee8');
      b.cone(2.45, 5.4, 8, 0, 15.05, 6.8, '#4d7c68');
      // Gleaming cross finial
      b.box(0.18, 2.1, 0.18, 0, 18.6, 6.8, '#f6f4ee', 'metal');
      b.box(1.15, 0.18, 0.18, 0, 19.0, 6.8, '#f6f4ee', 'metal');
      // Lancet windows along sides & north entrance canopy (4892)
      b.windowRow(3, 1.1, 2.6, 6.4, 3.8, 8.24, '#e8e4da', '#3c5264');
      b.box(7.5, 0.25, 3.6, 0, 2.95, 10.2, '#4d7c68');
      b.signQuad(3.6, 0.92, 0, 3.75, 10.95, s.catholicSign);
      b.pop();
    }

    // 826 小林商店（家具・冷）— swapped from 1293, facing WEST (-X) onto 大祝町通り!
    {
      const y = getHeightAt(-351.53, 566.51);
      b.push(-351.53, y, 566.51, -Math.PI * 0.5);
      b.box(8.9, 6.8 + SINK, 18.0, 0, (6.8 - SINK) * 0.5, 0, '#dad8d2');
      b.box(9.1, 0.35, 18.2, 0, 6.9, 0, '#6c6d6a');
      // Deep recessed 1F glass bay & raised dark-blue signage
      b.box(7.6, 2.5, 0.18, 0, 1.3, 8.55, '#344654', 'glass');
      b.box(8.9, 0.85, 0.95, 0, 3.0, 8.95, '#c8c6c0');
      b.signQuad(7.8, 1.25, 0, 4.15, 9.08, s.kobayashiFascia);
      b.windowRow(2, 2.2, 1.3, 5.8, 5.45, 9.04, '#3a3c3f', '#384652');
      // Adjacent blue/white 大師駐車場 無料No12 pylon on NW lot
      b.cyl(0.08, 0.1, 4.2, 6, 6.2, 2.1, 8.6, '#d8dad8', 'metal');
      b.signDouble(1.05, 3.1, 6.2, 2.8, 8.6, s.daishiP12, 0, 0.08);
      b.pop();
    }

    // 608 レトロ和家 なごみや — dual corner facade: S (+Z) enamel signs, E (+X) namako-kabe gable!
    {
      const y = getHeightAt(-385.44, 632.15);
      b.push(-385.44, y, 632.15, 0);
      b.box(19.2, 6.9 + SINK, 10.8, 0, (6.9 - SINK) * 0.5, 0, '#ebe8e0');
      b.gableRoof(19.2, 10.8, 2.4, 6.9, 0, 0, '#3b4045', 0.58, true, '#ebe8e0');
      // SOUTH (+Z) primary vintage storefront
      b.box(19.3, 2.9, 0.25, 0, 1.45, 5.4, '#382a20');
      b.geyaEave(19.5, 1.15, 0.55, 3.45, 5.42, '#3b4045', '#261e18');
      b.signQuad(5.2, 1.25, 4.8, 4.35, 5.5, s.nagomiyaSign);
      b.signQuad(10.8, 2.25, -2.2, 1.95, 5.56, s.enamelCollage);
      // EAST (+X) namako-kabe gable facing 大祝町通り
      b.signQuad(10.6, 2.4, 9.66, 1.2, 0, s.namakoKabe, Math.PI * 0.5);
      // Corner props: blooming pink plum tree + classic red postbox!
      b.cyl(0.14, 0.19, 2.2, 7, 10.8, 1.1, 6.2, '#4a3628');
      b.sphere(1.55, 9, 7, 10.8, 2.9, 6.2, '#e89ab2', 'opaque', 1.15, 0.85, 1.1);
      b.postbox(11.6, 4.2);
      b.pop();
    }

    // 2494 さのらーめん しんざん (facing EAST +X)
    {
      const y = getHeightAt(-382.07, 687.12);
      b.push(-382.07, y, 687.12, Math.PI * 0.5);
      b.box(9.3, 6.8 + SINK, 11.0, 0, (6.8 - SINK) * 0.5, 0, '#d8cec0');
      b.box(9.4, 3.0, 11.1, 0, 1.5, 0, '#362d26');
      b.gableRoof(9.3, 11.0, 2.1, 6.8, 0, 0, '#363b40', 0.52, true, '#d8cec0');
      b.geyaEave(9.6, 1.1, 0.52, 3.35, 5.52, '#363b40', '#241e1a');
      b.signQuad(5.8, 1.2, 0, 3.85, 5.62, s.shinzanSign);
      b.windowRow(2, 2.4, 1.9, 6.2, 1.15, 5.56, '#2a221c', '#364654');
      b.pop();
    }

    // 2176 メガネのシマダ, 3329 白漆喰蔵, 3122 SHARP電器店 (t05204..t05206)
    {
      // 2176 メガネのシマダ
      const y1 = getHeightAt(-381.52, 660.47);
      b.push(-381.52, y1, 660.47, Math.PI * 0.5);
      b.box(8.1, 6.9 + SINK, 13.4, 0, (6.9 - SINK) * 0.5, 0, '#eeede8');
      b.box(8.3, 0.35, 13.6, 0, 7.0, 0, '#5a4e46');
      b.box(8.2, 0.72, 1.1, 0, 2.9, 7.2, '#6c4832');
      b.box(0.2, 3.4, 0.92, 3.4, 4.8, 7.4, '#f4f4f0');
      b.signDouble(0.88, 3.3, 3.4, 4.8, 7.4, s.shimadaBlade, Math.PI * 0.5, 0.11);
      b.pop();
      // 3329 白漆喰蔵
      const y2 = getHeightAt(-381.5, 671.7);
      b.push(-381.5, y2, 671.7, Math.PI * 0.5);
      b.box(6.8, 6.9 + SINK, 12.8, 0, (6.9 - SINK) * 0.5, 0, '#f0eee8');
      b.gableRoof(6.8, 12.8, 2.2, 6.9, 0, 0, '#3c4146', 0.5, false, '#f0eee8');
      b.box(1.4, 1.4, 0.24, 0, 5.1, 6.45, '#2b2d30');
      b.box(3.2, 2.4, 0.18, 0, 1.25, 6.42, '#5a5c5e', 'metal');
      b.pop();
      // 3122 SHARP電器店
      const y3 = getHeightAt(-382.09, 678.02);
      b.push(-382.09, y3, 678.02, Math.PI * 0.5);
      b.box(6.9, 6.8 + SINK, 12.2, 0, (6.8 - SINK) * 0.5, 0, '#eaebe8');
      b.signQuad(4.8, 1.25, 0, 3.65, 6.18, s.sharpFascia);
      b.windowRow(2, 2.2, 1.9, 5.2, 1.15, 6.14, '#343638', '#364654');
      b.pop();
    }

    // 757 茶・セトモノ 川村園 & 3193 SE角 タイル2F（緑庇）
    {
      const yK = getHeightAt(-394.55, 808.73);
      b.push(-394.55, yK, 808.73, Math.PI * 0.5);
      b.box(11.2, 6.9 + SINK, 15.5, 0, (6.9 - SINK) * 0.5, 0, '#e8e4dc');
      b.box(11.6, 1.4, 1.5, 0, 3.55, 8.2, '#a8412f', 'opaque', 0.28);
      b.signDouble(0.88, 3.4, 4.4, 4.8, 8.4, s.kawamuraBlade, Math.PI * 0.5, 0.1);
      b.signDouble(0.66, 2.2, -4.6, 2.2, 8.4, s.tabacoBlade, Math.PI * 0.5, 0.08);
      b.vending(3.2, 8.3, '#eceee9', '#c82420', 0);
      b.pop();

      const ySE = getHeightAt(-361.01, 653.66);
      b.push(-361.01, ySE, 653.66, -Math.PI * 0.5);
      b.box(9.6, 6.9 + SINK, 8.2, 0, (6.9 - SINK) * 0.5, 0, '#dfe0dd');
      b.gableRoof(9.6, 8.2, 1.8, 6.9, 0, 0, '#7f3c32', 0.4, true, '#dfe0dd');
      b.box(9.6, 0.85, 1.25, 0, 2.95, 4.65, '#536f3e', 'opaque', 0.25);
      b.pop();
    }

    // 宝龍寺 granite gate pillars at z=733.6 approach off 大祝町通り
    {
      const yG = getHeightAt(-355.0, 735.0);
      b.push(-355.0, yG, 735.0, -Math.PI * 0.5);
      b.box(0.62, 2.6, 0.62, -2.6, 1.3, 0, '#d8d6ce');
      b.box(0.62, 2.6, 0.62, 2.6, 1.3, 0, '#d8d6ce');
      b.signQuad(0.52, 1.65, -2.6, 1.35, 0.33, s.horyujiPostL);
      b.signQuad(0.52, 1.65, 2.6, 1.35, 0.33, s.horyujiPostR);
      b.pop();
    }

    // Roadside 秀吉 directional pole sign & 大祝町通り signature twin-globe streetlights
    b.push(-372.5, getHeightAt(-372.5, 558.0), 558.0, 0);
    b.cyl(0.08, 0.1, 4.0, 6, 0, 2.0, 0, '#5a5e62', 'metal');
    b.signDouble(0.86, 2.4, 0, 3.0, 0, s.hideyoshiBlade, Math.PI * 0.5, 0.08);
    b.pop();

    const lampCoords = [
      [-364.0, 565],
      [-376.0, 595],
      [-364.0, 625],
      [-376.0, 665],
      [-364.0, 705],
      [-376.0, 760],
      [-340.0, 529],
      [-305.0, 530],
      [-270.0, 531],
    ];
    for (const [lx, lz] of lampCoords) {
      b.push(lx, getHeightAt(lx, lz), lz, 0);
      b.twinGlobeLamp(0, 0);
      b.pop();
    }
  }

  // =========================================================================
  // 3. 天明町・中橋・天明大橋 (loc_fix_11_tenmyo.json)
  // =========================================================================
  {
    const b = tenmyoB;

    // --- CRITICAL: 日限地蔵尊 on WEST side facing EAST (+X) immediately north of 4325! ---
    {
      const y = getHeightAt(-746.0, 482.5);
      b.push(-746.0, y, 482.5, Math.PI * 0.5); // local +Z -> EAST (+X)!
      b.box(9.1, 4.8 + SINK, 7.0, 0, (4.8 - SINK) * 0.5, 0, '#eceae3');
      b.gableRoof(9.1, 7.0, 2.4, 4.8, 0, 0, '#3a3f44', 0.65, true, '#eceae3');
      b.signQuad(3.4, 1.15, 0, 5.2, 3.65, s.higiriPlaque);
      b.geyaEave(6.8, 1.35, 0.68, 3.6, 3.52, '#3a3f44', '#26201c');
      for (const px of [-2.8, 0, 2.8]) {
        b.box(0.24, 3.05, 0.24, px, 1.52, 4.55, '#7a2c24');
      }
      // White shutter garage wing just north (-X in local +X facing frame -> -x is north!)
      b.box(3.4, 2.75, 0.16, -6.2, 1.38, 3.55, '#e2e4e6', 'metal');
      // White plastered 築地塀 wall stretching north + 7 bright-red 奉納 日限地蔵尊 nobori flags
      b.box(11.5, 1.55, 0.36, -11.4, 0.78, 3.9, '#e8e5dd');
      b.box(11.7, 0.26, 0.56, -11.4, 1.66, 3.9, '#3a3f44');
      for (let i = 0; i < 7; i++) {
        b.nobori(-6.5 - i * 1.65, 4.75, s.higiriFlag, 2.8, 0);
      }
      // Pruned black pine behind wall
      b.cyl(0.18, 0.22, 2.8, 7, -11.8, 1.4, 2.2, '#4a382b');
      b.sphere(1.8, 8, 7, -11.8, 3.4, 2.2, '#2d4c2c', 'opaque', 1.25, 0.75, 1.1);
      b.pop();
    }

    // 244 天明山 根本院 涅槃寺（時宗, facing SOUTH +Z onto 金井通り）
    {
      const y = getHeightAt(-754.85, 484.87);
      b.push(-754.85, y, 484.87, 0);
      b.box(20.0, 5.2 + SINK, 13.5, 0, (5.2 - SINK) * 0.5, 0, '#e6e2d8');
      b.gableRoof(20.0, 13.5, 3.6, 5.2, 0, 0, '#363b40', 0.9, true, '#e6e2d8');
      // Curved 唐破風 entrance porch + offering box
      b.box(5.4, 0.65, 3.2, 0, 4.1, 7.6, '#363b40');
      b.box(0.28, 3.8, 0.28, -2.2, 1.9, 8.8, '#5a4432');
      b.box(0.28, 3.8, 0.28, 2.2, 1.9, 8.8, '#5a4432');
      b.box(1.8, 0.95, 0.95, 0, 0.48, 7.8, '#6a4d32');
      // White plastered 築地塀 wall along 金井通り + granite gateposts
      b.box(12.0, 1.5, 0.42, -13.0, 0.75, 16.5, '#e8e5dd');
      b.box(12.2, 0.28, 0.64, -13.0, 1.62, 16.5, '#3a3f44');
      b.box(0.58, 2.6, 0.58, -2.6, 1.3, 16.5, '#d6d4cc');
      b.box(0.58, 2.6, 0.58, 2.6, 1.3, 16.5, '#d6d4cc');
      b.signQuad(0.48, 1.6, -2.6, 1.35, 16.82, s.nehanjiPostL);
      b.signQuad(0.48, 1.6, 2.6, 1.35, 16.82, s.nehanjiPostR);
      // Bronze standing statue of 宗祖 一遍上人像 west of gate
      b.bronzeStatue(-6.8, 0, 15.2);
      b.pop();
    }

    // 4325 涅槃寺角 白ガレージボックス
    {
      const y = getHeightAt(-746.37, 490.88);
      b.push(-746.37, y, 490.88, 0);
      b.box(5.77, 3.4 + SINK, 7.2, 0, (3.4 - SINK) * 0.5, 0, '#eceee9');
      b.box(4.8, 2.4, 0.16, 0, 1.2, 3.55, '#2b2e33');
      b.twinGlobeLamp(2.8, 3.9, '#5a6066');
      b.pop();
    }

    // 3348 de-heroed back to ordinary east-side 2F residential house!
    {
      const y = getHeightAt(-729.67, 452.45);
      b.push(-729.67, y, 452.45, -Math.PI * 0.5);
      b.box(11.2, 6.6 + SINK, 7.4, 0, (6.6 - SINK) * 0.5, 0, '#dfd9cc');
      b.gableRoof(11.2, 7.4, 1.8, 6.6, 0, 0, '#525658', 0.45, true, '#dfd9cc');
      b.windowRow(2, 1.8, 1.25, 6.4, 4.9, 3.74, '#36322e', '#384652');
      b.pop();
    }

    // 1172 (+4704 suppressed) 青竹手打ち佐野ラーメンの店 ラー (Ra) + 3D さのまる statue!
    {
      const y = getHeightAt(-756.5, 454.2);
      b.push(-756.5, y, 454.2, Math.PI * 0.5); // facing EAST (+X) onto striped parking apron
      b.box(10.2, 3.6 + SINK, 8.6, 0, (3.6 - SINK) * 0.5, 0, '#c9c2a6');
      // Projecting brown translucent polycarbonate canopy (replaces suppressed 4704)
      b.box(10.8, 0.18, 3.4, 0, 3.15, 5.7, '#54473a', 'opaque', 0.2);
      // Twin giant bright-yellow red-bordered roof signs!
      b.signDouble(5.0, 1.95, -2.55, 4.65, 3.3, s.raSignL, 0, 0.08);
      b.signDouble(5.0, 1.95, 2.55, 4.65, 3.3, s.raSignR, 0, 0.08);
      b.signDouble(3.2, 0.88, -0.4, 2.25, 4.5, s.raNoren, 0, 0.04);
      // 3D さのまる mascot statue on bench platform under canopy!
      b.sanomaruStatue(-3.2, 0, 5.85);
      // White vending machine at SE corner & flags
      b.vending(4.4, 5.9, '#eceee9', '#c82824', 0);
      b.nobori(4.9, 7.6, s.imofryFlag, 2.5, 0);
      // Rear 2F cream hipped house backing Ra
      b.box(8.0, 6.4 + SINK, 6.4, 0, (6.4 - SINK) * 0.5, -5.8, '#cec495');
      b.gableRoof(8.0, 6.4, 1.8, 6.4, 0, -5.8, '#3d4248', 0.45, true, '#cec495');
      b.pop();
    }

    // 1835 十三屋（菓道一筋百余年 — separate South & East fascia textures!）
    {
      const y = getHeightAt(-745.11, 385.05);
      b.push(-745.11, y, 385.05, 0);
      b.box(9.5, 7.2 + SINK, 12.5, 0, (7.2 - SINK) * 0.5, 0, '#4a3b30');
      b.gableRoof(9.5, 12.5, 2.15, 7.2, 0, 0, '#3c4044', 0.6, true, '#3e3228');
      b.windowRow(2, 2.6, 1.3, 6.0, 5.4, 6.3, '#2d241e', '#364048');
      // L-shaped cream fascia with distinct South vs East artwork
      b.box(10.6, 1.65, 0.65, 0.35, 3.65, 6.72, '#ede8dc');
      b.box(0.65, 1.65, 13.0, 5.22, 3.65, 0.2, '#ede8dc');
      b.signQuad(10.0, 1.45, 0.35, 3.65, 7.08, s.jusanyaSouth);
      b.signQuad(10.4, 1.45, 5.58, 3.65, 0.2, s.jusanyaEast, Math.PI * 0.5);
      b.box(8.2, 2.6, 0.14, 0, 1.32, 6.32, '#36424a', 'glass');
      b.nobori(5.6, 6.9, s.jusanyaFlag, 2.4, 0);
      // Curved corner white guardrail hint
      b.box(6.2, 0.1, 0.1, 1.2, 0.88, 7.6, '#f0f2f4', 'metal');
      b.box(0.1, 0.1, 4.8, 6.1, 0.88, 4.8, '#f0f2f4', 'metal');
      b.pop();
    }

    // 3453 総合食品 うおたけ・たけしの餃子と唐揚 (facing NORTH -Z)
    {
      const y = getHeightAt(-780.13, 405.05);
      b.push(-780.13, y, 405.05, Math.PI);
      b.box(9.0, 3.9 + SINK, 8.0, 0, (3.9 - SINK) * 0.5, 0, '#f0eee8');
      b.gableRoof(9.0, 8.0, 1.75, 3.9, 0, 0, '#3e4246', 0.45, true, '#e8e6e0');
      b.signQuad(5.2, 1.3, -1.6, 3.35, 4.08, s.uotakeFascia);
      b.signQuad(3.2, 1.3, 2.7, 3.35, 4.08, s.takeshiFascia);
      // Blue-and-white striped fabric awning over east storefront
      b.box(5.0, 0.14, 1.35, -1.6, 2.52, 4.65, '#1c60a8', 'opaque', 0.25);
      b.signQuad(5.0, 0.72, -1.6, 2.38, 5.25, s.blueStripeAwning);
      b.postbox(4.8, 4.6);
      b.pop();
    }

    // 722 株式会社第二須藤 (+5558 suppressed) — 3F sky-blue steel warehouse
    {
      const y = getHeightAt(-712.72, 380.82);
      b.push(-712.72, y, 380.82, 0);
      b.box(13.0, 10.3 + SINK, 17.8, 0, (10.3 - SINK) * 0.5, 0, '#87b6df');
      b.box(13.2, 0.35, 18.0, 0, 10.4, 0, '#5c7c98');
      b.box(9.2, 4.1, 0.24, 0, 2.05, 8.85, '#1e242c'); // dark open garage bay
      b.signQuad(7.6, 1.45, 0, 5.55, 8.98, s.sudoFascia);
      b.windowRow(3, 2.2, 1.35, 9.6, 8.15, 8.96, '#364656', '#3a5064');
      b.pop();
    }

    // 1456 天明町交差点南東角 さのラーメン (dark-brown horizontal clapboard)
    {
      const y = getHeightAt(-727.48, 523.7);
      b.push(-727.48, y, 523.7, Math.PI);
      b.box(10.8, 6.8 + SINK, 12.3, 0, (6.8 - SINK) * 0.5, 0, '#4c382c');
      b.gableRoof(10.8, 12.3, 2.1, 6.8, 0, 0, '#3c4044', 0.5, true, '#4c382c');
      b.signQuad(8.2, 1.15, 0, 3.65, 6.24, s.tenmyoSeRamen);
      b.signQuad(7.6, 1.15, 5.48, 3.65, 0, s.tenmyoSeRamen, Math.PI * 0.5);
      b.pop();
    }

    // --- 中橋 (Nakahashi Bridge): sky-blue steel truss pedestrian side-bridge on SOUTH + concrete parapet NORTH ---
    {
      const x1 = -786.55,
        z1 = 394.83,
        x2 = -838.03,
        z2 = 392.79;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const span = Math.hypot(x2 - x1, z2 - z1);
      const yaw = Math.atan2(-(z2 - z1), x2 - x1);
      const by = Math.max(getHeightAt(x1, z1), getHeightAt(x2, z2));
      b.push(mx, by, mz, yaw);
      // North low weathered concrete parapet
      b.box(span, 1.05, 0.36, 0, 0.52, -3.9, '#b8b6b0');
      // South sky-blue steel truss pedestrian side-bridge (#3e8bc0)
      const trussZ = 4.4;
      b.box(span, 0.24, 1.85, 0, 0.08, trussZ, '#90969a');
      b.box(span, 0.22, 0.24, 0, 2.35, trussZ + 0.85, '#3e8bc0', 'metal');
      b.box(span, 0.22, 0.24, 0, 0.25, trussZ + 0.85, '#3e8bc0', 'metal');
      const bays = 8;
      const bayLen = span / bays;
      for (let i = 0; i <= bays; i++) {
        const bx = -span * 0.5 + i * bayLen;
        b.box(0.2, 2.15, 0.2, bx, 1.3, trussZ + 0.85, '#3e8bc0', 'metal');
        if (i < bays) {
          const diagLen = Math.hypot(bayLen, 2.1);
          const ang = Math.atan2(2.1, bayLen) * (i % 2 === 0 ? 1 : -1);
          b.box(diagLen, 0.14, 0.14, bx + bayLen * 0.5, 1.3, trussZ + 0.85, '#3e8bc0', 'metal', 0, 0, ang);
        }
      }
      // Concrete bridge piers & abutment nameplate posts reading '中橋'
      for (const px of [-span * 0.24, span * 0.24]) {
        b.box(1.4, 5.2, 8.8, px, -2.7, 0.2, '#888a86');
      }
      for (const ex of [-span * 0.5 + 0.8, span * 0.5 - 0.8]) {
        b.box(0.55, 1.45, 0.55, ex, 0.72, -4.0, '#c8c6be');
        b.signDouble(0.88, 0.38, ex, 1.05, -4.32, s.bridgeNakahashi, 0, 0.04);
      }
      b.pop();
    }

    // --- 天明大橋 (Tenmei Ohashi Bridge): bronze-green picket railings, 行灯 lamps, koi mural plaque ---
    {
      const x1 = -796.65,
        z1 = 512.7,
        x2 = -847.53,
        z2 = 524.45;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const span = Math.hypot(x2 - x1, z2 - z1);
      const yaw = Math.atan2(-(z2 - z1), x2 - x1);
      const by = Math.max(getHeightAt(x1, z1), getHeightAt(x2, z2));
      b.push(mx, by, mz, yaw);
      // Dark bronze-green steel picket balustrades both sides
      for (const side of [-1, 1]) {
        const rz = side * 5.65;
        b.box(span, 0.14, 0.18, 0, 1.15, rz, '#2b4036', 'metal');
        b.box(span, 0.16, 0.24, 0, 0.22, rz, '#90928c');
        for (let px = -span * 0.5 + 1.2; px < span * 0.5 - 0.6; px += 2.1) {
          b.box(0.08, 0.92, 0.08, px, 0.68, rz, '#2b4036', 'metal');
        }
        // Traditional Japanese 行灯型 lantern lamp posts
        for (const lx of [-span * 0.32, 0, span * 0.32]) {
          b.cyl(0.09, 0.12, 3.8, 7, lx, 1.9, rz, '#2b4036', 'metal');
          b.box(0.46, 0.58, 0.46, lx, 4.05, rz, '#ffefc8', 'glow');
          b.cone(0.42, 0.28, 4, lx, 4.46, rz, '#24362e', 'metal', Math.PI * 0.25);
        }
      }
      // Midspan upstream (north) koi mural plaque
      b.box(3.8, 1.6, 0.22, 0, 1.0, -5.85, '#3a4e58');
      b.signQuad(3.5, 1.42, 0, 1.0, -6.0, s.koiMural, Math.PI);
      // Piers & concrete abutment nameplates reading '天明大橋'
      for (const px of [-span * 0.25, span * 0.25]) {
        b.box(1.8, 5.8, 11.4, px, -3.0, 0, '#888a86');
      }
      for (const ex of [-span * 0.5 + 0.9, span * 0.5 - 0.9]) {
        b.box(0.68, 1.6, 0.68, ex, 0.8, -5.75, '#c8c6be');
        b.signDouble(1.12, 0.4, ex, 1.15, -6.12, s.bridgeTenmei, 0, 0.04);
      }
      b.pop();
    }
  }

  // =========================================================================
  // 4. 大正通り / 二条通り / 相生町 (loc_fix_12_taisho_shiroyama.json)
  // =========================================================================
  {
    const b = taishoB;

    // 422 さしみ定食 小暮食堂 (+ east bay こぐれ鮮魚店) — swapped from 1738, WEST & NORTH faces!
    {
      const y = getHeightAt(82.74, 34.02);
      b.push(82.74, y, 34.02, 0);
      b.box(14.32, 6.8 + SINK, 14.75, 0, (6.8 - SINK) * 0.5, 0, '#d0cdc6');
      b.box(14.5, 0.35, 14.9, 0, 6.9, 0, '#727578');
      // WEST (-X) main 小暮食堂 sign & vending machine facing station plaza
      b.signQuad(6.8, 1.8, -7.24, 4.4, -2.0, s.kogureWest, -Math.PI * 0.5);
      b.signDouble(3.4, 0.88, -7.32, 2.25, 2.8, s.kogureNoren, -Math.PI * 0.5, 0.04);
      b.vending(-7.7, -4.6, '#eceee9', '#1c5ea8', -Math.PI * 0.5);
      // NORTH (-Z) east bay こぐれ鮮魚店 blue-white striped awning
      b.box(6.2, 0.16, 1.25, 3.6, 2.65, -7.95, '#2d5f94', 'opaque', -0.24);
      b.signQuad(6.2, 0.72, 3.6, 2.48, -8.52, s.blueStripeAwning, Math.PI);
      b.signQuad(4.8, 1.0, 3.6, 3.6, -7.45, s.kogureFish, Math.PI);
      b.pop();
    }

    // 1738 ゆう美容室 (double-tier cobalt-blue glazed tile mansard eaves, facing NORTH -Z)
    {
      const y = getHeightAt(94.05, 33.38);
      b.push(94.05, y, 33.38, Math.PI);
      b.box(7.94, 6.8 + SINK, 15.11, 0, (6.8 - SINK) * 0.5, 0, '#e6e2da');
      b.box(8.3, 0.95, 1.1, 0, 6.6, 7.95, '#1c4868', 'opaque', 0.25);
      b.box(8.3, 0.85, 1.0, 0, 3.2, 7.95, '#1c4868', 'opaque', 0.25);
      b.signQuad(3.8, 0.95, 0, 3.9, 8.2, s.yuBeauty);
      b.windowRow(2, 1.5, 2.0, 4.8, 1.35, 7.62, '#5a4430', '#384652');
      b.pop();
    }

    // 532 安西食料品店 ＋ 珈琲専門店 ラ・ネージュ (SOUTH side facing NORTH -Z!)
    {
      const y = getHeightAt(112.0, 33.43);
      b.push(112.0, y, 33.43, Math.PI);
      b.box(13.95, 7.0 + SINK, 16.43, 0, (7.0 - SINK) * 0.5, 0, '#c8c6c0');
      // West half (in local +X facing NORTH: right = west!) 安西食料品店
      b.box(8.0, 1.35, 0.28, 2.9, 3.55, 8.32, '#9e7c58');
      b.signQuad(7.8, 1.3, 2.9, 3.55, 8.5, s.anzaiFascia);
      // East half ラ・ネージュ red-green-white striped awning & blade sign
      b.box(5.6, 0.16, 1.35, -4.1, 2.75, 8.85, '#c23828', 'opaque', 0.25);
      b.signQuad(5.5, 0.72, -4.1, 2.58, 9.45, s.laNeigeAwning);
      b.box(0.18, 3.4, 0.88, -6.5, 4.8, 9.0, '#6a4836');
      b.signDouble(0.84, 3.3, -6.5, 4.8, 9.0, s.laNeigeBlade, Math.PI * 0.5, 0.1);
      b.vending(-1.1, 8.75, '#c82824', '#f4f2ec', 0);
      b.pop();
    }

    // 1100 靴店, 1410 アマゾンカバン店, 2035 新聞販売店 (NORTH side facing SOUTH +Z)
    {
      b.push(117.69, getHeightAt(117.69, 11.83), 11.83, 0);
      b.box(9.62, 6.6 + SINK, 15.82, 0, (6.6 - SINK) * 0.5, 0, '#d8cfc2');
      b.gableRoof(9.62, 15.82, 1.8, 6.6, 0, 0, '#525558', 0.45, true, '#d8cfc2');
      b.box(9.4, 0.18, 1.4, 0, 2.75, 8.45, '#9a5c54', 'opaque', 0.26);
      b.pop();

      b.push(76.58, getHeightAt(76.58, 8.35), 8.35, 0);
      b.box(8.06, 7.0 + SINK, 16.91, 0, (7.0 - SINK) * 0.5, 0, '#dcdad3');
      b.box(0.18, 3.4, 0.88, 3.6, 4.9, 9.05, '#7a2a24');
      b.signDouble(0.84, 3.3, 3.6, 4.9, 9.05, s.amazonBlade, Math.PI * 0.5, 0.1);
      b.pop();

      b.push(82.77, getHeightAt(82.77, 9.26), 9.26, 0);
      b.box(5.06, 7.0 + SINK, 22.0, 0, (7.0 - SINK) * 0.5, 0, '#e2e0da');
      b.signDouble(0.82, 3.2, -2.1, 4.8, 11.5, s.newsBlade, Math.PI * 0.5, 0.1);
      b.pop();
    }

    // 863 創業明治十年 矢沢本店（うなぎ）+ parked yellow kei van
    {
      b.push(159.43, getHeightAt(159.43, 37.09), 37.09, Math.PI);
      b.box(9.86, 7.2 + SINK, 18.82, 0, (7.2 - SINK) * 0.5, -1.2, '#e6e2d8');
      b.gableRoof(9.86, 18.82, 2.2, 7.2, 0, -1.2, '#3c4044', 0.5, false, '#e6e2d8');
      b.box(10.0, 3.6, 4.8, 0, 1.8, 8.2, '#563f2e');
      b.signQuad(6.2, 1.25, 0, 3.65, 10.68, s.yazawaSign);
      // Yellow kei van parked in east gravel gap
      b.box(1.5, 1.65, 3.3, -6.2, 0.85, 7.6, '#e6cb28');
      b.box(1.42, 0.65, 2.1, -6.2, 1.38, 7.6, '#364a58', 'glass');
      b.pop();
    }

    // 2965 CREPE・DRINK ブローニュの森（moved 47m E from 567!）
    {
      const y = getHeightAt(170.5, 29.51);
      b.push(170.5, y, 29.51, Math.PI);
      b.box(8.42, 4.2 + SINK, 11.51, 0, (4.2 - SINK) * 0.5, 0, '#cdd7d5');
      b.box(8.6, 0.25, 11.7, 0, 4.3, 0, '#c8cbc8');
      // Broad sloped white vinyl tent skirt + massive protruding hood canopy
      b.box(8.5, 0.16, 1.4, 0, 2.75, 6.35, '#eceee9', 'opaque', 0.3);
      b.box(3.4, 1.9, 1.15, 0, 3.45, 6.45, '#eceee9');
      b.signQuad(3.3, 1.75, 0, 3.45, 7.06, s.boulogneAwning);
      b.signQuad(0.68, 2.0, 3.2, 2.2, 5.82, s.tamayaPlaque);
      b.pop();
    }

    // 620 中塚仏具店
    {
      b.push(192.83, getHeightAt(192.83, 32.9), 32.9, Math.PI);
      b.box(11.06, 7.0 + SINK, 17.63, 0, (7.0 - SINK) * 0.5, 0, '#c8ccd0');
      b.signDouble(0.84, 3.3, -4.8, 4.8, 9.4, s.nakatsukaBlade, Math.PI * 0.5, 0.1);
      b.pop();
    }

    // 1009 (KAIRIN予備校) & 3171 (てら岡不動産) intentionally omitted — owned by corridorEkimae.js (#199, #204)

    // 4030 居酒屋パブ あいりん & 3825 白鶴 田舎 / 酒処 関所 (Nijo-dori)
    {
      b.push(80.35, getHeightAt(80.35, 50.32), 50.32, -Math.PI * 0.5);
      b.box(6.24, 6.9 + SINK, 8.55, 0, (6.9 - SINK) * 0.5, 0, '#d4ccc0');
      b.signQuad(4.8, 1.05, 0, 3.3, 4.35, s.airinFascia);
      b.pop();

      b.push(115.17, getHeightAt(115.17, 90.49), 90.49, -Math.PI * 0.5);
      b.box(10.55, 6.8 + SINK, 6.26, 0, (6.8 - SINK) * 0.5, 0, '#3d332d');
      b.gableRoof(10.55, 6.26, 2.0, 6.8, 0, 0, '#8b9094', 0.5, true, '#3d332d');
      b.geyaEave(10.6, 1.0, 0.45, 3.2, 3.16, '#1d6db0', '#164e82');
      b.signDouble(0.84, 3.2, 3.4, 4.2, 3.85, s.inakaBanner, Math.PI * 0.5, 0.08);
      b.pop();
    }

    // 2900 restored to ordinary 2F shophouse + 9001 NEW 7F スーパーホテル佐野藤岡!
    {
      b.push(336.8, getHeightAt(336.8, 339.45), 339.45, Math.PI);
      b.box(8.42, 7.0 + SINK, 10.55, 0, (7.0 - SINK) * 0.5, 0, '#ded9ce');
      b.gableRoof(8.42, 10.55, 1.9, 7.0, 0, 0, '#505458', 0.45, true, '#ded9ce');
      b.pop();

      // 9001 スーパーホテル佐野藤岡 (7F = 23.0m, 相生町2826 exact ortho18 footprint!)
      const yH = getHeightAt(347.0, 354.5);
      b.push(347.0, yH, 354.5, Math.PI); // North face at local +Z = z=333.0
      b.box(13.0, 23.0 + SINK, 43.0, 0, (23.0 - SINK) * 0.5, 0, '#eceee9');
      b.box(13.3, 0.55, 43.3, 0, 23.2, 0, '#d0d4d2');
      // Rooftop mechanical penthouse
      b.box(6.4, 2.6, 8.2, 0, 24.5, -6.0, '#d8dcd8');
      // 7 full window rows on North (+Z) & East/West flanks
      for (let fl = 1; fl <= 6; fl++) {
        const wy = fl * 3.1 + 1.2;
        b.windowRow(3, 2.1, 1.5, 9.6, wy, 21.52, '#5a6066', '#3a5064');
        b.push(0, 0, 0, Math.PI * 0.5);
        b.windowRow(7, 2.2, 1.4, 36.0, wy, 6.52, '#5a6066', '#3a5064');
        b.pop();
        b.push(0, 0, 0, -Math.PI * 0.5);
        b.windowRow(7, 2.2, 1.4, 36.0, wy, 6.52, '#5a6066', '#3a5064');
        b.pop();
      }
      // Signature yellow/navy スーパーホテル佐野藤岡 signage (North, West, East)
      b.box(10.8, 2.4, 0.35, 0, 21.2, 21.65, '#f2c600');
      b.signQuad(10.4, 2.2, 0, 21.2, 21.88, s.superHotelSign);
      b.signQuad(11.6, 2.2, 6.62, 21.2, 12.0, s.superHotelSign, Math.PI * 0.5);
      b.signQuad(11.6, 2.2, -6.62, 21.2, 12.0, s.superHotelSign, -Math.PI * 0.5);
      // North entrance canopy
      b.box(7.4, 0.42, 3.2, 0, 3.4, 23.0, '#f2c600');
      b.signQuad(6.2, 1.05, 0, 4.1, 21.65, s.superHotelSign);
      b.pop();
    }

    // 大正通り white cube-box gooseneck streetlamps (x=73..205 staggered)
    for (let i = 0; i < 8; i++) {
      const lx = 78 + i * 16;
      const lz = i % 2 === 0 ? 18.0 : 25.0;
      const ry = i % 2 === 0 ? 0 : Math.PI;
      b.push(lx, getHeightAt(lx, lz), lz, 0);
      b.cubeStreetLamp(0, 0, ry);
      b.pop();
    }
  }

  // Finalize all 4 subgroups (strictly <= 20 draw calls!)
  const daishiRes = daishiB.finalize(materials);
  const oiwaiRes = oiwaiB.finalize(materials);
  const tenmyoRes = tenmyoB.finalize(materials);
  const taishoRes = taishoB.finalize(materials);

  group.add(daishiRes.group, oiwaiRes.group, tenmyoRes.group, taishoRes.group);

  const allRes = [daishiRes, oiwaiRes, tenmyoRes, taishoRes];
  const shadowCasters = allRes.flatMap((r) => r.shadowCasters);
  const allMeshes = allRes.flatMap((r) => r.meshes);
  const drawCalls = allRes.reduce((sum, r) => sum + r.drawCalls, 0);
  const triangleCount = allRes.reduce((sum, r) => sum + r.triangleCount, 0);
  const vertexCount = allRes.reduce((sum, r) => sum + r.vertexCount, 0);

  const cullEntries = [
    {
      subgroup: daishiRes.group,
      shadowCasters: daishiRes.shadowCasters,
      minX: -655,
      maxX: -380,
      minZ: 480,
      maxZ: 575,
      shadowsOn: true,
    },
    {
      subgroup: oiwaiRes.group,
      shadowCasters: oiwaiRes.shadowCasters,
      minX: -410,
      maxX: -175,
      minZ: 520,
      maxZ: 825,
      shadowsOn: true,
    },
    {
      subgroup: tenmyoRes.group,
      shadowCasters: tenmyoRes.shadowCasters,
      minX: -860,
      maxX: -695,
      minZ: 365,
      maxZ: 540,
      shadowsOn: true,
    },
    {
      subgroup: taishoRes.group,
      shadowCasters: taishoRes.shadowCasters,
      minX: 15,
      maxX: 370,
      minZ: -5,
      maxZ: 385,
      shadowsOn: true,
    },
  ];

  function update(dtOrPlayerPos, nightMix = 0, maybePlayerPos = null) {
    let playerPos = maybePlayerPos;
    let n = nightMix;
    if (dtOrPlayerPos && typeof dtOrPlayerPos === 'object' && 'x' in dtOrPlayerPos && 'z' in dtOrPlayerPos) {
      playerPos = dtOrPlayerPos;
      n = 0;
    }

    const mix = THREE.MathUtils.clamp(Number.isFinite(n) ? n : 0, 0, 1);
    if (materials.sign) materials.sign.emissiveIntensity = THREE.MathUtils.lerp(0.08, 0.72, mix);
    if (materials.glass) materials.glass.emissiveIntensity = THREE.MathUtils.lerp(0.06, 0.42, mix);
    if (materials.glow) materials.glow.emissiveIntensity = THREE.MathUtils.lerp(0.45, 1.85, mix);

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
    atlas.texture?.dispose?.();
    for (const mat of Object.values(materials)) mat?.dispose?.();
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    heroIds: SOUTH_TAISHO_HERO_IDS,
    buildings: SOUTH_TAISHO_BUILDING_SPECS,
    bridges: SOUTH_TAISHO_BRIDGE_SPECS,
    stats: {
      drawCalls,
      triangleCount,
      vertexCount,
      subgroupCount: allRes.length,
      buildingCount: SOUTH_TAISHO_BUILDING_SPECS.length,
      bridgeCount: SOUTH_TAISHO_BRIDGE_SPECS.length,
      shadowCasterCount: shadowCasters.length,
    },
    drawCalls,
    shadowCasters,
    update,
    dispose,
  };
}

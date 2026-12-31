/**
 * Deterministic 1st-person street-patrol tour bot for automated QA recording.
 *
 * Activated ONLY when `?bot=1` is present in the URL query string — zero
 * overhead and zero side effects during normal gameplay.
 *
 * Waypoints embedded below are sourced verbatim from
 * `scripts/playtest/corridor_camera_stops.json` (49 verified walkable stops
 * across all 12 Sano corridors) so `vite preview` / `dist/` work without extra
 * static fetches.
 *
 * Yaw/pitch convention (matches `src/player/characterController.js`):
 *   yaw = 0 South (+Z), PI North (-Z), +PI/2 East (+X), -PI/2 West (-X)
 *   pitch > 0 looks UP in mode=first
 */

export const PATROL_EYE_HEIGHT = 1.62;
export const DEFAULT_WALK_SPEED = 5.5;
export const DEFAULT_DWELL_SECONDS = 1.8;
export const DEFAULT_SETTLE_FRAMES = 2;
export const DEFAULT_SETTLE_SECONDS = 0.25;
export const DEFAULT_SNAP_DISTANCE = 100;
export const MIN_SPEED_MULTIPLIER = 0.2;
export const MAX_SPEED_MULTIPLIER = 5.0;
export const MIN_DWELL_SECONDS = 0.0;
export const MAX_DWELL_SECONDS = 15.0;

/**
 * Exact route aliases matching `scripts/playtest/patrol_bot_recorder.mjs`.
 */
export const PATROL_ROUTE_ALIASES = Object.freeze({
  all: [
    '01_station',
    '02_ekimae_east',
    '03_ekimae_west',
    '04_cityhall_takasago',
    '05_aisatsu_mikazuki',
    '06_yorozucho_tono',
    '07_honcho',
    '08_oomachi',
    '09_daishi_kanai',
    '10_oiwai_kanaya',
    '11_tenmyo',
    '12_taisho_shiroyama',
  ],
  '01': ['01_station'],
  '02': ['02_ekimae_east'],
  '03': ['03_ekimae_west'],
  '04': ['04_cityhall_takasago'],
  '05': ['05_aisatsu_mikazuki'],
  '06': ['06_yorozucho_tono'],
  '07': ['07_honcho'],
  '08': ['08_oomachi'],
  '09': ['09_daishi_kanai'],
  10: ['10_oiwai_kanaya'],
  11: ['11_tenmyo'],
  12: ['12_taisho_shiroyama'],
  station: ['01_station'],
  ekimae: ['02_ekimae_east', '03_ekimae_west'],
  ekimae_east: ['02_ekimae_east'],
  ekimae_west: ['03_ekimae_west'],
  cityhall: ['04_cityhall_takasago'],
  aisatsu: ['05_aisatsu_mikazuki'],
  yorozu: ['06_yorozucho_tono'],
  honcho: ['07_honcho'],
  oomachi: ['08_oomachi'],
  daishi: ['09_daishi_kanai'],
  oiwai: ['10_oiwai_kanaya'],
  tenmyo: ['11_tenmyo'],
  taisho: ['12_taisho_shiroyama'],
});

/**
 * All 49 verified walkable stops from `scripts/playtest/corridor_camera_stops.json`.
 */
export const EMBEDDED_PATROL_STOPS = Object.freeze([
  {
    id: 'c01_01_station_south_plaza_fountain',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '佐野駅南口広場（おしどり噴水越しに駅舎・ぱるぽーと）',
    x: -9.2,
    z: 17.5,
    yaw: 2.94,
    pitch: 0.11,
    mode: 'first',
    surface: 'plaza',
    targetBIds: [6, 135],
    photoRefs: ['scripts/.cache/townphoto/t05501.jpg', 'scripts/.cache/townphoto/t05503.jpg'],
  },
  {
    id: 'c01_02_stop_a_rotary_signal_wires',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '【Stop A】駅前ロータリー入口交差点（5灯信号・架線・二重リング・駅舎）',
    x: -8.4,
    z: 34,
    yaw: 3.1416,
    pitch: 0.08,
    mode: 'first',
    surface: 'road',
    targetBIds: [6, 135],
    photoRefs: ['scripts/.cache/townphoto/t05701.jpg', 'scripts/.cache/townphoto/t05501.jpg'],
  },
  {
    id: 'c01_03_stop_a_koban_front',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '【Stop A】佐野駅前交番・大正通り西角（交番建具・標札・赤色灯）',
    x: 58,
    z: 24.5,
    yaw: 0.56,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [1492],
    photoRefs: ['scripts/.cache/townphoto/t05601.jpg', 'scripts/.cache/townphoto/t05602.jpg'],
  },
  {
    id: 'c01_04_station_east_rotary_taxi',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '佐野駅東口ロータリー・タクシー乗場（ぱるぽーと方向）',
    x: 31,
    z: -8,
    yaw: -2.35,
    pitch: 0.1,
    mode: 'first',
    surface: 'plaza',
    targetBIds: [6, 135],
    photoRefs: ['scripts/.cache/townphoto/t05507.jpg'],
  },
  {
    id: 'c01_05_station_palport_clock',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '佐野駅南口 連絡階段・ぱるぽーと・花時計',
    x: -3.5,
    z: -4.5,
    yaw: 2.9474,
    pitch: 0.11,
    mode: 'first',
    surface: 'plaza',
    targetBIds: [6, 135],
    photoRefs: ['scripts/.cache/townphoto/t05504.jpg', 'scripts/.cache/townphoto/t05505.jpg'],
  },
  {
    id: 'c01_06_station_north_exit',
    corridor: '01_station',
    corridorName: '佐野駅（南口・北口・ぱるぽーと・駅前広場）',
    nameJa: '佐野駅 北口（城山公園口）自由通路入口',
    x: -2.5,
    z: -112,
    yaw: 0,
    pitch: 0.05,
    mode: 'first',
    surface: 'plaza',
    targetBIds: [6],
    photoRefs: [
      'scripts/.cache/wikimedia/JR_East_Tobu_Railway_Sano_Station_Shiroyama_Park_Exit.jpg',
      'scripts/.cache/wikimedia/_JR_20260314-P1080989.jpg',
    ],
  },
  {
    id: 'c02_01_ekimae_double_ring_south',
    corridor: '02_ekimae_east',
    corridorName: '駅前通り 東側',
    nameJa: '二重リング下から駅前通りを南望',
    x: -8.4,
    z: 24.5,
    yaw: 0,
    pitch: 0.04,
    mode: 'first',
    surface: 'plaza_road',
    targetBIds: [1862, 2676, 1804],
    photoRefs: ['scripts/.cache/townphoto/t05701.jpg'],
  },
  {
    id: 'c02_02_ekimae_east_kurita_north',
    corridor: '02_ekimae_east',
    corridorName: '駅前通り 東側',
    nameJa: '駅前通り東側（くりた・Ki-re-i前から北・佐野駅方向）',
    x: -2,
    z: 62,
    yaw: 2.95,
    pitch: 0.05,
    mode: 'first',
    surface: 'sidewalk_road',
    targetBIds: [6, 135],
    photoRefs: ['scripts/.cache/townphoto/t05705.jpg'],
  },
  {
    id: 'c02_03_ekimae_east_waseda_south',
    corridor: '02_ekimae_east',
    corridorName: '駅前通り 東側',
    nameJa: '駅前通り東側（W早稲田ゼミ・松葉食堂・ベリーカフェを南望）',
    x: -5.5,
    z: 66,
    yaw: 0.42,
    pitch: 0.05,
    mode: 'first',
    surface: 'sidewalk_road',
    targetBIds: [160, 3394],
    photoRefs: ['scripts/.cache/townphoto/t05703.jpg'],
  },
  {
    id: 'c02_04_ekimae_east_matsuba_north',
    corridor: '02_ekimae_east',
    corridorName: '駅前通り 東側',
    nameJa: '駅前通り東側歩道（松葉食堂・W早稲田ゼミ前）',
    x: -2.2,
    z: 103.5,
    yaw: 2.8,
    pitch: 0.05,
    mode: 'first',
    surface: 'sidewalk_road',
    targetBIds: [160, 2676],
    photoRefs: ['scripts/.cache/townphoto/t05706.jpg'],
  },
  {
    id: 'c03_01_ichibangai_gate_west',
    corridor: '03_ekimae_west',
    corridorName: '駅前通り 西側・駅前一番街・ギオン通り',
    nameJa: '駅前一番街ゲート正面（西向き・ホルモン魂と魚菜）',
    x: -7.5,
    z: 80.5,
    yaw: -1.5708,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [2696, 4908],
    photoRefs: ['scripts/.cache/townphoto/t05704.jpg'],
  },
  {
    id: 'c03_02_tokyodo_sanomaru_west',
    corridor: '03_ekimae_west',
    corridorName: '駅前通り 西側・駅前一番街・ギオン通り',
    nameJa: 'TOKYODO・旧さのまるの家 正面（西向き・街路樹クリア確認）',
    x: -6.5,
    z: 118.5,
    yaw: -1.5708,
    pitch: 0.07,
    mode: 'first',
    surface: 'road',
    targetBIds: [1314, 1400],
    photoRefs: ['scripts/.cache/townphoto/t05709.jpg'],
  },
  {
    id: 'c03_03_gion_dori_east',
    corridor: '03_ekimae_west',
    corridorName: '駅前通り 西側・駅前一番街・ギオン通り',
    nameJa: 'ギオン通り東方向（養老乃瀧前）',
    x: 16,
    z: 170,
    yaw: 1.4877,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [2097],
    photoRefs: ['scripts/.cache/townphoto/t05715.jpg'],
  },
  {
    id: 'c04_01_city_hall_front',
    corridor: '04_cityhall_takasago',
    corridorName: '佐野市役所・高砂町中央通り',
    nameJa: '佐野市役所 新庁舎 正面（東向き）',
    x: -91.8,
    z: 198.5,
    yaw: 1.57,
    pitch: 0.14,
    mode: 'first',
    surface: 'road',
    targetBIds: [1],
    photoRefs: [
      'scripts/.cache/wikimedia/Sano_City_Hall_1.jpg',
      'scripts/.cache/wikimedia/SanoCityHall2.jpg',
    ],
  },
  {
    id: 'c04_02_sano_eki_iriguchi_south',
    corridor: '04_cityhall_takasago',
    corridorName: '佐野市役所・高砂町中央通り',
    nameJa: '佐野駅入口交差点（南向き・佐野未来館・相沢電機商会）',
    x: -44,
    z: 306,
    yaw: 0,
    pitch: 0.05,
    mode: 'first',
    surface: 'intersection',
    targetBIds: [166, 1674, 62],
    photoRefs: ['scripts/.cache/townphoto/t05803.jpg'],
  },
  {
    id: 'c04_03_sano_eki_iriguchi_east',
    corridor: '04_cityhall_takasago',
    corridorName: '佐野市役所・高砂町中央通り',
    nameJa: '佐野駅入口交差点（東向き・MARUMIYA Axis・小菅薬局）',
    x: -43,
    z: 310,
    yaw: 1.6255,
    pitch: 0.05,
    mode: 'first',
    surface: 'intersection',
    targetBIds: [174],
    photoRefs: ['scripts/.cache/townphoto/t05811.jpg'],
  },
  {
    id: 'c05_01_aisatsu_gunma_bank_west',
    corridor: '05_aisatsu_mikazuki',
    corridorName: 'あいさつ通り・三日月通り',
    nameJa: 'あいさつ通り（西向き・群馬銀行佐野支店・ナカダのパン）',
    x: -135,
    z: 304.2,
    yaw: -1.9119,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [67, 491],
    photoRefs: ['scripts/.cache/townphoto/t05901.jpg', 'scripts/.cache/wikimedia/gunma_bank_sano.jpg'],
  },
  {
    id: 'c05_02_aisatsu_gunma_rabbit_east',
    corridor: '05_aisatsu_mikazuki',
    corridorName: 'あいさつ通り・三日月通り',
    nameJa: '群馬銀行前からあいさつ通り東望（QUALIER・加嶋屋方向）',
    x: -158,
    z: 303.6,
    yaw: 1.5486,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [1645, 62],
    photoRefs: ['scripts/.cache/townphoto/t05903.jpg'],
  },
  {
    id: 'c05_03_mikazuki_dori_separation_south',
    corridor: '05_aisatsu_mikazuki',
    corridorName: 'あいさつ通り・三日月通り',
    nameJa: '【Showcase】三日月通り分離確認（南向き・ナカダのパン491×山田屋酒店843）',
    x: -186.4,
    z: 305.5,
    yaw: 0.015,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [843, 491],
    photoRefs: ['scripts/.cache/townphoto/t05906.jpg', 'scripts/.cache/townphoto/t05908.jpg'],
  },
  {
    id: 'c05_04_aisatsu_mikazuki_east_angle',
    corridor: '05_aisatsu_mikazuki',
    corridorName: 'あいさつ通り・三日月通り',
    nameJa: 'あいさつ通り〜三日月通り入口斜め望（西向き・ナカダのパン角）',
    x: -172,
    z: 302.5,
    yaw: -0.68,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [491, 843],
    photoRefs: ['scripts/.cache/townphoto/t05906.jpg'],
  },
  {
    id: 'c06_01_gion_koji_entrance_west',
    corridor: '06_yorozucho_tono',
    corridorName: 'ギオン小路・殿町通り・万町',
    nameJa: 'ギオン小路角（西向き・リオネットセンター・不二せんべい・支柱位置確認）',
    x: -165,
    z: 303.3,
    yaw: -1.7029,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [462],
    photoRefs: ['scripts/.cache/townphoto/t051001.jpg'],
  },
  {
    id: 'c06_02_gion_koji_north',
    corridor: '06_yorozucho_tono',
    corridorName: 'ギオン小路・殿町通り・万町',
    nameJa: 'ギオン小路内（北向き・味菜亭付近）',
    x: -166.5,
    z: 265,
    yaw: 3.1416,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [4102],
    photoRefs: ['scripts/.cache/townphoto/t051004.jpg'],
  },
  {
    id: 'c06_03_tosekibijutsukan_west',
    corridor: '06_yorozucho_tono',
    corridorName: 'ギオン小路・殿町通り・万町',
    nameJa: '殿町通り交差点（西向き・佐野東石美術館）',
    x: -232,
    z: 300.5,
    yaw: -2.0497,
    pitch: 0.08,
    mode: 'first',
    surface: 'intersection',
    targetBIds: [409],
    photoRefs: ['scripts/.cache/townphoto/t051007.jpg'],
  },
  {
    id: 'c07_01_honcho_osakaya_ashigin_west',
    corridor: '07_honcho',
    corridorName: '本町・日光例幣使街道',
    nameJa: '本町 例幣使街道（西向き・大坂屋本店・足利銀行）',
    x: -292,
    z: 296,
    yaw: -1.62,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [721, 45],
    photoRefs: ['scripts/.cache/townphoto/t051101.jpg'],
  },
  {
    id: 'c07_02_honcho_shinkin_pylon_optimal_west',
    corridor: '07_honcho',
    corridorName: '本町・日光例幣使街道',
    nameJa: '【Showcase】本町 西向き最適角（佐野信用金庫 本店 青パイロン看板・細川金物店・新井屋）',
    x: -385,
    z: 295,
    yaw: -1.89,
    pitch: 0.07,
    mode: 'first',
    surface: 'road',
    targetBIds: [60, 227, 3080],
    photoRefs: [
      'scripts/.cache/townphoto/t051113.jpg',
      'scripts/.cache/townphoto/t051114.jpg',
      'scripts/.cache/wikimedia/Sano_Shinkin_Bank_Head_Office.JPG',
    ],
  },
  {
    id: 'c07_03_honcho_west_requested_exact',
    corridor: '07_honcho',
    corridorName: '本町・日光例幣使街道',
    nameJa: '【Showcase指定URL】本町 西向き（x=-415, z=296, yaw=-1.52）',
    x: -415,
    z: 296,
    yaw: -1.52,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [3080],
    photoRefs: ['scripts/.cache/townphoto/t051114.jpg', 'scripts/.cache/townphoto/t051115.jpg'],
  },
  {
    id: 'c07_04_honcho_araiya_west',
    corridor: '07_honcho',
    corridorName: '本町・日光例幣使街道',
    nameJa: '本町 味噌まんじゅう新井屋前（西向き）',
    x: -424,
    z: 294,
    yaw: -1.7359,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [3080],
    photoRefs: ['scripts/.cache/townphoto/t051115.jpg'],
  },
  {
    id: 'c08_01_oomachi_library_approach',
    corridor: '08_oomachi',
    corridorName: '大町・秋山川大橋',
    nameJa: '佐野市立図書館（佐野館）アプローチ',
    x: -578,
    z: 222,
    yaw: -2.5968,
    pitch: 0.08,
    mode: 'first',
    surface: 'plaza_road',
    targetBIds: [5],
    photoRefs: ['scripts/.cache/townphoto/t051204.jpg'],
  },
  {
    id: 'c08_02_oomachi_yajima_west',
    corridor: '08_oomachi',
    corridorName: '大町・秋山川大橋',
    nameJa: '大町 例幣使街道（西向き・矢島薬品・大橋方向）',
    x: -690,
    z: 282,
    yaw: -1.6646,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [177],
    photoRefs: ['scripts/.cache/townphoto/t051212.jpg'],
  },
  {
    id: 'c08_03_oomachi_ohashi_west',
    corridor: '08_oomachi',
    corridorName: '大町・秋山川大橋',
    nameJa: '秋山川 大橋 東詰（西向き・橋梁欄干）',
    x: -782,
    z: 273,
    yaw: -1.6739,
    pitch: 0.04,
    mode: 'first',
    surface: 'bridge_approach',
    targetBIds: [],
    photoRefs: ['scripts/.cache/townphoto/t051216.jpg'],
  },
  {
    id: 'c09_01_stop_b_daishi_sanmon_south',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '【Stop B】佐野厄除け大師 山門 正面（南向き・金井通り）',
    x: -630.5,
    z: 516.5,
    yaw: 0,
    pitch: 0.09,
    mode: 'first',
    surface: 'road',
    targetBIds: [3696, 4274],
    photoRefs: ['scripts/.cache/townphoto/t05312.jpg', 'scripts/.cache/wikimedia/Soshu-ji_Temple.JPG'],
  },
  {
    id: 'c09_02_stop_b_daishi_hondo_front',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '【Stop B】佐野厄除け大師 境内・本堂正面（西向き）',
    x: -656,
    z: 589.7,
    yaw: -1.5708,
    pitch: 0.08,
    mode: 'first',
    surface: 'temple_precinct',
    targetBIds: [90],
    photoRefs: [
      'scripts/.cache/townphoto/t05314.jpg',
      'scripts/.cache/wikimedia/Soushuuji_001.jpg',
      'scripts/.cache/wikimedia/Soushuuji_002.jpg',
    ],
  },
  {
    id: 'c09_03_stop_b_daishi_gold_bell',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '【Stop B】佐野厄除け大師 境内・金銅大梵鐘（鐘楼堂）',
    x: -631.3,
    z: 591.5,
    yaw: 0,
    pitch: 0.1,
    mode: 'first',
    surface: 'temple_precinct',
    targetBIds: [4274],
    photoRefs: ['scripts/.cache/wikimedia/Soushuuji_003.jpg', 'scripts/.cache/wikimedia/Soushuuji_004.jpg'],
  },
  {
    id: 'c09_04_daishi_mizuko_jizo',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '佐野厄除け大師 境内・水子地蔵尊堂（西向き）',
    x: -655,
    z: 555.3,
    yaw: -1.5708,
    pitch: 0.06,
    mode: 'first',
    surface: 'temple_precinct',
    targetBIds: [484],
    photoRefs: ['scripts/.cache/townphoto/t05313.jpg'],
  },
  {
    id: 'c09_05_daishi_bussan_kaikan',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '佐野市観光物産会館 正面',
    x: -600,
    z: 515,
    yaw: -2.8007,
    pitch: 0.08,
    mode: 'first',
    surface: 'road',
    targetBIds: [27],
    photoRefs: ['scripts/.cache/townphoto/t05311.jpg'],
  },
  {
    id: 'c09_06_daishi_daishian_east',
    corridor: '09_daishi_kanai',
    corridorName: '佐野厄除け大師・観光物産会館・金井上町',
    nameJa: '金井通り 佐野ラーメン大師庵（東向き・関東バス停前）',
    x: -667.9,
    z: 519.5,
    yaw: 1.62,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [715, 27],
    photoRefs: ['scripts/.cache/townphoto/t05318.jpg'],
  },
  {
    id: 'c10_01_oiwai_shimada_north',
    corridor: '10_oiwai_kanaya',
    corridorName: '大祝町通り（江戸街道）〜金屋仲町・金吹町',
    nameJa: '大祝町通り商店街（北向き・メガネのシマダ付近）',
    x: -366.5,
    z: 585,
    yaw: 3.0806,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [826],
    photoRefs: ['scripts/.cache/townphoto/t05206.jpg', 'scripts/.cache/townphoto/t05212.jpg'],
  },
  {
    id: 'c10_02_oiwai_retro_waka_west',
    corridor: '10_oiwai_kanaya',
    corridorName: '大祝町通り（江戸街道）〜金屋仲町・金吹町',
    nameJa: '大祝町交差点（西向き・レトロ和家正面）',
    x: -367,
    z: 642.2,
    yaw: -1.5359,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [608],
    photoRefs: ['scripts/.cache/townphoto/t05209.jpg', 'scripts/.cache/townphoto/t05207.jpg'],
  },
  {
    id: 'c10_03_oiwai_catholic_church_south',
    corridor: '10_oiwai_kanaya',
    corridorName: '大祝町通り（江戸街道）〜金屋仲町・金吹町',
    nameJa: 'カトリック佐野教会 正面アプローチ（南向き）',
    x: -190.95,
    z: 592,
    yaw: 0,
    pitch: 0.08,
    mode: 'first',
    surface: 'road',
    targetBIds: [396],
    photoRefs: ['scripts/.cache/townphoto/t05208.jpg'],
  },
  {
    id: 'c10_04_oiwai_kanaya_intersection',
    corridor: '10_oiwai_kanaya',
    corridorName: '大祝町通り（江戸街道）〜金屋仲町・金吹町',
    nameJa: '大祝町・金屋仲町交差点（北向き・厄除け大師案内看板）',
    x: -363.6,
    z: 529.7,
    yaw: 3.0882,
    pitch: 0.04,
    mode: 'first',
    surface: 'intersection',
    targetBIds: [],
    photoRefs: ['scripts/.cache/townphoto/t05212.jpg', 'scripts/.cache/townphoto/t05213.jpg'],
  },
  {
    id: 'c10_05_kananaka_hatori_north',
    corridor: '10_oiwai_kanaya',
    corridorName: '大祝町通り（江戸街道）〜金屋仲町・金吹町',
    nameJa: '大祝町通り・金仲通り入口（北向き・羽鳥和服裁縫教授所）',
    x: -356,
    z: 380,
    yaw: 3.0955,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [],
    photoRefs: ['scripts/.cache/townphoto/t05216.jpg'],
  },
  {
    id: 'c11_01_tenmyo_higiri_jizoson_west_side',
    corridor: '11_tenmyo',
    corridorName: '天明町・仲町通り・中橋付近',
    nameJa: '【Showcase】天明町 日限地蔵尊（道路西側・東+X向きの地蔵堂と奉納のぼり）',
    x: -734.5,
    z: 482.5,
    yaw: -1.5708,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [244],
    photoRefs: ['scripts/.cache/townphoto/t05409.jpg', 'scripts/.cache/townphoto/t05410.jpg'],
  },
  {
    id: 'c11_02_tenmyo_ra_ramen_east',
    corridor: '11_tenmyo',
    corridorName: '天明町・仲町通り・中橋付近',
    nameJa: '青竹手打ち佐野ラーメンの店 ラー（Ra）正面（東道路から西向き）',
    x: -739.5,
    z: 454.1,
    yaw: -1.5708,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [1172],
    photoRefs: ['scripts/.cache/townphoto/t05411.jpg', 'scripts/.cache/townphoto/t05409.jpg'],
  },
  {
    id: 'c11_03_tenmyo_jusanya_north',
    corridor: '11_tenmyo',
    corridorName: '天明町・仲町通り・中橋付近',
    nameJa: '十三屋角交差点（北向き）',
    x: -737.5,
    z: 397.1,
    yaw: -2.577,
    pitch: 0.08,
    mode: 'first',
    surface: 'intersection',
    targetBIds: [1835],
    photoRefs: ['scripts/.cache/townphoto/t05412.jpg'],
  },
  {
    id: 'c11_04_nakacho_dori_east',
    corridor: '11_tenmyo',
    corridorName: '天明町・仲町通り・中橋付近',
    nameJa: '仲町通り（東向き・自転車青レーン）',
    x: -710,
    z: 398.5,
    yaw: 1.5264,
    pitch: 0.04,
    mode: 'first',
    surface: 'road',
    targetBIds: [],
    photoRefs: ['scripts/.cache/townphoto/t05414.jpg'],
  },
  {
    id: 'c12_01_taisho_dori_east',
    corridor: '12_taisho_shiroyama',
    corridorName: '大正通り・二条通り・上台町・城山公園',
    nameJa: '大正通り（東向き・交番東〜アマゾンカバン店・小暮食堂・安西）',
    x: 82,
    z: 24.4,
    yaw: 1.6089,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [532],
    photoRefs: ['scripts/.cache/townphoto/t05603.jpg'],
  },
  {
    id: 'c12_02_taisho_kogure_kairin_west',
    corridor: '12_taisho_shiroyama',
    corridorName: '大正通り・二条通り・上台町・城山公園',
    nameJa: '大正通り（西向き・小暮食堂・KAIRIN予備校）',
    x: 78,
    z: 24.5,
    yaw: -1.15,
    pitch: 0.06,
    mode: 'first',
    surface: 'road',
    targetBIds: [1009],
    photoRefs: ['scripts/.cache/townphoto/t05602.jpg'],
  },
  {
    id: 'c12_03_nijo_dori_east',
    corridor: '12_taisho_shiroyama',
    corridorName: '大正通り・二条通り・上台町・城山公園',
    nameJa: '二条通り（東向き・居酒屋パブあいりん）',
    x: 78,
    z: 57.1,
    yaw: 1.5287,
    pitch: 0.05,
    mode: 'first',
    surface: 'road',
    targetBIds: [],
    photoRefs: ['scripts/.cache/townphoto/t05613.jpg'],
  },
  {
    id: 'c12_04_shiroyama_park_entrance',
    corridor: '12_taisho_shiroyama',
    corridorName: '大正通り・二条通り・上台町・城山公園',
    nameJa: '城山公園（佐野城跡）園路・城址碑',
    x: -1.5,
    z: -270,
    yaw: -2.8208,
    pitch: 0.06,
    mode: 'first',
    surface: 'park_path',
    targetBIds: [],
    photoRefs: ['scripts/.cache/wikimedia/Sano_Shiroyama_Park.JPG'],
  },
]);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round(value, decimals = 3) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function shortestAngleDiff(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function normalizeSearchString(search) {
  if (typeof search === 'string') return search;
  return globalThis.window?.location?.search ?? '';
}

/**
 * Normalizes a stop entry from either camelCase (embedded) or snake_case
 * (`corridor_camera_stops.json`) into a canonical shape.
 */
export function normalizePatrolStop(raw, fallbackIndex = 0) {
  const photoRefs = Array.isArray(raw.photoRefs)
    ? raw.photoRefs
    : Array.isArray(raw.photo_refs)
      ? raw.photo_refs
      : [];
  const targetBIds = Array.isArray(raw.targetBIds)
    ? raw.targetBIds
    : Array.isArray(raw.target_b_ids)
      ? raw.target_b_ids
      : [];
  return {
    id: String(raw.id ?? `stop_${fallbackIndex}`),
    corridor: String(raw.corridor ?? '00_unknown'),
    corridorName: String(raw.corridorName ?? raw.corridor_name ?? ''),
    nameJa: String(raw.nameJa ?? raw.name_ja ?? ''),
    x: Number(raw.x ?? 0),
    z: Number(raw.z ?? 0),
    yaw: Number(raw.yaw ?? 0),
    pitch: Number.isFinite(Number(raw.pitch)) ? Number(raw.pitch) : 0.05,
    mode: raw.mode === 'third' ? 'third' : 'first',
    surface: String(raw.surface ?? 'road'),
    targetBIds: targetBIds.slice(),
    photoRefs: photoRefs.slice(),
  };
}

/**
 * Resolves a route alias (e.g. `honcho`, `07`, `07_honcho`, `ekimae`, `all`)
 * into its ordered list of corridor IDs. Unknown aliases fall back to `all`.
 */
export function normalizeRouteKey(route) {
  if (typeof route !== 'string') return 'all';
  const key = route.trim().toLowerCase();
  if (!key) return 'all';
  if (Object.hasOwn(PATROL_ROUTE_ALIASES, key)) return key;
  if (/^[1-9]$/.test(key)) {
    const padded = `0${key}`;
    if (Object.hasOwn(PATROL_ROUTE_ALIASES, padded)) return padded;
  }
  const fullMatch = PATROL_ROUTE_ALIASES.all.find((c) => c === key);
  if (fullMatch) return fullMatch;
  const prefixMatch = PATROL_ROUTE_ALIASES.all.find((c) => c.startsWith(`${key}_`));
  if (prefixMatch) return prefixMatch.slice(0, 2);
  return 'all';
}

/**
 * Returns the ordered array of corridor IDs matching a route alias.
 */
export function resolveRouteCorridors(route) {
  const key = normalizeRouteKey(route);
  if (Object.hasOwn(PATROL_ROUTE_ALIASES, key)) {
    return PATROL_ROUTE_ALIASES[key].slice();
  }
  if (PATROL_ROUTE_ALIASES.all.includes(key)) {
    return [key];
  }
  return PATROL_ROUTE_ALIASES.all.slice();
}

/**
 * Filters a stop array to the ordered waypoints belonging to `route`.
 */
export function resolveRouteStops(route = 'all', sourceStops = EMBEDDED_PATROL_STOPS) {
  const corridors = resolveRouteCorridors(route);
  const allowed = new Set(corridors);
  const normalized = (sourceStops || EMBEDDED_PATROL_STOPS).map((s, idx) => normalizePatrolStop(s, idx));
  const filtered = normalized.filter((s) => allowed.has(s.corridor));
  return filtered.length > 0 ? filtered : normalized;
}

/**
 * Returns true ONLY when `?bot=1` (or `?bot=true`) is present in the URL.
 */
export function isPatrolBotEnabled(search) {
  const raw = normalizeSearchString(search);
  if (!raw) return false;
  const params = new URLSearchParams(raw);
  const flag = (params.get('bot') ?? '').trim().toLowerCase();
  return flag === '1' || flag === 'true';
}

/**
 * Parses patrol bot query parameters with safe clamped defaults.
 */
export function parsePatrolParams(search) {
  const raw = normalizeSearchString(search);
  const params = new URLSearchParams(raw);
  const enabled = isPatrolBotEnabled(raw);
  const route = normalizeRouteKey(params.get('route') ?? 'all');

  const rawSpeed = Number(params.get('speed'));
  const speed =
    Number.isFinite(rawSpeed) && rawSpeed > 0
      ? clamp(rawSpeed, MIN_SPEED_MULTIPLIER, MAX_SPEED_MULTIPLIER)
      : 1.0;

  const rawDwell = params.has('dwell') ? Number(params.get('dwell')) : NaN;
  const dwell = Number.isFinite(rawDwell)
    ? clamp(rawDwell, MIN_DWELL_SECONDS, MAX_DWELL_SECONDS)
    : DEFAULT_DWELL_SECONDS;

  const loopFlag = (params.get('loop') ?? '').trim().toLowerCase();
  const loop = loopFlag === '1' || loopFlag === 'true';

  const rawStop = params.has('stop') ? Number(params.get('stop')) : NaN;
  const startStop = Number.isFinite(rawStop) && rawStop >= 0 ? Math.floor(rawStop) : 0;

  return { enabled, route, speed, dwell, loop, startStop };
}

/**
 * Deterministic 1st-person street-patrol controller.
 * Walks corridor waypoints at eye height (1.62m), pans yaw/pitch with
 * shortest-angle interpolation, dwells at each stop with `ready: true`,
 * and publishes `window.__sanoPatrolState` for automated recorders.
 */
export class PatrolTourBot {
  constructor(options = {}) {
    const parsed = parsePatrolParams(options.search);
    this.route = normalizeRouteKey(options.route ?? parsed.route);
    this.speed = clamp(
      Number.isFinite(options.speed) ? options.speed : parsed.speed,
      MIN_SPEED_MULTIPLIER,
      MAX_SPEED_MULTIPLIER,
    );
    this.dwellSeconds = clamp(
      Number.isFinite(options.dwell) ? options.dwell : parsed.dwell,
      MIN_DWELL_SECONDS,
      MAX_DWELL_SECONDS,
    );
    this.loop = typeof options.loop === 'boolean' ? options.loop : parsed.loop;
    this.walkSpeed =
      Number.isFinite(options.walkSpeed) && options.walkSpeed > 0 ? options.walkSpeed : DEFAULT_WALK_SPEED;
    this.snapDistance =
      Number.isFinite(options.snapDistance) && options.snapDistance > 0
        ? options.snapDistance
        : DEFAULT_SNAP_DISTANCE;
    this.settleFrames =
      Number.isFinite(options.settleFrames) && options.settleFrames >= 1
        ? Math.floor(options.settleFrames)
        : DEFAULT_SETTLE_FRAMES;
    this.settleSeconds =
      Number.isFinite(options.settleSeconds) && options.settleSeconds >= 0
        ? options.settleSeconds
        : DEFAULT_SETTLE_SECONDS;
    this.eyeHeight = Number.isFinite(options.eyeHeight) ? options.eyeHeight : PATROL_EYE_HEIGHT;

    this.terrain = options.terrain ?? null;
    this.getElevationFn =
      typeof options.getElevation === 'function'
        ? options.getElevation
        : typeof options.terrain?.getElevation === 'function'
          ? (x, z) => options.terrain.getElevation(x, z)
          : typeof options.terrain?.getHeightAt === 'function'
            ? (x, z) => options.terrain.getHeightAt(x, z)
            : null;
    this.publishGlobal = options.publishGlobal !== false;
    this.onStopChange = typeof options.onStopChange === 'function' ? options.onStopChange : null;

    this.stops = resolveRouteStops(this.route, options.stops);
    this.totalStops = this.stops.length;

    const initialIdx = clamp(
      Number.isFinite(options.startStop) ? Math.floor(options.startStop) : parsed.startStop,
      0,
      Math.max(0, this.totalStops - 1),
    );

    this.active = false;
    this.done = false;
    this.dwelling = false;
    this.ready = false;
    this.stopIndex = initialIdx;
    this.dwellElapsed = 0;
    this.dwellFrames = 0;
    this.transitionElapsed = 0;
    this.transitionDuration = 0;
    this.fromPose = null;
    this.x = 0;
    this.y = this.eyeHeight;
    this.z = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.lastSnapped = false;

    this._applyStopPose(this.stopIndex, true);
  }

  _sampleGroundY(x, z) {
    if (!this.getElevationFn) return 0;
    const elev = Number(this.getElevationFn(x, z));
    return Number.isFinite(elev) ? elev : 0;
  }

  _applyStopPose(index, snapped = false) {
    const stop = this.stops[index];
    if (!stop) return;
    this.x = stop.x;
    this.z = stop.z;
    this.y = this._sampleGroundY(stop.x, stop.z) + this.eyeHeight;
    this.yaw = stop.yaw;
    this.pitch = stop.pitch;
    this.lastSnapped = snapped;
  }

  _enterDwell(index, snapped = false) {
    this.stopIndex = index;
    this._applyStopPose(index, snapped);
    this.dwelling = true;
    this.ready = false;
    this.dwellElapsed = 0;
    this.dwellFrames = 0;
    this.fromPose = null;
    this.transitionElapsed = 0;
    this.transitionDuration = 0;
    this.onStopChange?.(this.getState(), this.stops[index]);
  }

  _beginTransition(targetIndex) {
    const target = this.stops[targetIndex];
    if (!target) return;
    const from = { x: this.x, z: this.z, yaw: this.yaw, pitch: this.pitch };
    const dist = Math.hypot(target.x - from.x, target.z - from.z);

    if (dist > this.snapDistance) {
      this._enterDwell(targetIndex, true);
      return;
    }

    const moveSpeed = Math.max(0.5, this.walkSpeed * this.speed);
    const maxSegSec = 6.0 / this.speed;
    const duration = clamp(dist / moveSpeed, 0.35, Math.max(0.35, maxSegSec));

    this.stopIndex = targetIndex;
    this.fromPose = from;
    this.transitionElapsed = 0;
    this.transitionDuration = duration;
    this.dwelling = false;
    this.ready = false;
    this.lastSnapped = false;
  }

  isActive() {
    return this.active;
  }

  start() {
    this.active = true;
    this.done = false;
    this._enterDwell(this.stopIndex, true);
    this._syncGlobalState();
    return this.getState();
  }

  stop() {
    this.active = false;
    this._syncGlobalState();
    return this.getState();
  }

  jumpToStop(idx) {
    if (this.totalStops === 0) return this.getState();
    const clamped = clamp(Math.floor(idx), 0, this.totalStops - 1);
    this.done = false;
    this._enterDwell(clamped, true);
    this._syncGlobalState();
    return this.getState();
  }

  update(dt = 0) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (!this.active || this.totalStops === 0) {
      return this.getPose();
    }

    if (this.done) {
      this._syncGlobalState();
      return this.getPose();
    }

    if (this.dwelling) {
      this.dwellElapsed += safeDt;
      this.dwellFrames += 1;
      const settled = this.dwellFrames >= this.settleFrames || this.dwellElapsed >= this.settleSeconds;
      if (settled) {
        this.ready = true;
      }

      if (this.dwellElapsed >= this.dwellSeconds && this.ready) {
        if (this.stopIndex >= this.totalStops - 1) {
          if (this.loop && this.totalStops > 1) {
            this._beginTransition(0);
          } else {
            this.done = true;
            this.ready = true;
            this.dwelling = true;
          }
        } else {
          this._beginTransition(this.stopIndex + 1);
        }
      }
    } else if (this.fromPose) {
      const target = this.stops[this.stopIndex];
      this.transitionElapsed += safeDt;
      const rawT = this.transitionDuration > 0 ? this.transitionElapsed / this.transitionDuration : 1;
      const t = clamp(rawT, 0, 1);
      const ease = t * t * (3 - 2 * t);

      this.x = this.fromPose.x + (target.x - this.fromPose.x) * ease;
      this.z = this.fromPose.z + (target.z - this.fromPose.z) * ease;
      this.y = this._sampleGroundY(this.x, this.z) + this.eyeHeight;
      this.yaw = this.fromPose.yaw + shortestAngleDiff(this.fromPose.yaw, target.yaw) * ease;
      this.pitch = this.fromPose.pitch + (target.pitch - this.fromPose.pitch) * ease;

      if (t >= 1) {
        this._enterDwell(this.stopIndex, false);
      }
    }

    this._syncGlobalState();
    return this.getPose();
  }

  getPose() {
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
    };
  }

  /**
   * Computes deterministic state object matching the `window.__sanoPatrolState`
   * QA contract shared with `scripts/playtest/patrol_bot_recorder.mjs`.
   */
  getState() {
    const stop = this.stops[this.stopIndex] ?? null;
    const progress = this.done
      ? 1
      : this.totalStops <= 1
        ? this.ready
          ? 1
          : 0
        : round(this.stopIndex / (this.totalStops - 1), 4);

    return {
      route: this.route,
      stopIndex: this.stopIndex,
      totalStops: this.totalStops,
      stopId: stop ? stop.id : null,
      corridor: stop ? stop.corridor : null,
      x: round(this.x, 3),
      z: round(this.z, 3),
      yaw: round(this.yaw, 4),
      pitch: round(this.pitch, 4),
      nearestPhoto: stop && stop.photoRefs.length > 0 ? stop.photoRefs[0] : null,
      targetBIds: stop ? stop.targetBIds.slice() : [],
      ready: this.ready,
      done: this.done,
      dwelling: this.dwelling,
      progress,
    };
  }

  _syncGlobalState() {
    if (!this.publishGlobal) return;
    if (typeof globalThis.window === 'undefined') return;
    globalThis.window.__sanoPatrolState = this.getState();
  }

  /**
   * Applies the current bot pose to `CharacterController` and Three.js
   * `PerspectiveCamera` using Sano Walk's exact 1st-person yaw/pitch convention.
   */
  applyToCameraAndCharacter(character, camera) {
    const groundY = this._sampleGroundY(this.x, this.z);
    const eyeY = groundY + this.eyeHeight;

    if (character) {
      if (character.cameraMode !== 'first' && typeof character.setCameraMode === 'function') {
        character.setCameraMode('first');
      }
      if (character.position?.set) {
        character.position.set(this.x, groundY, this.z);
      }
      if (character.velocity?.set) {
        character.velocity.set(0, 0, 0);
      }
      character.characterYaw = this.yaw;
      // Camera forward is (-sin(cameraYaw), -cos(cameraYaw)), so yaw + PI looks along (sin(yaw), cos(yaw))
      character.cameraYaw = this.yaw + Math.PI;
      character.cameraPitch = clamp(this.pitch, -0.65, 0.9);
      if (character.rig?.root) {
        character.rig.root.visible = false;
        character.rig.root.position?.set?.(this.x, groundY, this.z);
        if (character.rig.root.rotation) {
          character.rig.root.rotation.y = this.yaw;
        }
      }
    }

    if (camera) {
      const clampedPitch = clamp(this.pitch, -0.65, 0.9);
      const cosP = Math.cos(clampedPitch);
      camera.position?.set?.(this.x, eyeY, this.z);
      camera.lookAt?.(
        this.x + Math.sin(this.yaw) * cosP * 10.0,
        eyeY + Math.sin(clampedPitch) * 10.0,
        this.z + Math.cos(this.yaw) * cosP * 10.0,
      );
    }

    return { x: this.x, y: eyeY, z: this.z, yaw: this.yaw, pitch: this.pitch };
  }
}

/**
 * Convenience factory matching `src/main.js` Wave 2 integration snippet.
 */
export function createPatrolTourBot(options = {}) {
  return new PatrolTourBot(options);
}

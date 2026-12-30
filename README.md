# Real Sano Walk｜栃木県佐野市 3D街歩きブラウザゲーム

国土地理院の基盤地図情報・標高データ（5m/10m DEM）と OpenStreetMap をベースに、栃木県佐野市の中心市街地を再現したスマートフォン対応 3D 散策ブラウザゲームです。

事前ベイク済みの建物ライティング・キャラクター `.glb`・PBR テクスチャをリポジトリに同梱しているため、GitHub Pages や Vercel では Blender / Rust / GNM 不要で高速にビルド・公開できます。

## 主な散策スポット（行き先ショートカット）

1. **佐野駅南口 駅前通り** — 橋上駅舎・ペデストリアンデッキと駅前ロータリー
2. **佐野市役所前 交差点** — 7階建て市庁舎とケヤキ並木のメインストリート
3. **例幣使街道・大町（ラーメン横丁）** — 青竹手打ち佐野らーめん・いもフライの看板が並ぶ歴史街道
4. **佐野厄除け大師（惣宗寺）前** — 朱塗りの山門・黄金の鐘楼・本堂と石灯籠の参道
5. **城山公園（佐野城跡）** — 駅北口にそびえる標高差約 22m の緑豊かな城跡公園

昼（16:20）・夕（17:25）・夜（19:45）の時間帯切替や、画質クオリティ・通行人密度の変更、環境音のオン/オフにも対応しています。

## 操作方法

### スマートフォン（縦画面・片手/両手対応）
- **左下**：歩くレバー（ドラッグで移動方向と速度を調整）
- **右下**：アクション＆メニュー
  - 丸ボタン：`走る` / `ポーズ` / `ジャンプ`
  - 下段メニュー：`行き先` / `昼（夕・夜）` / `音 オフ` / `設定`
- **画面スワイプ**：カメラの視点移動
- **左上ミニマップ**：タップで縮尺切替

### PC（デスクトップ）
- **ドラッグ**：見渡す
- **WASD**：歩く
- **Shift**：走る
- **Space**：ジャンプ

## 技術スタック

- **地理データ**：国土地理院 基盤地図情報（最適化ベクトルタイル・5m/10m DEM）＋ OpenStreetMap
- **3D レンダリング**：Three.js / Vite（`base: './'` によりルート `/` とサブパス `/<repo>/` の両方で動作）
- **キャラクター**：Google GNM Body v4 ベース、20 ボーン リギング済み GLB（`public/models/`）
- **マテリアル**：MapSynth PBR テクスチャ（`.webp`：`public/textures/mapsynth/`）
- **ライティング・アセット最適化**：Blender 4.0 による建物 AO / 太陽光 exposure 事前計算（`public/data/chunks_*.json`）およびキャラクター・ベイク

## ローカル開発

```bash
npm install
npm run dev      # 開発サーバー起動（http://localhost:5173）
npm run build    # 本番ビルド（dist/ 出力）
npm run preview  # ビルド結果のプレビュー（http://localhost:4173）
```

> 事前ベイク済みアセット（`public/data/*.json`、`public/models/*.glb`、`public/textures/mapsynth/*.webp`）はコミット対象のため、通常の開発やデプロイで `scripts/` 内の再生成スクリプトを実行する必要はありません。

## ワンクリック公開（GitHub Pages / Vercel）

### GitHub Pages（推奨）
1. このリポジトリを GitHub へプッシュします（`main` ブランチ）。
2. GitHub リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択します。
3. `.github/workflows/deploy-pages.yml` が自動実行され、`npm run build` の出力（`dist/`）が HTTPS 公開されます。手動実行（`workflow_dispatch`）も可能です。

### Vercel
1. Vercel の **Add New → Project** からこの GitHub リポジトリをインポートします。
2. `vercel.json` によりフレームワーク（Vite）・ビルドコマンド（`npm run build`）・出力先（`dist`）および `data/`・`models/`・`textures/` のキャッシュヘッダーが自動適用されます。
3. **Deploy** を押すだけで数秒〜十数秒で HTTPS URL が発行されます。

## 出典・クレジット

- 出典：国土地理院 基盤地図情報（最適化ベクトルタイル・5m/10m標高タイル）
- 地図データ：© OpenStreetMap contributors
- ※街並みの一般店舗看板（佐野らーめん・いもフライ等）はすべて架空の演出名称です。

# ブラウザゲーム集

TypeScript と Vite で作ったブラウザゲーム集です。

| URL | 内容 |
| --- | --- |
| `/` | ゲーム一覧 |
| `/games/tetris/` | テトリス |
| `/games/typing/` | 60秒間で星を集めるタイピングゲーム STAR RUSH |
| `/games/apex/` | 6台で海岸コースを3周する3Dカートレース APEX RUSH |

## GitHub Codespaces で起動

```sh
pnpm install
pnpm run dev
```

「ポート」タブで **5173（ゲーム一覧）** の「ブラウザーで開く」を選びます。ローカル環境では <http://localhost:5173/> で開けます。

`pnpm run typecheck` で型チェック、`pnpm run build` で `dist/` に本番用ファイルを出力します。ビルド結果は `pnpm run preview` を実行してポート **4173** で確認できます。

公開時は `dist/` 全体を、ディレクトリURLで `index.html` を返す静的ホストに配置してください。ゲームのURLは、一覧を経由せず直接開けます。

## ゲームを追加する

1. `games/<ゲーム名>/` に `index.html`、TypeScript、CSSをまとめます。`games/typing/` が実装例です。
2. `vite.config.js` の `build.rolldownOptions.input` に新しい `index.html` を追加します。
3. ルートの `index.html` に `./games/<ゲーム名>/` へのカードを追加します。ゲームページから一覧に戻るリンクは `../../` を使います。

## APEX RUSH の操作

WebGL 2 対応ブラウザでプレイできます。↑で加速、↓でブレーキ、左右でステアリング、Esc で一時停止・再開します。WASD でも操作できます。タッチ操作では自動で加速します。

コーナーで左右に曲がりながら Space（タッチ操作では DRIFT）を押し続け、火花がオレンジ色になったら離すとブーストします。路面の青い矢印を踏んでも加速できます。

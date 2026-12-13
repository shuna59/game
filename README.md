# ブロックパズル

元の `tetris.html` を TypeScript と Vite に移植した、キーボードで遊ぶブラウザゲームです。

## GitHub Codespaces で起動

Codespace のターミナルで実行します。

```sh
npm install
npm run dev
```

「ポート」タブで **5173（ブロックパズル）** の「ブラウザーで開く」を選びます。自動転送の通知からも開けます。ローカル環境では <http://localhost:5173> で開けます。

`npm run typecheck` で型チェック、`npm run build` で `dist/` に本番用ファイルを出力します。ビルド結果を確認するには `npm run preview` を実行し、ポート **4173** を開きます。

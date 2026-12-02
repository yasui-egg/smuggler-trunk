# アイコン画像の置き場

- 16×16 か 32×32 の白黒PNG（形を黒か不透明、地を透明にする）。
- 置いたら `src/config.js` の `icons.items.<品>.image`（トランクは `icons.trunks.<種類>.image`）に `assets/icons/ファイル名.png` と書く。
- 画像は形だけ使い、色は `icons.colors` の `ink` で塗られる。`icons.imagePx` の大きさで、ぼかさずに出る。
- 素材を使ったら、作者とライセンスをリポジトリ直下の `CREDITS.md` に書く。

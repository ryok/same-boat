# Same Boat（同じ舟）

同じ seed で描いても、機械ごとに輪郭だけが違う。ページ固有の中身はプロンプトと seed の文字列だけで、絵は見る人の GPU がブラウザの中で描く作品（試作、旧仮題 seed-painting）。[diffusers.js](https://huggingface.co/blog/diffusersjs)（`@huggingface/diffusers@0.0.1-preview.2`）と Bonsai Image（`prism-ml/bonsai-image-ternary-4B-mlx-2bit`、Apache 2.0、revision `2c24c81b`）を使う。ライブラリ約 700KB と重み約 3.9GB は別に読む。

## 作品ページ（index.html）

開くと seed のノイズ（パイプラインと同じ乱数列）が見える。「Paint on this machine」で見る人の GPU が描き、途中の 4 段階を latent の色（`basis.json` の主成分 3 つ）で重ね、最後に完成した絵に溶ける。完成した絵の SHA-256 を、測った 4 つの指紋（M1 Max と RTX 6000 Ada、それぞれ速い経路・通常の経路）と並べ、一致すれば「同じ筆跡」、しなければ「5 つ目の筆跡」と出す。ライブラリは jsDelivr の `0.0.1-preview.2` 固定。

確認（2026-12-19）: Mac の Chrome（unsafe-webgpu オン）で「Apple M1 Max · fast path」と一致、Linux の GPU サーバー（RTX 6000 Ada）の headless Chrome（オフ）で「NVIDIA RTX 6000 Ada · standard path」と一致。どれとも一致しない場合の表示（既知の指紋を書き換えた試験用コピーで、Mac の速い経路）と、幅 390px の見た目も確認した。

## 記録動画（record.js / export.html / still.html）

測った結果（`out/` の latent・最終画像・指紋）だけから描く 39 秒・60fps・音なし。ノイズ → 4 段階（M1 の速い経路の latent）→ 完成 → 4 つの筆跡（2×2）→ M1 速い経路と RTX 通常経路の差 ×8（影）→ 「only the edges move.」。
音は `sound.py`（`out/same-boat-sound.wav`、-16 LUFS）。seed のノイズが段階ごとにこもって和音（A マイナー add9）に変わり、段階の頭で鈴、4 つの筆跡はそれぞれの指紋の先頭バイトで選んだ音、影の場面は和音を 2 つ重ねて片方を最大 1.2Hz ずらした「うなり」。映像と合わせるのは `ffmpeg -i same-boat-<n>-video.mp4 -i same-boat-sound.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k same-boat-<n>.mp4`（`-shortest` は付けない）。
`export.html?w=1080&h=1080&name=same-boat-square`（縦は `h=1920&name=same-boat-portrait`）で `out/same-boat-<name>-video.mp4` に書く。1 枚の確認は `still.html?t=<秒>`。

## 動かし方

```sh
npm install          # 版は package.json で固定
node serve.mjs       # http://127.0.0.1:8790/ （PUT /out/<name> で out/ に保存）
```

`measure.html?seed=0&size=1024&steps=4&tag=<機械と flag>&run=<回>` が決定性の計測ページ。各ステップの packed latent（`[(H/16)(W/16), 128]`）と最終画像の SHA-256、時間、GPU 情報を `out/` に書く。比較は `cmp.py`（下）で。重みのキャッシュは origin ごとなので、ポート 8790 と Chrome のプロファイル（`.chrome-profile/`）は変えない。

## 計測結果（2026-12-19、M1 Max 32GB、Chrome、1024²・4 ステップ・seed 0）

| 条件 | 読み込み | 生成 | 最終画像の SHA-256 |
|---|---|---|---|
| unsafe-webgpu オン 1 回目（初回 DL） | 138s | 56s | d42c0d2c… |
| unsafe-webgpu オン 2 回目 | 6s | 52s | d42c0d2c…（latent もすべて一致） |
| unsafe-webgpu オフ 1・2 回目 | 151s / 5s | 69s / 71s | 8e1d5c10…（2 回は一致） |

- 同じ機械・同じ flag なら、各ステップの latent まで 1 ビットも違わない
- flag を変えると（subgroup-matrix のカーネルを使うかどうか）結果が変わる。latent の最大差はステップごとに 0.013 → 0.032 → 0.13 → 1.31 と広がる（値の大きさは平均 0.7 前後）
- 最終画像は 59% の画素が違うが、平均 1/255。8 段階を超えて違う画素は 0.23%。並べても目では分からない
- 差を 8 倍に強めた画像（`out/diff-unsafe-vs-safe-x8.png`）は、船の輪郭と水面の光だけが浮かぶ「影」になる
- 1 ステップ約 11.4s、VAE 約 6s（記事の M4 Max は 2.76s/ステップ）

## 別の GPU との比較（2026-12-19、Linux サーバーの RTX 6000 Ada、電力上限 180W）

| 組 | 最後の latent の差（RMS） | 画像の差（最大／平均／8 段階超の画素） |
|---|---|---|
| RTX オン ↔ RTX オフ | 1.8e-6 | 1 / 0.000 / 0% |
| M1 オフ ↔ RTX（オン・オフとも） | 5.4e-3 | 47 / 0.08 / 0.02% |
| M1 オン ↔ RTX | 6.7e-2 | 173 / 0.96 / 0.18% |
| M1 オン ↔ M1 オフ | 6.8e-2 | 188 / 1.0 / 0.23% |

- 指紋は 4 通り（M1 オン d42c…／M1 オフ 8e1d…／RTX オン d00d…／RTX オフ 6670…）。どれも同じ機械・同じ設定の 2 回目では完全に一致
- いちばん大きく違うのは M1 の unsafe-webgpu オンだけ。RTX では flag を変えてもほぼ同じで、M1 のオフとも近い。Apple GPU の subgroup-matrix 経路の計算精度が他と違うと推測（未確認）
- 差はどの組でも船の輪郭と光の境目に集まる（`out/diff-m1unsafe-vs-rtx-x8.png`）
- RTX の速さ: オン 32s・オフ 23s（オンのほうが遅い）

### Linux の GPU サーバーでの動かし方

Chrome for Testing（linux64）を `~/seedp` に置き、tmux で headless 起動。Mac から `ssh -f -N -L 9333:127.0.0.1:9333 -R 8790:127.0.0.1:8790 <host>` でつなぎ、`agent-browser --cdp 9333` で操作する（ページと保存先は Mac の serve.mjs）。

```sh
chrome-linux64/chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$HOME/seedp/profile \
  --enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan --disable-vulkan-surface --ignore-gpu-blocklist about:blank
```

`--disable-vulkan-surface` が無いと `--use-angle=vulkan` で GPU プロセスが SEGV、`--use-angle=vulkan` が無いと WebGPU のアダプタが取れない。

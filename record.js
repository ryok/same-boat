// record.js — Same Boat の記録動画。測った結果（out/ の latent・最終画像）だけから、時刻 t（秒）の 1 枚を描く
//   ノイズ → 4 段階 → 完成 → 4 つの筆跡（2×2）→ 2 台の差（×8 の影）→ 結び
//   createWork(canvas) → { render(t), resize(w, h), total }
import { Generator } from './node_modules/@huggingface/diffusers/diffusers.min.js';

const SIDE = 64, D = 128, SIZE = 1024;
const RUNS = [
  { key: 'm1max-unsafe', who: 'Apple M1 Max', path: 'fast path' },
  { key: 'm1max-safe', who: 'Apple M1 Max', path: 'standard path' },
  { key: 'rtx6000-unsafe', who: 'NVIDIA RTX 6000 Ada', path: 'fast path' },
  { key: 'rtx6000-safe', who: 'NVIDIA RTX 6000 Ada', path: 'standard path' },
];
const PROMPT = 'a single paper boat floating on still black water, soft light from above, minimal';
const FONT = 'Menlo, ui-monospace, monospace';

// 場面の区切り（秒）
const T = { title: 0, noise: 3.5, steps: 7, final: 17, grid: 21.5, ghost: 28, end: 34.5, total: 39 };
const STEP_LEN = (T.final - T.steps) / 4;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => ease((t - a) / (b - a));   // a で 0、b で 1

async function loadImage(url) { const im = new Image(); im.src = url; await im.decode(); return im; }

export async function createWork(canvas) {
  const ctx = canvas.getContext('2d');
  const B = await (await fetch('basis.json')).json();
  const pca = (at) => {
    const cv = new OffscreenCanvas(SIDE, SIDE), im = new ImageData(SIDE, SIDE);
    for (let i = 0; i < SIDE * SIDE; i++) {
      for (let k = 0; k < 3; k++) {
        let s = 0; const v = B.vecs[k];
        for (let c = 0; c < D; c++) s += (at(i, c) - B.mean[c]) * v[c];
        im.data[i * 4 + k] = 255 * (s - B.lo[k]) / (B.hi[k] - B.lo[k]);
      }
      im.data[i * 4 + 3] = 255;
    }
    cv.getContext('2d').putImageData(im, 0, 0);
    return cv;
  };
  const noise = new Generator().manual_seed(0).randn(D * SIDE * SIDE);
  const noiseCv = pca((i, c) => noise[c * SIDE * SIDE + i]);
  const lat = new Float32Array(await (await fetch('out/m1max-unsafe-r1-s0.bin')).arrayBuffer());
  const steps = [0, 1, 2, 3].map((k) => pca((i, c) => lat[k * SIDE * SIDE * D + i * D + c]));
  const shas = await Promise.all(RUNS.map(async (r) => (await (await fetch(`out/${r.key}-r1-s0.json`)).json()).image_sha));
  const imgs = await Promise.all(RUNS.map((r) => loadImage(`out/${r.key}-r1-s0.png`)));
  // 影: M1 の速い経路と RTX の通常の経路の差（画素ごとに 3 色の最大差 ×8）
  const px = imgs.map((im) => { const c = new OffscreenCanvas(SIZE, SIZE).getContext('2d'); c.drawImage(im, 0, 0); return c.getImageData(0, 0, SIZE, SIZE).data; });
  const ghost = new OffscreenCanvas(SIZE, SIZE);
  {
    const a = px[0], b = px[3], out = new ImageData(SIZE, SIZE);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const d = Math.max(Math.abs(a[i * 4] - b[i * 4]), Math.abs(a[i * 4 + 1] - b[i * 4 + 1]), Math.abs(a[i * 4 + 2] - b[i * 4 + 2]));
      out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = Math.min(255, d * 8); out.data[i * 4 + 3] = 255;
    }
    ghost.getContext('2d').putImageData(out, 0, 0);
  }

  let W = 1080, H = 1080;
  function resize(w, h) { W = canvas.width = w; H = canvas.height = h; }

  function text(s, x, y, size, alpha, { color = '216,216,220', align = 'left', spacing = 0 } = {}) {
    if (alpha <= 0) return;
    ctx.font = `${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
    ctx.fillStyle = `rgba(${color},${alpha})`; ctx.fillText(s, x, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  // 長い行は幅で折り返す
  function wrap(s, x, y, size, alpha, maxW, lh = 1.45, opt = {}) {
    ctx.font = `${size}px ${FONT}`;
    const words = s.split(' '); let line = '', yy = y;
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (ctx.measureText(next).width > maxW && line) { text(line, x, yy, size, alpha, opt); line = w; yy += size * lh; } else line = next;
    }
    text(line, x, yy, size, alpha, opt);
    return yy;
  }
  function draw(src, x, y, s, alpha, smooth = true) {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha; ctx.imageSmoothingEnabled = smooth; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, s, s); ctx.globalAlpha = 1;
  }

  function render(t) {
    ctx.fillStyle = '#08080a'; ctx.fillRect(0, 0, W, H);
    const portrait = H > W * 1.2;
    const S = Math.round(portrait ? W * 0.86 : Math.min(W * 0.74, H * 0.74));
    const X = (W - S) / 2, Y = portrait ? Math.round(H * 0.2) : Math.round(H * 0.07);
    const cap = Y + S + (portrait ? 70 : 46), fs = Math.round(W * (portrait ? 0.026 : 0.021)), M = X;
    const caption = (s, a, sub) => {
      wrap(s, M, cap, fs, a, S);
      if (sub) wrap(sub, M, cap + fs * 1.7, Math.round(fs * 0.85), a * 0.6, S);
    };
    const out = 1 - ramp(t, T.total - 1.5, T.total);   // 最後に全体を暗く

    // 1. 題
    const aTitle = ramp(t, 0.3, 1.5) * (1 - ramp(t, T.noise - 0.6, T.noise + 0.4));
    text('SAME BOAT', W / 2, H / 2 - fs, Math.round(fs * 1.6), aTitle, { align: 'center', spacing: fs * 0.5 });
    text(`"${PROMPT}"`.slice(0, 200), W / 2, H / 2 + fs * 1.6, Math.round(fs * 0.62), aTitle * 0.7 * ramp(t, 1.2, 2.2), { align: 'center' });
    text('seed 0 · 1024×1024 · 4 steps', W / 2, H / 2 + fs * 3, Math.round(fs * 0.62), aTitle * 0.5 * ramp(t, 1.6, 2.6), { align: 'center' });

    // 2〜4. ノイズ → 4 段階 → 完成（1 枚の枠）
    if (t >= T.noise - 0.5 && t < T.grid + 1) {
      const a0 = ramp(t, T.noise - 0.3, T.noise + 1);
      draw(noiseCv, X, Y, S, a0);
      for (let k = 0; k < 4; k++) draw(steps[k], X, Y, S, ramp(t, T.steps + k * STEP_LEN, T.steps + k * STEP_LEN + 1.4));
      draw(imgs[0], X, Y, S, ramp(t, T.final, T.final + 2.6));
      if (t < T.steps) caption('seed 0: the noise every machine starts from', a0 * (1 - ramp(t, T.steps - 0.4, T.steps)));
      else if (t < T.final) {
        const k = Math.min(3, Math.floor((t - T.steps) / STEP_LEN));
        const a = ramp(t, T.steps + k * STEP_LEN, T.steps + k * STEP_LEN + 0.5) * (1 - ramp(t, T.steps + (k + 1) * STEP_LEN - 0.3, T.steps + (k + 1) * STEP_LEN));
        caption(`denoising, step ${k + 1} of 4`, a, k === 0 ? 'in a browser tab, on the GPU of this machine (diffusers.js, WebGPU)' : null);
      } else caption('painted on Apple M1 Max', ramp(t, T.final + 1, T.final + 2) * (1 - ramp(t, T.grid - 0.4, T.grid)), 'Chrome, fast path');
    }

    // 5. 4 つの筆跡（1 枚 → 2×2 に分かれる）
    if (t >= T.grid && t < T.ghost + 0.8) {
      const g = ramp(t, T.grid, T.grid + 1.2), gap = Math.round(S * 0.02), s2 = (S - gap) / 2;
      const aOut = 1 - ramp(t, T.ghost - 0.4, T.ghost + 0.6);
      for (let i = 0; i < 4; i++) {
        const cx = X + (i % 2) * (s2 + gap), cy = Y + Math.floor(i / 2) * (s2 + gap);
        const s = S + (s2 - S) * g, x = X + (cx - X) * g, y = Y + (cy - Y) * g;
        draw(imgs[i], x, y, s, (i === 0 ? 1 : g) * aOut);
        const la = ramp(t, T.grid + 1.2 + i * 0.5, T.grid + 1.8 + i * 0.5) * aOut;
        const ls = Math.round(fs * 0.62);
        ctx.fillStyle = `rgba(0,0,0,${0.55 * la})`; ctx.fillRect(x, y + s - ls * 3.6, s, ls * 3.6);
        text(`${RUNS[i].who} · ${RUNS[i].path}`, x + ls, y + s - ls * 2, ls, la);
        text(shas[i].slice(0, 16) + '…', x + ls, y + s - ls * 0.7, ls, la, { color: '255,207,107' });
      }
      caption('same prompt, same seed: four fingerprints', ramp(t, T.grid + 1.5, T.grid + 2.5) * aOut,
        'on one machine and one path, every run is identical, bit for bit');
    }

    // 6. 影
    if (t >= T.ghost - 0.2 && t < T.end + 0.5) {
      const a = ramp(t, T.ghost - 0.2, T.ghost + 0.8) * (1 - ramp(t, T.end - 0.5, T.end + 0.3));
      const gh = ramp(t, T.ghost + 1.6, T.ghost + 4);
      draw(imgs[0], X, Y, S, a * (1 - gh));
      draw(ghost, X, Y, S, a * gh);
      caption('where two machines disagree', a * ramp(t, T.ghost + 1.6, T.ghost + 2.6),
        'M1 Max (fast path) vs RTX 6000 Ada (standard path), difference ×8. Side by side, the eye cannot tell them apart');
    }

    // 7. 結び
    const aEnd = ramp(t, T.end, T.end + 1);
    text('only the edges move.', W / 2, H / 2 - fs * 0.4, fs, aEnd * out, { align: 'center' });
    text('SAME BOAT', W / 2, H / 2 + fs * 2.4, Math.round(fs * 1.1), ramp(t, T.end + 1.2, T.end + 2.2) * out, { align: 'center', spacing: fs * 0.4 });
  }

  return { render, resize, total: T.total };
}

"""sound.py — Same Boat の記録動画の音（39 秒、48kHz ステレオ）。場面の時刻は record.js の T と同じ

  ノイズ  : seed のノイズの場面で鳴り始めるピンクノイズ。4 段階で、拡散の残りノイズ（1 → 0.75 → 0.5 → 0.25 → 0）に合わせて
            小さく・こもっていき、代わりに和音（A のマイナー add9）が浮かぶ。段階の頭ごとに小さな鈴
  4 つの筆跡: 名前と指紋が出る時刻に、それぞれの指紋の先頭バイトから選んだ音を 1 つずつ鳴らす
  影      : 和音を 2 つ重ね、片方だけを少しずつずらす（最大 1.2Hz）。ほぼ同じ 2 台の差が「うなり」として聞こえる
  結び    : うなりが残ったまま消える
使い方: uv run --with numpy --with soundfile --with pyloudnorm python sound.py → out/same-boat-sound.wav
"""
import json

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import lfilter

SR = 48000
T = dict(title=0, noise=3.5, steps=7, final=17, grid=21.5, ghost=28, end=34.5, total=39)
STEP_LEN = (T['final'] - T['steps']) / 4
N = int(T['total'] * SR)
t = np.arange(N) / SR
rng = np.random.default_rng(0)


def ramp(a, b):
    x = np.clip((t - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


# ── ノイズ: ピンクノイズを 1 極の低域通過で、段階ごとにこもらせる ──
white = rng.standard_normal((N, 2))
b = np.array([0.049922035, -0.095993537, 0.050612699, -0.004408786])
a = np.array([1, -2.494956002, 2.017265875, -0.522189400])
pink = lfilter(b, a, white, axis=0)
pink /= np.abs(pink).max()

# 残りノイズ σ: ノイズの場面は 1、各段階の頭でそこへ向かって下がる（4 段階で 0.75, 0.5, 0.25, 0）
sigma = np.ones(N)
for k in range(4):
    s0 = T['steps'] + k * STEP_LEN
    sigma -= 0.25 * ramp(s0, s0 + 1.4)
cut = 300 + 9000 * sigma ** 2                       # 低域通過の周波数（Hz）
alpha = 1 - np.exp(-2 * np.pi * cut / SR)
noise = np.zeros_like(pink)
y = np.zeros(2)
for i in range(N):                                  # 時変 1 極フィルタ
    y += alpha[i] * (pink[i] - y)
    noise[i] = y
noise /= np.abs(noise).max()
noise_amp = 0.5 * ramp(T['noise'] - 0.3, T['noise'] + 1.0) * (0.15 + 0.85 * sigma) * (1 - ramp(T['final'], T['final'] + 3))

# ── 和音: A マイナー add9（A2 E3 B3 C4 E4）。σ が下がるほど浮かぶ ──
CHORD = [45, 52, 59, 60, 64]


def pad(detune=0.0, pan=0.0):
    out = np.zeros((N, 2))
    for j, m in enumerate(CHORD):
        f = hz(m)
        ph = 2 * np.pi * np.cumsum(f + detune * (1 + j * 0.15) * np.ones(N)) / SR   # detune は数か、時刻ごとの配列
        x = np.sin(ph + j) + 0.25 * np.sin(2 * ph + j * 2)   # 少しだけ倍音
        g = 1 / (1 + j * 0.35)
        out[:, 0] += x * g * np.cos((pan + 1) * np.pi / 4)
        out[:, 1] += x * g * np.sin((pan + 1) * np.pi / 4)
    return out / len(CHORD)


chord_amp = 0.55 * (1 - sigma) ** 1.5 * (1 - ramp(T['total'] - 3.0, T['total'] - 0.2))
# 影: 2 つ目の和音を重ね、ずれを 0 → 1.2Hz へ
det = 1.2 * ramp(T['ghost'] + 1.6, T['ghost'] + 4)
two = ramp(T['ghost'] + 1.0, T['ghost'] + 2.0)
chords = pad(0.0, -0.35) * chord_amp[:, None] * (1 - 0.5 * two)[:, None] + pad(det, 0.35) * (chord_amp * 0.5 * two)[:, None]

# ── 鈴: 段階の頭ごと（高い音で、短く） ──
def bell(at, midi, amp, pan=0.0, dec=1.6):
    out = np.zeros((N, 2))
    i0 = int(at * SR)
    n = min(N - i0, int(dec * 4 * SR))
    tt = np.arange(n) / SR
    f = hz(midi)
    x = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * f * 2.76 * tt) * np.exp(-tt * 3)) * np.exp(-tt / dec) * np.minimum(1, tt / 0.004)
    out[i0:i0 + n, 0] += x * amp * np.cos((pan + 1) * np.pi / 4)
    out[i0:i0 + n, 1] += x * amp * np.sin((pan + 1) * np.pi / 4)
    return out


bells = np.zeros((N, 2))
for k in range(4):
    bells += bell(T['steps'] + k * STEP_LEN, [76, 79, 81, 84][k], 0.10 + 0.03 * k, pan=(-0.3, 0.3, -0.15, 0.15)[k])
bells += bell(T['final'] + 0.2, 69, 0.16, dec=3.0)

# ── 4 つの筆跡: 指紋の先頭バイトで A マイナー・ペンタトニックの音を選ぶ（ラベルが出る時刻に） ──
PENTA = [69, 72, 74, 76, 79, 81, 84, 86]
keys = ['m1max-unsafe', 'm1max-safe', 'rtx6000-unsafe', 'rtx6000-safe']
fp_notes = []
for i, k in enumerate(keys):
    sha = json.load(open(f'out/{k}-r1-s0.json'))['image_sha']
    m = PENTA[int(sha[:2], 16) % len(PENTA)]
    fp_notes.append((k, sha[:2], m))
    bells += bell(T['grid'] + 1.2 + i * 0.5, m, 0.13, pan=(-0.5, 0.5, -0.5, 0.5)[i], dec=2.2)

mix = noise * noise_amp[:, None] + chords + bells
mix[:int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))[:, None]
meter = pyln.Meter(SR)
loud = meter.integrated_loudness(mix)
mix = pyln.normalize.loudness(mix, loud, -16.0)
peak = np.abs(mix).max()
if peak > 0.89:                                     # -1 dBFS を超えたら下げる
    mix *= 0.89 / peak
sf.write('out/same-boat-sound.wav', mix.astype(np.float32), SR, subtype='PCM_24')
print('fingerprint notes', fp_notes)
print(f'loudness {meter.integrated_loudness(mix):.1f} LUFS, peak {20*np.log10(np.abs(mix).max()):.2f} dBFS, {len(mix)/SR:.3f}s')

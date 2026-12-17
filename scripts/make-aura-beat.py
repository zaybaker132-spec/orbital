# Original phonk-style beat for the "aura" TikTok edit (no samples, all synthesized).
#   python3 scripts/make-aura-beat.py [out.wav]
# 140 BPM. 2-bar intro (pad + riser), drop at bar 3, 6 bars of drop, then a 808 tail.
import sys, numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 48000
BPM = 140
BEAT = 60 / BPM
BAR = 4 * BEAT
DROP = 2 * BAR                 # 3.43 s
END = DROP + 6 * BAR           # 13.71 s
TOTAL = END + 1.6 * BAR        # ~16.5 s
N = int(TOTAL * SR)
rng = np.random.default_rng(7)
mix = np.zeros((N, 2))

def at(t): return int(t * SR)
def add(sig, t, gain=1.0, pan=0.0):
    i = at(t); j = min(N, i + len(sig))
    if i >= N: return
    s = sig[: j - i] * gain
    mix[i:j, 0] += s * (1 - max(0, pan)); mix[i:j, 1] += s * (1 + min(0, pan))
def env(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
def bp(x, lo, hi): return sosfilt(butter(2, [lo, hi], "bandpass", fs=SR, output="sos"), x)
def lp(x, f): return sosfilt(butter(2, f, "lowpass", fs=SR, output="sos"), x)
def hp(x, f): return sosfilt(butter(2, f, "highpass", fs=SR, output="sos"), x)

def kick():
    n = at(0.45); t = np.arange(n) / SR
    f = 45 + 140 * np.exp(-t / 0.03)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.18)
    return np.tanh(s * 3) * 0.9
def b808(freq, dur, slide_to=None):
    n = at(dur); t = np.arange(n) / SR
    f = np.full(n, freq) if slide_to is None else freq + (slide_to - freq) * np.minimum(1, t / (dur * 0.6)) ** 2
    s = np.sin(2 * np.pi * np.cumsum(f) / SR)
    s = np.tanh(s * 4.5) * np.minimum(1, t / 0.004) * np.exp(-t / (dur * 0.9))
    return lp(s, 900) * 0.8
def snare():
    n = at(0.25); t = np.arange(n) / SR
    noise = bp(rng.standard_normal(n), 1500, 9000) * np.exp(-t / 0.07)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.04)
    return np.tanh((noise * 0.7 + body * 0.6) * 1.6) * 0.55
def hat(open_=False):
    n = at(0.2 if open_ else 0.05); t = np.arange(n) / SR
    return hp(rng.standard_normal(n), 7000) * np.exp(-t / (0.06 if open_ else 0.012)) * 0.22
def cowbell(freq, dur=0.32):
    n = at(dur); t = np.arange(n) / SR
    sq = lambda f: np.sign(np.sin(2 * np.pi * f * t))
    s = (sq(freq) + sq(freq * 1.4836)) * 0.5
    s = bp(s, 500, 4000) * env(n, 0.001, 0.09)
    return np.tanh(s * 2.2) * 0.33

# Notes (E minor phonk): cowbell melody per bar, 16th steps
E4, G4, A4, B4, D5, E5 = 329.6, 392.0, 440.0, 493.9, 587.3, 659.3
melody = [E5, 0, B4, 0, D5, 0, B4, A4, 0, G4, 0, A4, B4, 0, E4, 0]
melody2 = [E5, 0, B4, 0, D5, 0, E5, 0, G4, 0, A4, 0, B4, A4, G4, 0]
S16 = BEAT / 4

# Intro: dark pad + riser
n = at(DROP + 0.2); t = np.arange(n) / SR
pad = sum(np.sin(2 * np.pi * f * t + p) for f, p in [(82.4, 0), (123.5, 1.0), (164.8, 2.0), (196.0, 0.5), (247.0, 1.7)])
pad = lp(pad * (0.5 + 0.5 * np.sin(2 * np.pi * 0.35 * t)), 1200) * np.minimum(1, t / 1.2) * 0.09
add(pad, 0)
riser = hp(rng.standard_normal(n), 2000) * (t / t[-1]) ** 3 * 0.25
add(riser, 0)
# intro cowbell, filtered and quiet (bar 2)
for i, f in enumerate(melody):
    if f: add(lp(cowbell(f), 1500), BAR + i * S16, 0.6)
# sub drop right at the drop
add(b808(55, 1.4, 30), DROP, 1.0)

# Drop: 6 bars
for bar in range(6):
    b0 = DROP + bar * BAR
    mel = melody if bar % 2 == 0 else melody2
    for i, f in enumerate(mel):
        if f: add(cowbell(f), b0 + i * S16, 1.0, pan=0.25 if i % 2 else -0.25)
    for k in [0, 2.5]: add(kick(), b0 + k * BEAT, 1.0)
    if bar % 2 == 1: add(kick(), b0 + 3.25 * BEAT, 0.8)
    for k in [1, 3]: add(snare(), b0 + k * BEAT, 1.0)
    # hats: 8ths with triplet rolls on beat 4
    for k in range(8):
        add(hat(), b0 + k * BEAT / 2, 1.0, pan=0.4)
    if bar % 2 == 1:
        for k in range(6): add(hat(), b0 + 3 * BEAT + k * BEAT / 6, 0.8, pan=0.4)
    add(hat(True), b0 + 1.5 * BEAT, 0.8, pan=-0.3)
    # 808 line
    roots = [41.2, 41.2, 49.0, 36.7]   # E1 E1 G1 D1
    r = roots[bar % 4]
    add(b808(r, BEAT * 2.4), b0, 1.0)
    add(b808(r, BEAT * 1.4, r * 1.5 if bar % 2 else None), b0 + 2.5 * BEAT, 0.9)

# Outro: one long 808 + filtered cowbell echo
add(b808(41.2, 2.4, 30), END, 1.0)
add(kick(), END, 1.0)
for i, f in enumerate(melody[:8]):
    if f: add(lp(cowbell(f), 1200), END + i * S16, 0.5 * (1 - i / 8))
n = N - at(END); t = np.arange(n) / SR
add(lp(sum(np.sin(2 * np.pi * f * t) for f in (82.4, 123.5, 196.0)), 900) * np.exp(-t / 1.5) * 0.08, END)

# Master: gentle glue + limiter
mix = np.tanh(mix * 1.3) / np.tanh(1.3)
mix /= np.max(np.abs(mix)) * 1.08
fade = np.ones(N); fl = at(0.8); fade[-fl:] = np.linspace(1, 0, fl)
mix *= fade[:, None]
out = sys.argv[1] if len(sys.argv) > 1 else "marketing/brand/audio/aura-beat.wav"
wavfile.write(out, SR, (mix * 32767).astype(np.int16))
print(out, f"{TOTAL:.2f}s drop={DROP:.3f} end={END:.3f} beat={BEAT:.4f}")

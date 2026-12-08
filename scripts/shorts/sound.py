# Stage "sound": voice.wav + words.json + shots.json -> mix.wav (48 kHz stereo, exactly the video's length).
#   .venv/Scripts/python scripts/shorts/sound.py <short> [--lufs -15]
# Everything is synthesized here: effects from the story's event table (story.ts SFX, plus a whoosh on every camera
# glide), and an original score that follows the story's mood map (story.ts MUSIC). The music is ducked under the
# voice from the word timings, not from the audio. Levels: voice untouched; music bed 10 LU under the voice (the
# "+3 dB" standard); effects 6 dB under their designed level. The sum is brought to the target loudness and limited
# to -1 dBTP. Also writes stem_voice/music/sfx.wav and cues.md. Run shots.mts first; re-run after any timing change.
import argparse, json, subprocess, sys, wave
from pathlib import Path
import numpy as np
from scipy import signal

SR = 48000
ROOT = Path(__file__).resolve().parents[2]
rng = np.random.default_rng(7)
n_ = lambda sec: int(round(sec * SR))
db = lambda d: 10 ** (d / 20)

def sos(kind, f, order=2):
    return signal.butter(order, np.asarray(f) / (SR / 2), kind, output="sos")
filt = lambda x, kind, f, order=2: signal.sosfilt(sos(kind, f, order), x)
def env(n, a=0.005, r=0.1, curve=4.0):
    t = np.arange(n) / SR; e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-curve * np.maximum(0, t - a) / max(r, 1e-3)); return e
def fades(x, a=0.15, r=0.25):
    n = len(x); e = np.ones(n); na, nr = min(n // 2, n_(a)), min(n // 2, n_(r))
    e[:na] = np.linspace(0, 1, na); e[n - nr:] = np.linspace(1, 0, nr); return x * e
noise = lambda n: rng.standard_normal(n)
def brown(n):
    x = np.cumsum(noise(n)); x = filt(x, "highpass", 25); return x / (np.abs(x).max() + 1e-9)
def sweep(f0, f1, n): return np.sin(2 * np.pi * np.cumsum(np.geomspace(f0, f1, n)) / SR)

# ---------------- effects ----------------
def thud(_):
    n = n_(0.5); return sweep(95, 38, n) * env(n, 0.003, 0.16) + 0.25 * filt(noise(n), "lowpass", 900) * env(n, 0.001, 0.03)
def splash(_):
    n = n_(1.1); body = filt(noise(n), "bandpass", [700, 6500]) * env(n, 0.012, 0.3, 3)
    return 0.8 * body + 0.5 * sweep(140, 55, n) * env(n, 0.004, 0.12) + 0.3 * filt(noise(n), "highpass", 5000) * env(n, 0.06, 0.4, 3)
def whoosh(_):
    n = n_(0.5); x = noise(n); t = np.linspace(0, 1, n); out = np.zeros(n)
    for k, fc in enumerate(np.geomspace(350, 2600, 6)):
        w = np.exp(-((t - (0.25 + 0.1 * k)) ** 2) / 0.02); out += filt(x, "bandpass", [fc * 0.75, fc * 1.3]) * w
    return 0.5 * out
def creak(_):
    n = n_(1.0); t = np.arange(n) / SR; f = 150 + 40 * np.sin(2 * np.pi * 1.7 * t) + 30 * t
    x = signal.sawtooth(2 * np.pi * np.cumsum(f) / SR) * (0.6 + 0.4 * np.sin(2 * np.pi * 23 * t))
    return 0.5 * filt(x, "bandpass", [220, 1900]) * fades(np.ones(n), 0.08, 0.5)
def clunk(_):
    n = n_(0.45); t = np.arange(n) / SR
    x = sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t * d) for f, a, d in [(212, 1, 14), (487, 0.7, 18), (911, 0.5, 24), (1630, 0.3, 30), (2750, 0.2, 40)])
    return 0.5 * x + 0.5 * thud(0)[:n]
def bubbles(_):
    n = n_(1.2); out = np.zeros(n)
    for k in range(9):
        m = n_(0.07); i = int(rng.uniform(0, n - m)); f0 = rng.uniform(350, 900); out[i:i + m] += sweep(f0, f0 * 1.9, m) * np.hanning(m) * 0.5
    return out
def pop(_):
    n = n_(0.5); m = n_(0.09); x = np.zeros(n); x[:m] = sweep(240, 880, m) * np.hanning(m); return x + 0.35 * splash(0)[:n]
def boing(_):
    n = n_(0.6); t = np.arange(n) / SR; f = 520 * np.exp(-1.4 * t) * (1 + 0.08 * np.sin(2 * np.pi * 15 * t)); return 0.6 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.004, 0.3, 3)
def tink(_):
    n = n_(0.7); t = np.arange(n) / SR; return 0.4 * sum(np.sin(2 * np.pi * f * t) * np.exp(-t * d) for f, d in [(1760, 7), (2637, 9), (3520, 12)])
def roar(sec):
    n = n_(sec); return 0.9 * filt(brown(n), "lowpass", 500) + 0.22 * filt(noise(n), "bandpass", [600, 3500]) * (0.8 + 0.2 * np.sin(2 * np.pi * 0.7 * np.arange(n) / SR))
def stream(sec):
    n = n_(sec); t = np.arange(n) / SR; return 0.28 * filt(noise(n), "bandpass", [1400, 7500]) * (0.85 + 0.15 * np.sin(2 * np.pi * 9 * t + 3 * np.sin(2 * np.pi * 0.6 * t)))
def lap(sec):
    n = n_(sec); t = np.arange(n) / SR; return 0.16 * filt(noise(n), "bandpass", [300, 2200]) * (0.35 + 0.65 * np.maximum(0, np.sin(2 * np.pi * 0.45 * t)) ** 2)
def drone(sec):
    n = n_(sec); t = np.arange(n) / SR; return 0.2 * (np.sin(2 * np.pi * 55 * t) + 0.5 * np.sin(2 * np.pi * 82.5 * t + np.sin(2 * np.pi * 0.2 * t))) + 0.05 * filt(noise(n), "lowpass", 300)
def drill(sec):
    n = n_(sec); t = np.arange(n) / SR; x = signal.sawtooth(2 * np.pi * 58 * t) + 0.5 * signal.sawtooth(2 * np.pi * 117.5 * t); return 0.22 * filt(x, "lowpass", 900) * (0.75 + 0.25 * np.sin(2 * np.pi * 13 * t))
def steps(sec):
    n = n_(sec); out = np.zeros(n); i = 0
    while i < n - n_(0.2):
        m = n_(0.12); out[i:i + m] += 0.5 * sweep(120, 60, m) * env(m, 0.002, 0.04) * rng.uniform(0.6, 1) + 0.1 * filt(noise(m), "highpass", 2000) * env(m, 0.001, 0.02); i += n_(rng.uniform(0.07, 0.13))
    return out
FX = dict(thud=thud, splash=splash, whoosh=whoosh, creak=creak, clunk=clunk, bubbles=bubbles, pop=pop, boing=boing, tink=tink, roar=roar, stream=stream, lap=lap, drone=drone, drill=drill, steps=steps)

def place(buf, x, at, pan=0.0):
    i = n_(at); x = x[: max(0, buf.shape[0] - i)]
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[i:i + len(x), 0] += x * l * 1.414; buf[i:i + len(x), 1] += x * r * 1.414

def sfx_stem(meta, N, fps):
    buf = np.zeros((N, 2)); cues = []
    events = list(meta["sfx"]) + [{"f": f, "kind": "whoosh", "gain": 0.5} for f in meta["glides"]]
    for k, e in enumerate(sorted(events, key=lambda e: e["f"])):
        g = e.get("gain", 1.0)
        if "to" in e:
            sec = (e["to"] - e["f"]) / fps; x = FX[e["kind"]](sec); x = fades(x * np.linspace(g, e.get("gainTo", g), len(x)), 0.2, 0.35)
        else:
            x = FX[e["kind"]](0) * g
        place(buf, x, e["f"] / fps, pan=0.0 if "to" in e else 0.35 * np.sin(k * 2.4))
        cues.append(f"| {e['f']} | {e['f'] / fps:.2f} | {e['kind']} | {'loop to ' + str(e['to']) if 'to' in e else 'one-shot'} | {g:.2f} |")
    return buf, cues

# ---------------- music ----------------
NOTE = lambda semis: 220.0 * 2 ** (semis / 12)        # semitones from A3
MOODS = {  # tempo is shared (112 bpm) so sections join on the beat; chords are semitone triads from A3
    "hook":    dict(chords=[[0, 3, 7], [5, 8, 12], [-2, 2, 5], [-4, 0, 3]], pluck=1.0, bass=1.0, pad=0.5, hat=0.8, pattern=[0, 2, 1, 2, 0, 2, 1, 2]),
    "calm":    dict(chords=[[3, 7, 10], [-2, 2, 5], [0, 3, 7], [5, 8, 12]], pluck=0.7, bass=0.6, pad=0.7, hat=0.0, pattern=[0, None, 1, None, 2, None, 1, None]),
    "build":   dict(chords=[[0, 3, 7], [0, 3, 8], [-2, 2, 5], [-1, 2, 7]], pluck=0.9, bass=0.9, pad=0.6, hat=0.6, pattern=[0, 1, 2, 1, 0, 1, 2, 1]),
    "chaos":   dict(chords=[[0, 3, 7], [1, 5, 8], [0, 3, 7], [-2, 1, 5]], pluck=1.0, bass=1.1, pad=0.7, hat=1.0, pattern=[0, 2, 1, 2, 0, 2, 1, 2]),
    "mystery": dict(chords=[[0, 3, 7], [-4, 0, 3], [-5, -2, 2], [-4, 0, 3]], pluck=0.5, bass=0.7, pad=1.0, hat=0.0, pattern=[0, None, None, 2, None, 1, None, None]),
    "play":    dict(chords=[[3, 7, 10], [5, 8, 12], [-2, 2, 5], [3, 7, 10]], pluck=1.0, bass=0.7, pad=0.3, hat=0.5, pattern=[0, 2, None, 1, 2, None, 0, 2]),
    "warm":    dict(chords=[[3, 7, 10], [-2, 2, 5], [5, 8, 12], [3, 7, 10]], pluck=0.8, bass=0.8, pad=0.9, hat=0.3, pattern=[0, 1, 2, 1, 0, 1, 2, None]),
}
def pluck(f, sec=0.5):
    n = n_(sec); t = np.arange(n) / SR; return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t * 22) + 0.12 * np.sin(2 * np.pi * 2 * f * t)) * np.exp(-t * 7.5) * np.minimum(1, t * 400)
def bass(f, sec):
    n = n_(sec); t = np.arange(n) / SR; return (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2 * f * t)) * np.minimum(1, t * 80) * np.exp(-t * 2.2)
def pad(freqs, sec):
    n = n_(sec); t = np.arange(n) / SR; x = sum(signal.sawtooth(2 * np.pi * f * (1 + d) * t) for f in freqs for d in (-0.004, 0.004))
    return fades(filt(x, "lowpass", 1100) / (2 * len(freqs)), 0.25, 0.4)
def hat(): n = n_(0.05); return filt(noise(n), "highpass", 7000) * env(n, 0.001, 0.02)

def music_stem(meta, N, fps):
    buf = np.zeros((N, 2)); beat = 60 / 112; eighth = beat / 2; bar = 4 * beat
    mood_at = lambda t: [m["mood"] for m in meta["music"] if m["f"] / fps <= t + 1e-6][-1]
    b, t = 0, 0.0
    while t < N / SR:
        m = MOODS[mood_at(t)]; ch = m["chords"][b % 4]
        place(buf, 0.20 * m["pad"] * pad([NOTE(s) for s in ch], bar + 0.3), t)
        for half in (0, 2): place(buf, 0.42 * m["bass"] * bass(NOTE(ch[0] - 24), 2 * beat * 0.95), t + half * beat)
        for i, step in enumerate(m["pattern"]):
            if step is not None: place(buf, 0.26 * m["pluck"] * pluck(NOTE(ch[step] + (12 if i % 4 == 2 else 0))), t + i * eighth, pan=0.3 * (-1) ** i)
            if m["hat"] and i % 2 == 1: place(buf, 0.07 * m["hat"] * hat(), t + i * eighth, pan=0.4)
        t += bar; b += 1
    out = np.stack([fades(buf[:, c], 0.05, 1.2) for c in (0, 1)], 1)
    return out

# ---------------- mix ----------------
def read_wav(p):
    with wave.open(str(p), "rb") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768; sr, ch = w.getframerate(), w.getnchannels()
    x = x.reshape(-1, ch).mean(1)
    return signal.resample_poly(x, SR, sr) if sr != SR else x
def write_wav(p, x):
    with wave.open(str(p), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
def lufs(p):
    e = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(p), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    tail = e[e.rfind("Summary:"):]
    val = lambda key: float(next(l for l in tail.splitlines() if l.strip().startswith(key)).split(":")[1].split()[0])
    return val("I:"), val("Peak:")
def measure(x, tmp):
    write_wav(tmp, x); return lufs(tmp)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("short"); ap.add_argument("--lufs", type=float, default=-15.0); a = ap.parse_args()
    d = ROOT / "data/shorts" / a.short
    meta = json.loads((d / "shots.json").read_text()); words = json.loads((d / "words.json").read_text())["words"]
    fps, N = meta["fps"], n_(meta["total"] / meta["fps"]); tmp = d / "_tmp.wav"
    v = read_wav(d / "voice.wav"); voice = np.zeros((N, 2)); m = min(N, len(v)); voice[:m, 0] = voice[:m, 1] = v[:m]
    v_i, _ = measure(voice, tmp)
    music = music_stem(meta, N, fps); sfx, cues = sfx_stem(meta, N, fps)
    # duck the music 3 dB while a word is spoken (key = word times, smoothed), then set the bed 10 LU under the voice
    key = np.zeros(N)
    for w in words: key[n_(w["t0"]):n_(w["t1"]) + n_(0.12)] = 1
    key = signal.sosfiltfilt(sos("lowpass", 6), key)
    music *= (db(-3.0) ** np.clip(key, 0, 1))[:, None]
    m_i, _ = measure(music, tmp); music *= db((v_i - 10.0) - m_i)
    # effects: designed so the loudest hit peaks at the voice's peak, then the standard -6 dB
    sfx *= np.abs(voice).max() / (np.abs(sfx).max() + 1e-9) * db(-6.0)
    mix = voice + music + sfx
    i0, _ = measure(mix, tmp); mix *= db(a.lufs - i0)
    write_wav(tmp, mix)  # look-ahead limiter to -1 dBTP, then cut to the exact length again
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(tmp), "-af", f"alimiter=limit={db(-1.2):.4f}:attack=5:release=60:level=disabled,apad,atrim=end_sample={N}", "-ar", str(SR), "-c:a", "pcm_s16le", str(d / "mix.wav")], check=True)
    g = db(a.lufs - i0)
    for name, stem in (("voice", voice), ("music", music), ("sfx", sfx)): write_wav(d / f"stem_{name}.wav", stem * g)
    f_i, f_pk = lufs(d / "mix.wav"); mu_i, _ = lufs(d / "stem_music.wav"); vo_i, _ = lufs(d / "stem_voice.wav"); sf_i, _ = lufs(d / "stem_sfx.wav")
    tmp.unlink(missing_ok=True)
    with wave.open(str(d / "mix.wav"), "rb") as w: frames = w.getnframes()
    report = [f"# Sound cues: {a.short}", "", f"- Length: {frames} samples = {frames / SR:.3f} s (video: {meta['total']} frames = {meta['total'] / fps:.3f} s)",
              f"- Mix: {f_i:.1f} LUFS integrated, true peak {f_pk:.1f} dBFS (target {a.lufs} LUFS, -1 dBTP)", f"- Stems: voice {vo_i:.1f} LUFS, music {mu_i:.1f} LUFS ({mu_i - vo_i:+.1f} LU vs voice), effects {sf_i:.1f} LUFS",
              "", "## Music", "", "| frame | mood |", "|---|---|", *[f"| {m['f']} | {m['mood']} |" for m in meta["music"]], "", "## Effects", "", "| frame | s | kind | type | gain |", "|---|---|---|---|---|", *cues]
    (d / "cues.md").write_text("\n".join(report) + "\n", encoding="utf-8")
    print("\n".join(report[2:5]))

if __name__ == "__main__":
    sys.exit(main())

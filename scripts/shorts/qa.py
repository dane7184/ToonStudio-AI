# Adapted from claude-animated-shorts (templates/scripts/short_qa.py), MIT, Copyright (c) 2026 Mr omi.
# Frame-by-frame QA of a rendered vertical short (every frame at 30 fps): specs, loudness, per-frame luma / saturation /
# motion, black-white-frozen-pop detection (ignoring planned flashes and crossfades), per-shot colour stats and 2 s
# contact sheets (60 frames each, frame numbers burned in for the reviewer only).
# Usage: .venv/Scripts/python scripts/shorts/qa.py <video.mp4> <outdir> [shots.json]
#   shots.json (written by shots.mts): {"shots":[{"id":1,"a":0,"b":130}, ...], "total":1998, "flash":[93,97],
#   "xfade":[[1131,1137], ...], "planned":[[49,56], ...]}  (planned = camera kicks and in-shot cuts)
# Ours adds a verdict: every problem is listed under PROBLEMS and the exit code is 1 when there is one, so the
# pipeline stops. Checked: 9:16 picture, frame count against shots.json, black / unplanned white / frozen >= 12 f /
# pop frames, audio present and as long as the picture, loudness within 1 LU of -15 LUFS, true peak under -1 dBFS.
import json, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw

vid, out = sys.argv[1], sys.argv[2]
meta = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else {}
shots = meta.get("shots", [])
planned = set()
for a, b in meta.get("xfade", []) + meta.get("planned", []) + ([meta["flash"]] if "flash" in meta else []):
    planned.update(range(a - 1, b + 1))
for s in shots:
    planned.update((s["a"] - 1, s["a"]))
os.makedirs(out, exist_ok=True)
run = lambda *a: subprocess.run(a, capture_output=True, text=True)
R = []
P = []  # problems
TARGET_LUFS = float(os.environ.get("SHORTS_LUFS", "-15"))

pr = json.loads(run("ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames,sample_rate,channels:format=duration", "-of", "json", vid).stdout)
v = next(s for s in pr["streams"] if s["codec_type"] == "video")
au = [s for s in pr["streams"] if s["codec_type"] == "audio"]
R.append(f"SPECS {v['width']}x{v['height']} {v['r_frame_rate']} fps, {v.get('nb_frames')} frames, {float(pr['format']['duration']):.3f} s; audio: "
         + ", ".join(f"{s['codec_name']} {s['sample_rate']} Hz {s['channels']}ch" for s in au) if au else "NONE")
if au:
    e = run("ffmpeg", "-i", vid, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-").stderr
    tail = e[e.rfind("Summary:"):]
    I = [l.strip() for l in tail.splitlines() if l.strip().startswith(("I:", "LRA:", "Peak:"))]
    R.append("LOUDNESS " + " | ".join(I))
    num = lambda key: float(next(l for l in I if l.startswith(key)).split(":")[1].split()[0])
    if abs(num("I:") - TARGET_LUFS) > 1.0: P.append(f"loudness {num('I:')} LUFS is more than 1 LU from the {TARGET_LUFS} target")
    if num("Peak:") > -1.0: P.append(f"true peak {num('Peak:')} dBFS is above -1")
    adur = float(run("ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration", "-of", "csv=p=0", vid).stdout.strip().strip(",").split(",")[0] or 0)
    vdur = float(run("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "csv=p=0", vid).stdout.strip().strip(",").split(",")[0] or 0)
    if abs(adur - vdur) > 0.05: P.append(f"audio is {adur:.3f} s but the picture is {vdur:.3f} s")
    e = run("ffmpeg", "-i", vid, "-map", "0:a:0", "-af", "silencedetect=n=-45dB:d=0.3", "-f", "null", "-").stderr
    R.append("SILENCES " + ("; ".join(l.split("] ")[-1] for l in e.splitlines() if "silence_" in l) or "none"))
else:
    P.append("no audio stream")
if abs(int(v["width"]) * 16 - int(v["height"]) * 9) > 16: P.append(f"picture is {v['width']}x{v['height']}, not 9:16")

W, H = 180, 320
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", vid, "-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
F = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
n = len(F)
f32 = F.astype(np.float32) / 255
luma = (f32 @ np.array([0.2126, 0.7152, 0.0722], np.float32))
mx, mn = f32.max(-1), f32.min(-1)
sat = np.where(mx > 0.06, (mx - mn) / np.maximum(mx, 1e-6), 0)
L = luma.reshape(n, -1)
stats = {"mean": L.mean(1), "std": L.std(1), "p2": np.percentile(L, 2, 1), "p98": np.percentile(L, 98, 1), "sat": sat.reshape(n, -1).mean(1)}
diff = np.abs(np.diff(F.astype(np.int16), axis=0)).mean(axis=(1, 2, 3))
med = np.array([np.median(diff[max(0, i - 8):i + 9]) for i in range(len(diff))])
pops = [i + 1 for i in range(len(diff)) if diff[i] > 3 * med[i] + 1.0 and (i + 1) not in planned]
black = [i for i in range(n) if stats["mean"][i] < 0.04]
white = [i for i in range(n) if stats["mean"][i] > 0.93 and i not in planned]
frozen, run_start = [], None
for i in range(len(diff)):
    if diff[i] < 0.02:
        run_start = i if run_start is None else run_start
    else:
        if run_start is not None and i - run_start >= 12: frozen.append((run_start, i))
        run_start = None
R.append(f"FRAMES {n}; black {black[:20]}; unplanned white {white[:20]}; frozen spans >=12f {frozen[:20]}")
R.append(f"POPS (unplanned frame-diff spikes > 3x local median): {pops[:40]}")
R.append(f"MOTION mean diff {diff.mean():.2f}; frames with diff<0.3 (held): {int((diff < 0.3).sum())} ({(diff < 0.3).mean() * 100:.0f}%)")

R.append("\nPER SHOT  (luma mean / std / p2 / p98 / saturation mean, medians over the shot)")
for s in shots or [{"id": 0, "a": 0, "b": n}]:
    a, b = s["a"], min(s["b"], n)
    if a >= b: continue
    R.append(f"  shot {s['id']:>2} f{a}-{b - 1}: " + " / ".join(f"{np.median(stats[k][a:b]):.3f}" for k in ("mean", "std", "p2", "p98", "sat")))
np.savez(os.path.join(out, "perframe.npz"), diff=diff, **stats)
if meta.get("total") and n != meta["total"]: P.append(f"{n} frames rendered, shots.json says {meta['total']}")
if black: P.append(f"black frames: {black[:20]}")
if white: P.append(f"unplanned white frames: {white[:20]}")
if frozen: P.append(f"frozen spans of 12 frames or more: {frozen[:20]}")
if pops: P.append(f"unplanned pops at frames {pops[:40]} (look at the contact sheet; add a planned cut to the story if it is meant)")
R.insert(0, "VERDICT " + ("PASS" if not P else f"FAIL ({len(P)} problem{'s' if len(P) > 1 else ''})"))
R.insert(1, "PROBLEMS " + ("none" if not P else "".join(chr(10) + "  - " + p for p in P)))

# 2 s contact sheets, 10 x 6 frames of 108x192 each
cw, ch = 108, 192
for k in range(0, n, 60):
    S = Image.new("RGB", (cw * 10, ch * 6), "black"); d = ImageDraw.Draw(S)
    for j in range(min(60, n - k)):
        x, y = (j % 10) * cw, (j // 10) * ch
        S.paste(Image.fromarray(F[k + j]).resize((cw, ch)), (x, y))
        d.rectangle([x, y, x + 34, y + 12], fill="black"); d.text((x + 2, y + 1), str(k + j), fill="yellow")
    S.save(os.path.join(out, f"sheet_{k:04d}.jpg"), quality=85)
open(os.path.join(out, "report.txt"), "w", encoding="utf-8").write("\n".join(R) + "\n")
print("\n".join(R))
sys.exit(1 if P else 0)

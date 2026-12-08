# Stage "voice": SCRIPT.md -> voice.wav + words.json.
#   .venv/Scripts/python scripts/shorts/voice.py <short> [--voice en_US-ryan-medium] [--wps 3.7]
# Reads apps/shorts/src/videos/<short>/SCRIPT.md (the lines under "## Script", beat labels skipped), speaks it with
# Piper as one continuous take at the speed that gives the target words per second, then aligns it with
# faster-whisper to get a start and end time for every word. Output: data/shorts/<short>/voice.wav, words.json.
import argparse, json, re, sys, wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LABELS = {"hook", "setting", "escalation", "snap", "deadpan double", "explanation", "consequence", "callback twist"}

def script_lines(short: str) -> list[str]:
    text = (ROOT / "apps/shorts/src/videos" / short / "SCRIPT.md").read_text(encoding="utf-8")
    body = text.split("## Script", 1)[1]
    return [l.strip() for l in body.splitlines() if l.strip() and l.strip().lower() not in LABELS and not l.startswith("#")]

def speak(text: str, voice_id: str, speed: float, out: Path) -> float:
    from piper import PiperVoice, SynthesisConfig
    voice = PiperVoice.load(str(ROOT / "data/models/voices" / f"{voice_id}.onnx"))
    with wave.open(str(out), "wb") as w:
        voice.synthesize_wav(text, w, syn_config=SynthesisConfig(length_scale=1.0 / speed))
    with wave.open(str(out), "rb") as w:
        return w.getnframes() / w.getframerate()

norm = lambda s: re.sub(r"[^a-z0-9']", "", s.lower())

def align(wav: Path, lines: list[str]) -> list[dict]:
    """Whisper hears the words; the script is the truth. Script words take the times of the heard words they match,
    and unmatched words are spread evenly between their matched neighbours."""
    import difflib
    from faster_whisper import WhisperModel
    model = WhisperModel("base.en", device="cpu", compute_type="int8")
    segs, _ = model.transcribe(str(wav), word_timestamps=True, initial_prompt=" ".join(lines)[:800], vad_filter=False)
    heard = [(norm(w.word), w.start, w.end) for s in segs for w in s.words if norm(w.word)]
    words = [{"w": w, "line": i} for i, l in enumerate(lines) for w in l.split()]
    sm = difflib.SequenceMatcher(a=[norm(w["w"]) for w in words], b=[h[0] for h in heard], autojunk=False)
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            words[a + k]["t0"], words[a + k]["t1"] = round(heard[b + k][1], 3), round(heard[b + k][2], 3)
    i = 0
    while i < len(words):
        if "t0" in words[i]: i += 1; continue
        j = i
        while j < len(words) and "t0" not in words[j]: j += 1
        left = words[i - 1]["t1"] if i else 0.0
        right = words[j]["t0"] if j < len(words) else heard[-1][2]
        step = (right - left) / (j - i)
        for k in range(i, j):
            words[k]["t0"], words[k]["t1"], words[k]["guess"] = round(left + (k - i) * step, 3), round(left + (k - i + 1) * step, 3), True
        i = j
    return words

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("short"); ap.add_argument("--voice", default="en_US-ryan-medium"); ap.add_argument("--wps", type=float, default=3.7)
    ap.add_argument("--speed", type=float, default=0.0, help="fixed Piper speed; 0 = find the speed that gives --wps")
    a = ap.parse_args()
    out = ROOT / "data/shorts" / a.short; out.mkdir(parents=True, exist_ok=True)
    lines = script_lines(a.short); text = " ".join(lines); n = len(text.split())
    wav = out / "voice.wav"
    speed = a.speed or 1.0
    dur = speak(text, a.voice, speed, wav)
    if not a.speed:
        for _ in range(2):  # speech time scales almost linearly with speed; pauses do not, so correct twice
            speed *= (n / dur) and a.wps / (n / dur)
            dur = speak(text, a.voice, speed, wav)
    words = align(wav, lines)
    guessed = [w["w"] for w in words if w.get("guess")]
    (out / "words.json").write_text(json.dumps({"voice": a.voice, "speed": round(speed, 3), "duration": round(dur, 3), "lines": lines, "words": words}, indent=1), encoding="utf-8")
    # the shot plan imports this compact copy: [word, first frame, last frame] at 30 fps
    frames = [[re.sub(r"[^a-z0-9'-]", "", w["w"].lower()), round(w["t0"] * 30), round(w["t1"] * 30), w["line"]] for w in words]
    (ROOT / "apps/shorts/src/videos" / a.short / "words.json").write_text(json.dumps(frames).replace("], [", "],\n[") + "\n", encoding="utf-8")
    print(f"{n} words, {dur:.2f} s, {n / dur:.2f} words/s, Piper speed {speed:.3f}; {len(guessed)} word times interpolated: {guessed[:12]}")

if __name__ == "__main__":
    sys.exit(main())

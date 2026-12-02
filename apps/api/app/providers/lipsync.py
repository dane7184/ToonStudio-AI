"""Lip-sync providers: Rhubarb Lip Sync, with an amplitude-based fallback that
needs nothing but the WAV file."""
from __future__ import annotations

import array
import json
import math
import sys
import wave
from pathlib import Path

from ..core.errors import AppError
from ..core.process import run_tool

VISEMES = {"A", "B", "C", "D", "E", "F", "G", "H", "X"}
Cue = dict[str, float | str]


def _clean(cues: list[dict]) -> list[Cue]:
    out: list[Cue] = []
    for c in cues:
        value = str(c.get("value", "X"))
        start = float(c.get("start", 0))
        end = float(c.get("end", 0))
        if value in VISEMES and end > start >= 0:
            out.append({"start": round(start, 3), "end": round(end, 3), "value": value})
    return out


def rhubarb_cues(executable: str, wav_path: Path, dialog: str | None, temp_dir: Path, recognizer: str = "pocketSphinx") -> list[Cue]:
    args = ["-f", "json", "--machineReadable", "-r", recognizer, "--extendedShapes", "GHX"]
    dialog_file: Path | None = None
    if dialog and dialog.strip():
        dialog_file = temp_dir / f"dialog-{wav_path.stem}.txt"
        dialog_file.write_text(dialog.strip(), encoding="utf-8")
        args += ["--dialogFile", str(dialog_file)]
    args.append(str(wav_path))
    try:
        result = run_tool(executable, args, timeout=180)
    finally:
        if dialog_file:
            dialog_file.unlink(missing_ok=True)
    if result.returncode != 0:
        raise AppError(502, "rhubarb_failed", "Rhubarb could not analyse the audio.", result.stderr.decode("utf-8", "replace")[-400:])
    try:
        data = json.loads(result.stdout.decode("utf-8"))
        return _clean(data["mouthCues"])
    except (ValueError, KeyError, TypeError) as exc:
        raise AppError(502, "rhubarb_failed", "Rhubarb returned output that could not be read.") from exc


def read_mono_samples(wav_path: Path) -> tuple[array.array, int]:
    """16-bit PCM WAV -> mono samples and sample rate."""
    with wave.open(str(wav_path), "rb") as wav:
        if wav.getsampwidth() != 2:
            raise AppError(415, "unsupported_wav", "Only 16-bit PCM WAV audio is supported.")
        channels = wav.getnchannels()
        rate = wav.getframerate()
        samples = array.array("h")
        samples.frombytes(wav.readframes(wav.getnframes()))
    if sys.byteorder == "big":
        samples.byteswap()
    if channels > 1:
        samples = array.array("h", (sum(samples[i : i + channels]) // channels for i in range(0, len(samples) - channels + 1, channels)))
    return samples, rate


def envelope(wav_path: Path, window: float = 0.05) -> list[float]:
    samples, rate = read_mono_samples(wav_path)
    size = max(1, int(rate * window))
    out: list[float] = []
    for i in range(0, len(samples), size):
        chunk = samples[i : i + size]
        out.append(math.sqrt(sum(s * s for s in chunk) / len(chunk)) / 32768 if chunk else 0.0)
    return out


def amplitude_cues(wav_path: Path, window: float = 0.05) -> list[Cue]:
    """Same mapping as cuesFromAmplitude() in packages/animation-engine/src/lipsync.ts."""
    env = envelope(wav_path, window)
    peak = max(env, default=0.0)
    if not env:
        return []
    if peak <= 1e-6:
        return [{"start": 0.0, "end": round(len(env) * window, 3), "value": "X"}]
    cues: list[Cue] = []
    for i, level in enumerate(v / peak for v in env):
        if level < 0.06:
            v = "X"
        elif level < 0.2:
            v = "A"
        elif level < 0.4:
            v = "B"
        elif level < 0.7:
            v = "E" if i % 5 == 0 else "C"
        else:
            v = "D"
        start, end = round(i * window, 3), round((i + 1) * window, 3)
        if cues and cues[-1]["value"] == v:
            cues[-1]["end"] = end
        else:
            cues.append({"start": start, "end": end, "value": v})
    return cues
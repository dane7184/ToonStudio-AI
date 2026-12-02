"""Speech generation and lip-sync, both cached on disk by content hash."""
from __future__ import annotations

import hashlib
import json
import shutil
from typing import Any

from ..core.context import ctx
from ..core.errors import AppError, bad_request
from ..core.paths import atomic_write, new_id
from ..providers import lipsync
from ..providers.tts import TTSProvider, get_tts_provider
from . import media_service, project_service, settings_service

MAX_TTS_CHARS = 2000


def provider() -> TTSProvider:
    s = ctx().settings
    return get_tts_provider(s.tts_provider, s.data_path / "models" / "voices")


def list_voices() -> list[dict[str, str]]:
    return [v.to_dict() for v in provider().list_voices()]


def default_voice(gender: str | None = None) -> str | None:
    voices = provider().list_voices()
    if not voices:
        return None
    configured = settings_service.get_all().get("tts_voice")
    if not gender and configured and any(v.id == configured for v in voices):
        return configured
    if gender:
        # Children have no dedicated Piper voice; a female voice is the closer match.
        wanted = "female" if gender == "child" else gender
        for v in voices:
            if v.gender == wanted:
                return v.id
    if configured and any(v.id == configured for v in voices):
        return configured
    return voices[0].id


def text_to_speech(project_id: str, text: str, voice_id: str | None, speed: float, gender: str | None = None) -> dict[str, Any]:
    folder = media_service._require_project(project_id)
    text = " ".join(text.split())
    if not text:
        raise bad_request("Enter some text to speak.", "empty_text")
    if len(text) > MAX_TTS_CHARS:
        raise bad_request(f"Text is limited to {MAX_TTS_CHARS} characters per line.", "text_too_long")
    tts = provider()
    voice = voice_id or default_voice(gender)
    if not voice:
        raise AppError(503, "no_voices", "No text-to-speech voice is installed. Run scripts/setup, or put a Piper .onnx voice and its .onnx.json in data/models/voices.")
    if not any(v.id == voice for v in tts.list_voices()):
        raise bad_request(f"Voice '{voice}' is not installed.", "unknown_voice")

    key = hashlib.sha256(f"{tts.id}|{voice}|{speed:.3f}|{text}".encode("utf-8")).hexdigest()
    cached = ctx().settings.data_path / "cache" / "tts" / f"{key}.wav"
    hit = cached.is_file()
    if not hit:
        temp = ctx().settings.data_path / "temp" / f"{new_id('tts')}.wav"
        try:
            tts.synthesize(text, voice, speed, temp)
            media_service.wav_info(temp)
            cached.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(temp), cached)
        finally:
            temp.unlink(missing_ok=True)
    ref = f"audio/{new_id('tts')}.wav"
    (folder / "audio").mkdir(exist_ok=True)
    shutil.copyfile(cached, folder / ref)
    duration, _, _ = media_service.wav_info(folder / ref)
    out = media_service._record(project_id, "voice", ref, text[:60], "audio/wav", (folder / ref).stat().st_size, round(duration, 3))
    out.update({"voiceId": voice, "text": text, "cached": hit, "provider": tts.id})
    return out


def lip_sync(project_id: str, ref: str, text: str | None = None) -> dict[str, Any]:
    """Mouth cues for an audio file of a project. Rhubarb when available,
    otherwise (or when it fails) the amplitude fallback."""
    wav = project_service.file_path(project_id, ref)
    if not ref.startswith("audio/"):
        raise bad_request("Lip-sync needs an audio file.", "invalid_path")
    duration, _, _ = media_service.wav_info(wav)
    rhubarb = settings_service.rhubarb_executable()
    digest = hashlib.sha256()
    digest.update(wav.read_bytes())
    digest.update(f"|{text or ''}|{'rhubarb' if rhubarb else 'amplitude'}".encode("utf-8"))
    cache = ctx().settings.data_path / "cache" / "lipsync" / f"{digest.hexdigest()}.json"
    if cache.is_file():
        try:
            data = json.loads(cache.read_text(encoding="utf-8"))
            data["cached"] = True
            return data
        except ValueError:
            cache.unlink(missing_ok=True)

    used = "amplitude"
    warning: str | None = None
    cues: list[lipsync.Cue] = []
    if rhubarb:
        try:
            cues = lipsync.rhubarb_cues(rhubarb, wav, text, ctx().settings.data_path / "temp")
            used = "rhubarb"
        except AppError as exc:
            warning = f"{exc.message} Used the volume-based fallback instead."
    else:
        warning = "Rhubarb Lip Sync was not found; used the volume-based fallback."
    if used != "rhubarb":
        cues = lipsync.amplitude_cues(wav)
    data = {"cues": cues, "provider": used, "duration": round(duration, 3), "warning": warning, "cached": False}
    if used == "rhubarb":  # do not pin a fallback result: Rhubarb may work next time
        atomic_write(cache, json.dumps(data).encode("utf-8"))
    return data


def waveform(project_id: str, ref: str, points: int = 400) -> dict[str, Any]:
    wav = project_service.file_path(project_id, ref)
    duration, _, _ = media_service.wav_info(wav)
    points = max(16, min(points, 4000))
    env = lipsync.envelope(wav, max(0.005, duration / points))
    peak = max(env, default=0.0) or 1.0
    return {"duration": round(duration, 3), "peaks": [round(v / peak, 3) for v in env]}


def _cache_files() -> list[Any]:
    """Cached speech and lip-sync only: the cache folder also holds the compiled export renderer."""
    root = ctx().settings.data_path / "cache"
    return [p for sub in ("tts", "lipsync") for p in (root / sub).rglob("*") if p.is_file()]


def cache_size() -> int:
    return sum(p.stat().st_size for p in _cache_files())


def clear_cache() -> int:
    files = _cache_files()
    for p in files:
        p.unlink(missing_ok=True)
    return len(files)

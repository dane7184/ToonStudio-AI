"""Uploads: images go to <project>/assets, audio is normalised to 16-bit WAV in
<project>/audio. Files are named by us; the client's file name is only a label."""
from __future__ import annotations

import re
import shutil
import wave
from pathlib import Path
from typing import Any, BinaryIO

from ..core.context import ctx
from ..core.errors import AppError, bad_request, not_found
from ..core.paths import new_id
from ..core.process import run_tool
from ..models import MediaAsset, utcnow
from . import project_service, settings_service

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_AUDIO_BYTES = 60 * 1024 * 1024
MAX_AUDIO_SECONDS = 15 * 60
AUDIO_EXTENSIONS = {".wav", ".mp3", ".ogg", ".oga", ".webm", ".m4a", ".aac", ".flac"}
AUDIO_KINDS = {"voice", "music", "sfx"}
SVG_FORBIDDEN = re.compile(rb"<\s*script|javascript:|<\s*foreignObject|\son[a-z]+\s*=", re.I)


def _save_stream(stream: BinaryIO, target: Path, limit: int) -> int:
    size = 0
    with open(target, "wb") as out:
        while chunk := stream.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                out.close()
                target.unlink(missing_ok=True)
                raise AppError(413, "too_large", f"The file is larger than {limit // (1024 * 1024)} MB.")
            out.write(chunk)
    if size == 0:
        target.unlink(missing_ok=True)
        raise bad_request("The file is empty.", "empty_file")
    return size


def _sniff_image(head: bytes) -> str | None:
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if head.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    text = head.lstrip(b"\xef\xbb\xbf \t\r\n")
    if text.startswith(b"<svg") or (text.startswith(b"<?xml") and b"<svg" in head):
        return ".svg"
    return None


def wav_info(path: Path) -> tuple[float, int, int]:
    """(duration seconds, sample rate, channels) of a PCM WAV file."""
    try:
        with wave.open(str(path), "rb") as w:
            return w.getnframes() / float(w.getframerate() or 1), w.getframerate(), w.getnchannels()
    except (wave.Error, EOFError) as exc:
        raise AppError(415, "unsupported_audio", "The audio file could not be read as WAV.") from exc


def _record(project_id: str, kind: str, ref: str, name: str, mime: str, size: int, duration: float | None) -> dict[str, Any]:
    with ctx().db.session() as s:
        s.add(MediaAsset(id=new_id("media"), project_id=project_id, kind=kind, ref=ref, original_name=name[:200], mime=mime[:80], size_bytes=size, duration=duration, created_at=utcnow()))
    return {"ref": ref, "url": f"/api/v1/projects/{project_id}/files/{ref}", "kind": kind, "name": name[:200], "sizeBytes": size, "duration": duration}


def _require_project(project_id: str) -> Path:
    folder = project_service.project_dir(project_id)
    if not (folder / "project.json").is_file():
        raise not_found("Project")
    return folder


def save_image(project_id: str, filename: str, stream: BinaryIO) -> dict[str, Any]:
    folder = _require_project(project_id)
    temp = ctx().settings.data_path / "temp" / new_id("upload")
    try:
        size = _save_stream(stream, temp, MAX_IMAGE_BYTES)
        data = temp.read_bytes()
        ext = _sniff_image(data[:2048])
        if ext is None:
            raise AppError(415, "unsupported_image", "Only SVG, PNG and JPEG images can be imported.")
        if ext == ".svg" and SVG_FORBIDDEN.search(data):
            raise AppError(415, "unsafe_svg", "This SVG contains scripts or embedded content and was not imported.")
        ref = f"assets/{new_id('img')}{ext}"
        (folder / "assets").mkdir(exist_ok=True)
        shutil.move(str(temp), folder / ref)
    finally:
        temp.unlink(missing_ok=True)
    mime = {".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml"}[ext]
    return _record(project_id, "image", ref, Path(filename or "image").name, mime, size, None)


def convert_to_wav(src: Path, dst: Path, channels: int) -> None:
    ffmpeg = settings_service.ffmpeg_executable()
    if not ffmpeg:
        raise AppError(503, "ffmpeg_missing", "FFmpeg is needed to convert this audio format. Install FFmpeg or set its path in Settings.")
    result = run_tool(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-vn", "-ac", str(channels), "-ar", "44100", "-c:a", "pcm_s16le", "-f", "wav", str(dst)], timeout=180)
    if result.returncode != 0 or not dst.is_file() or dst.stat().st_size < 64:
        dst.unlink(missing_ok=True)
        raise AppError(415, "unsupported_audio", "The audio could not be decoded.", result.stderr.decode("utf-8", "replace")[-300:])


def _is_plain_wav(path: Path) -> bool:
    try:
        with wave.open(str(path), "rb") as w:
            return w.getsampwidth() == 2 and w.getcomptype() == "NONE" and w.getnchannels() in (1, 2)
    except (wave.Error, EOFError):
        return False


def save_audio(project_id: str, kind: str, filename: str, stream: BinaryIO) -> dict[str, Any]:
    folder = _require_project(project_id)
    if kind not in AUDIO_KINDS:
        raise bad_request("Audio kind must be voice, music or sfx.", "invalid_kind")
    ext = Path(filename or "").suffix.lower()
    if ext not in AUDIO_EXTENSIONS:
        raise AppError(415, "unsupported_audio", "Supported audio: WAV, MP3, OGG, WebM, M4A, AAC, FLAC.")
    temp_dir = ctx().settings.data_path / "temp"
    src = temp_dir / f"{new_id('upload')}{ext}"
    ref = f"audio/{new_id(kind)}.wav"
    (folder / "audio").mkdir(exist_ok=True)
    dst = folder / ref
    try:
        _save_stream(stream, src, MAX_AUDIO_BYTES)
        # Voice is mixed down to mono (what lip-sync wants); music and effects stay stereo.
        channels = 1 if kind == "voice" else 2
        if settings_service.ffmpeg_executable():
            convert_to_wav(src, dst, channels)
        elif ext == ".wav" and _is_plain_wav(src):
            shutil.copyfile(src, dst)  # already usable; keep going without FFmpeg
        else:
            convert_to_wav(src, dst, channels)  # raises the "FFmpeg is needed" error
        duration, _, _ = wav_info(dst)
        if duration <= 0.01:
            raise AppError(415, "unsupported_audio", "The recording is empty.")
        if duration > MAX_AUDIO_SECONDS:
            raise AppError(413, "too_long", "Audio longer than 15 minutes is not supported.")
    except Exception:
        dst.unlink(missing_ok=True)
        raise
    finally:
        src.unlink(missing_ok=True)
    return _record(project_id, kind, ref, Path(filename).name, "audio/wav", dst.stat().st_size, round(duration, 3))
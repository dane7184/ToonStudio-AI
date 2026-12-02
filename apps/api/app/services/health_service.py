"""Checks of the local dependencies, shown on the Settings page."""
from __future__ import annotations

from typing import Any

import httpx
from sqlalchemy import text

from ..core.context import ctx
from ..core.errors import AppError
from ..core.process import run_tool
from . import audio_service, render_service, settings_service


def _check(name: str, ok: bool, detail: str, required: bool = True, hint: str = "") -> dict[str, Any]:
    return {"name": name, "ok": ok, "detail": detail, "required": required, "hint": "" if ok else hint}


def _version(executable: str | None, args: list[str]) -> tuple[bool, str]:
    if not executable:
        return False, "not found"
    try:
        result = run_tool(executable, args, timeout=10)
    except AppError as exc:
        return False, exc.message
    lines = (result.stdout or result.stderr).decode("utf-8", "replace").strip().splitlines()
    first = lines[0].strip() if lines else ""
    return result.returncode == 0, f"{first[:80]} ({executable})"


def run_checks(include_ollama: bool = True) -> dict[str, Any]:
    c = ctx()
    checks: list[dict[str, Any]] = []

    try:
        with c.db.session() as s:
            s.execute(text("SELECT 1"))
        checks.append(_check("Database (SQLite)", True, c.settings.db_url.replace("sqlite:///", "")))
    except Exception as exc:  # noqa: BLE001
        checks.append(_check("Database (SQLite)", False, str(exc)[:120]))

    probe = c.settings.data_path / "temp" / ".write-test"
    try:
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        checks.append(_check("Storage directory", True, str(c.settings.data_path)))
    except OSError as exc:
        checks.append(_check("Storage directory", False, f"{c.settings.data_path}: {exc}", hint="Make the data directory writable or change DATA_DIR in .env."))

    ok, detail = _version(settings_service.ffmpeg_executable(), ["-version"])
    checks.append(_check("FFmpeg", ok, detail, hint="Install FFmpeg and add it to PATH, or set its full path below. Needed for MP3 / recorded audio and for the sound of exported videos."))

    ok, detail = _version(settings_service.rhubarb_executable(), ["--version"])
    checks.append(_check("Rhubarb Lip Sync", ok, detail, required=False, hint="Run scripts/setup to download it. Without it, lip-sync falls back to following the volume."))

    try:
        voices = audio_service.list_voices()
        names = ", ".join(v["id"] for v in voices[:4]) + (" ..." if len(voices) > 4 else "")
        checks.append(_check(f"Text-to-speech ({c.settings.tts_provider})", bool(voices), f"{len(voices)} voice(s): {names}" if voices else "no voices installed", hint="Run scripts/setup, or copy a Piper .onnx voice and its .onnx.json into data/models/voices."))
    except AppError as exc:
        checks.append(_check("Text-to-speech", False, exc.message))

    ok, detail = render_service.availability()
    checks.append(_check("Video export (Remotion)", ok, detail, required=False, hint="Run scripts/setup to install the Node packages. Export also needs FFmpeg for the sound."))

    if include_ollama:
        cfg = settings_service.get_all()
        url = str(cfg["ollama_base_url"]).rstrip("/")
        try:
            r = httpx.get(f"{url}/api/tags", timeout=1.5)
            models = [m.get("name", "") for m in r.json().get("models", [])] if r.status_code == 200 else []
            has = cfg["ollama_model"] in models
            checks.append(_check("Ollama", r.status_code == 200, f"{url}: {len(models)} model(s); '{cfg['ollama_model']}' {'installed' if has else 'not pulled yet'}", required=False))
        except (httpx.HTTPError, ValueError):
            checks.append(_check("Ollama", False, f"not reachable at {url}", required=False, hint="Only needed for AI-written stories; without it the built-in story templates are used. Install Ollama and start it."))

    return {"status": "ok" if all(ch["ok"] for ch in checks if ch["required"]) else "degraded", "checks": checks}
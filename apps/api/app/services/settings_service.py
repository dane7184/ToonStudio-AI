"""User-editable settings: .env provides defaults, the application_settings
table stores overrides made in the Settings page."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field, field_validator

from ..core.config import resolve_executable
from ..core.context import ctx
from ..models import ApplicationSetting, utcnow

COMMAND_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def _check_executable(value: str, tool: str) -> str:
    """Accept a bare command name or a path whose file name is the expected tool.
    This is what keeps the settings page from becoming a way to run anything."""
    value = value.strip()
    if not value:
        return value
    stem = Path(value).stem.lower()
    if stem != tool:
        raise ValueError(f"must point at the {tool} executable")
    if COMMAND_RE.fullmatch(value):
        return value
    p = Path(value)
    if "\x00" in value or not p.is_absolute() or not p.is_file():
        raise ValueError("must be a command name or the full path of an existing file")
    return str(p)


class SettingsUpdate(BaseModel):
    ollama_base_url: str | None = Field(default=None, max_length=200, pattern=r"^https?://[A-Za-z0-9.\-\[\]:]+(:\d+)?/?$")
    ollama_model: str | None = Field(default=None, max_length=100, pattern=r"^[A-Za-z0-9._:/-]+$")
    tts_voice: str | None = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9._-]*$")
    ffmpeg_path: str | None = Field(default=None, max_length=400)
    rhubarb_path: str | None = Field(default=None, max_length=400)
    default_resolution: str | None = Field(default=None, pattern=r"^(480p|720p|1080p)$")
    default_fps: int | None = Field(default=None)
    default_aspect_ratio: str | None = Field(default=None, pattern=r"^(9:16|16:9|1:1)$")
    theme: str | None = Field(default=None, pattern=r"^(dark|light)$")

    @field_validator("default_fps")
    @classmethod
    def _fps(cls, v: int | None) -> int | None:
        if v is not None and v not in (24, 30):
            raise ValueError("must be 24 or 30")
        return v

    @field_validator("ffmpeg_path")
    @classmethod
    def _ffmpeg(cls, v: str | None) -> str | None:
        return None if v is None else _check_executable(v, "ffmpeg")

    @field_validator("rhubarb_path")
    @classmethod
    def _rhubarb(cls, v: str | None) -> str | None:
        return None if v is None else _check_executable(v, "rhubarb")


def defaults() -> dict[str, Any]:
    s = ctx().settings
    return {
        "ollama_base_url": s.ollama_base_url,
        "ollama_model": s.ollama_model,
        "tts_voice": "",
        "ffmpeg_path": s.ffmpeg_path,
        "rhubarb_path": s.rhubarb_path,
        "default_resolution": "720p",
        "default_fps": s.default_fps if s.default_fps in (24, 30) else 30,
        "default_aspect_ratio": "9:16",
        "theme": "dark",
    }


def get_all() -> dict[str, Any]:
    values = defaults()
    with ctx().db.session() as s:
        for row in s.query(ApplicationSetting).all():
            if row.key in values:
                try:
                    values[row.key] = json.loads(row.value_json)
                except ValueError:
                    pass
    return values


def update(patch: SettingsUpdate) -> dict[str, Any]:
    changes = patch.model_dump(exclude_none=True)
    with ctx().db.session() as s:
        for key, value in changes.items():
            row = s.get(ApplicationSetting, key)
            if row is None:
                s.add(ApplicationSetting(key=key, value_json=json.dumps(value), updated_at=utcnow()))
            else:
                row.value_json = json.dumps(value)
                row.updated_at = utcnow()
    return get_all()


def info() -> dict[str, Any]:
    """Read-only facts shown next to the editable settings."""
    s = ctx().settings
    return {"data_dir": str(s.data_path), "tts_provider": s.tts_provider, "api": f"http://{s.api_host}:{s.api_port}", "render_concurrency": s.render_concurrency}


def ffmpeg_executable() -> str | None:
    return resolve_executable(get_all()["ffmpeg_path"], ctx().settings.data_path, "ffmpeg")


def rhubarb_executable() -> str | None:
    return resolve_executable(get_all()["rhubarb_path"], ctx().settings.data_path, "rhubarb")
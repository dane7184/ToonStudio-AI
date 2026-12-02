"""Application configuration. Every filesystem path is resolved against the
repository root, so the API behaves the same whatever the working directory."""
from __future__ import annotations

import shutil
import sys
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[4]

DATA_SUBDIRS = (
    "projects",
    "assets/characters",
    "assets/backgrounds",
    "assets/props",
    "assets/animations",
    "assets/music",
    "assets/sound-effects",
    "models/voices",
    "exports",
    "cache/tts",
    "cache/lipsync",
    "temp",
    "logs",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(REPO_ROOT / ".env"), env_file_encoding="utf-8", extra="ignore")

    app_env: str = "local"
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    data_dir: str = "./data"
    database_url: str = ""

    ai_provider: str = "ollama"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen3:0.6b"
    ai_timeout_seconds: float = Field(default=120, ge=5, le=900)
    ai_max_attempts: int = Field(default=3, ge=1, le=5)

    tts_provider: str = "piper"
    ffmpeg_path: str = "ffmpeg"
    rhubarb_path: str = "rhubarb"

    render_concurrency: int = Field(default=1, ge=1, le=4)
    # A render whose worker reports nothing for this long is stopped and marked failed.
    render_stall_timeout_seconds: float = Field(default=180, ge=30, le=3600)
    default_fps: int = 30
    default_width: int = 720
    default_height: int = 1280

    @property
    def data_path(self) -> Path:
        p = Path(self.data_dir)
        return (p if p.is_absolute() else REPO_ROOT / p).resolve()

    @property
    def db_url(self) -> str:
        url = self.database_url
        prefix = "sqlite:///"
        if not url:
            return f"{prefix}{(self.data_path / 'toonstudio.db').as_posix()}"
        if url.startswith(prefix) and not url.startswith("sqlite:////"):
            raw = url[len(prefix):]
            if raw != ":memory:" and not Path(raw).is_absolute():
                return f"{prefix}{(REPO_ROOT / raw).resolve().as_posix()}"
        return url

    def ensure_dirs(self) -> None:
        for sub in DATA_SUBDIRS:
            (self.data_path / sub).mkdir(parents=True, exist_ok=True)


def bundled_tool(data_path: Path, name: str) -> Path | None:
    """Tools installed by scripts/setup into data/tools/<name>/."""
    exe = name + (".exe" if sys.platform == "win32" else "")
    candidate = data_path / "tools" / name / exe
    return candidate if candidate.is_file() else None


def resolve_executable(configured: str, data_path: Path, name: str) -> str | None:
    """Absolute path of an executable, or None when it cannot be found.
    Order: configured path / command on PATH, then the bundled copy."""
    if configured:
        p = Path(configured)
        if p.is_file():
            return str(p.resolve())
        found = shutil.which(configured)
        if found:
            return found
    bundled = bundled_tool(data_path, name)
    return str(bundled) if bundled else None


@lru_cache
def get_settings() -> Settings:
    return Settings()
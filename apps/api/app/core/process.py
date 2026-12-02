"""Running external tools (FFmpeg, Rhubarb). Arguments are always passed as a
list (never through a shell) and the executable must be one we resolved."""
from __future__ import annotations

import subprocess
from pathlib import Path

from .errors import AppError

ALLOWED_TOOLS = {"ffmpeg", "ffprobe", "rhubarb"}


def run_tool(executable: str, args: list[str], timeout: float = 120) -> subprocess.CompletedProcess[bytes]:
    stem = Path(executable).stem.lower()
    if stem not in ALLOWED_TOOLS:
        raise AppError(500, "tool_not_allowed", f"Refusing to run '{stem}'.")
    for a in args:
        if not isinstance(a, str) or "\x00" in a:
            raise AppError(500, "bad_argument", "Invalid tool argument.")
    try:
        return subprocess.run([executable, *args], capture_output=True, timeout=timeout, check=False, shell=False)  # noqa: S603
    except subprocess.TimeoutExpired as exc:
        raise AppError(504, "tool_timeout", f"{stem} did not finish within {int(timeout)} seconds.") from exc
    except OSError as exc:
        raise AppError(503, "tool_unavailable", f"Could not start {stem}: {exc}") from exc
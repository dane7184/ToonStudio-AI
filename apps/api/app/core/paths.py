"""Filesystem safety helpers. Everything that turns request data into a path
goes through here."""
from __future__ import annotations

import os
import re
import uuid
from pathlib import Path

from .errors import bad_request

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")
FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$")


def validate_id(value: str, what: str = "id") -> str:
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise bad_request(f"Invalid {what}.", "invalid_id")
    return value


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:16]}"


def safe_join(base: Path, relative: str) -> Path:
    """Join a relative, forward-slash path onto `base`, refusing anything that
    could escape it (absolute paths, drive letters, '..', backslashes, NUL)."""
    if not isinstance(relative, str) or not relative or "\x00" in relative or "\\" in relative or ":" in relative:
        raise bad_request("Invalid file path.", "invalid_path")
    # Split by hand: PurePosixPath would quietly normalise "a//b" and "./a".
    parts = relative.split("/")
    for part in parts:
        if not FILENAME_RE.fullmatch(part):
            raise bad_request("Invalid file path.", "invalid_path")
    base_resolved = base.resolve()
    target = (base_resolved / Path(*parts)).resolve()
    if os.path.commonpath([str(base_resolved), str(target)]) != str(base_resolved):
        raise bad_request("Invalid file path.", "invalid_path")
    return target


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
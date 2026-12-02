"""The built-in asset catalogue (characters, backgrounds, props, animations,
expressions), written by `npm run assets`."""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from ..core.config import REPO_ROOT
from ..core.errors import AppError


@lru_cache
def catalog() -> dict[str, Any]:
    path = REPO_ROOT / "packages" / "character-assets" / "catalog.json"
    if not path.is_file():
        raise AppError(503, "catalog_missing", "The asset catalogue has not been built. Run: npm run assets")
    return json.loads(path.read_text(encoding="utf-8-sig"))

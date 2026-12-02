from __future__ import annotations

from dataclasses import dataclass

from .config import Settings
from .db import Database


@dataclass
class AppContext:
    settings: Settings
    db: Database


_ctx: AppContext | None = None


def init_context(settings: Settings) -> AppContext:
    global _ctx
    if _ctx is not None:
        _ctx.db.dispose()
    settings.ensure_dirs()
    db = Database(settings.db_url)
    db.create_all()
    _ctx = AppContext(settings=settings, db=db)
    return _ctx


def ctx() -> AppContext:
    if _ctx is None:
        raise RuntimeError("Application context is not initialised")
    return _ctx
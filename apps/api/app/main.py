"""ToonStudio AI local API.

Run from the repository root:
    python -m uvicorn app.main:create_app --factory --app-dir apps/api --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .core.config import Settings, get_settings
from .core.context import init_context
from .core.errors import install_handlers
from .routers import ai, misc, projects, render
from .services import project_service, render_service

# The API has no authentication: it is only reachable from this machine, and
# only pages served from localhost may call it from a browser.
LOCAL_ORIGINS = r"^http://(localhost|127\.0\.0\.1)(:\d+)?$"
LOCAL_HOSTS = ["127.0.0.1", "localhost", "testserver"]


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    context = init_context(settings)

    log = logging.getLogger("toonstudio")
    log.setLevel(logging.INFO)
    for old in [h for h in log.handlers if isinstance(h, RotatingFileHandler)]:
        log.removeHandler(old)
        old.close()
    handler = RotatingFileHandler(settings.data_path / "logs" / "api.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(handler)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        removed = project_service.cleanup_temp()
        interrupted = render_service.recover()
        log.info("API started. data=%s temp files removed=%d interrupted renders=%d", settings.data_path, removed, interrupted)
        yield
        render_service.shutdown()
        context.db.dispose()

    app = FastAPI(title="ToonStudio AI", version=misc.API_VERSION, lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=LOCAL_HOSTS)
    app.add_middleware(CORSMiddleware, allow_origin_regex=LOCAL_ORIGINS, allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"], max_age=600)
    install_handlers(app)
    app.include_router(misc.router, prefix="/api/v1")
    app.include_router(projects.router, prefix="/api/v1")
    app.include_router(ai.router, prefix="/api/v1")
    app.include_router(render.router, prefix="/api/v1")
    return app

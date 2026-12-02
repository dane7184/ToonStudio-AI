"""Health, settings, catalogue, media upload, audio and maintenance routes."""
from __future__ import annotations

from typing import Any

from pathlib import Path

from fastapi import APIRouter, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..core.context import ctx
from ..core.errors import AppError, bad_request, ok
from ..core.paths import new_id, validate_id
from ..models import utcnow
from ..schemas import LipSyncBody, TextToSpeechBody
from ..services import audio_service, backup_service, health_service, media_service, project_service, settings_service
from ..services.catalog_service import catalog as _catalog
from ..services.settings_service import SettingsUpdate

router = APIRouter()
API_VERSION = "0.5.0"


@router.get("/health", tags=["health"])
def health(full: bool = False):
    data: dict[str, Any] = {"status": "ok", "service": "toonstudio-api", "version": API_VERSION, "time": utcnow()}
    if full:
        data.update(health_service.run_checks())
    return ok(data)


@router.get("/settings", tags=["settings"])
def get_settings():
    return ok({"settings": settings_service.get_all(), "info": settings_service.info()})


@router.put("/settings", tags=["settings"])
def put_settings(body: SettingsUpdate):
    return ok({"settings": settings_service.update(body), "info": settings_service.info()})


@router.get("/characters", tags=["catalog"])
def characters():
    return ok(_catalog()["characters"])


@router.get("/backgrounds", tags=["catalog"])
def backgrounds():
    return ok(_catalog()["backgrounds"])


@router.get("/props", tags=["catalog"])
def props():
    return ok(_catalog()["props"])


@router.get("/animations", tags=["catalog"])
def animations():
    return ok({"animations": _catalog()["animations"], "expressions": _catalog()["expressions"]})


@router.post("/media/upload", status_code=201, tags=["media"])
def upload(project_id: str = Form(..., alias="projectId"), kind: str = Form(...), file: UploadFile = File(...)):
    validate_id(project_id, "project id")
    if kind == "image":
        return ok(media_service.save_image(project_id, file.filename or "image", file.file))
    if kind in media_service.AUDIO_KINDS:
        return ok(media_service.save_audio(project_id, kind, file.filename or "audio.wav", file.file))
    raise bad_request("kind must be image, voice, music or sfx.", "invalid_kind")


@router.get("/audio/voices", tags=["audio"])
def voices():
    return ok({"voices": audio_service.list_voices(), "default": audio_service.default_voice(), "provider": audio_service.provider().id})


@router.post("/audio/text-to-speech", status_code=201, tags=["audio"])
def text_to_speech(body: TextToSpeechBody):
    validate_id(body.project_id, "project id")
    result = audio_service.text_to_speech(body.project_id, body.text, body.voice_id, body.speed, body.gender)
    if body.lip_sync:
        result["lipSync"] = audio_service.lip_sync(body.project_id, result["ref"], result["text"])
    return ok(result)


@router.post("/audio/lip-sync", tags=["audio"])
def lip_sync(body: LipSyncBody):
    validate_id(body.project_id, "project id")
    return ok(audio_service.lip_sync(body.project_id, body.ref, body.text))


@router.get("/audio/waveform", tags=["audio"])
def waveform(project_id: str = Query(alias="projectId"), ref: str = Query(max_length=200), points: int = Query(default=400, ge=16, le=4000)):
    validate_id(project_id, "project id")
    return ok(audio_service.waveform(project_id, ref, points))


@router.post("/maintenance/cleanup-temp", tags=["maintenance"])
def cleanup_temp():
    return ok({"removed": project_service.cleanup_temp(max_age_seconds=0)})


@router.post("/maintenance/clear-cache", tags=["maintenance"])
def clear_cache():
    return ok({"removed": audio_service.clear_cache()})


@router.get("/maintenance/backup", tags=["maintenance"])
def backup(exports: bool = False):
    """Everything in one .zip: projects with their media and versions, the settings, optionally the exported videos."""
    path, name = backup_service.create_backup(include_exports=exports)
    return FileResponse(path, media_type="application/zip", filename=name, background=BackgroundTask(Path.unlink, path, True))


@router.post("/maintenance/restore", tags=["maintenance"])
def restore(file: UploadFile = File(...), mode: str = Form("skip"), settings: bool = Form(True)):
    temp = ctx().settings.data_path / "temp" / f"{new_id('restore')}.zip"
    try:
        size = 0
        with open(temp, "wb") as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > backup_service.MAX_BACKUP_UNCOMPRESSED:
                    raise AppError(413, "too_large", "The backup is too large to restore.")
                out.write(chunk)
        return ok(backup_service.restore_backup(temp, mode, settings))
    finally:
        temp.unlink(missing_ok=True)


@router.get("/maintenance/storage", tags=["maintenance"])
def storage():
    return ok({"cacheBytes": audio_service.cache_size(), "projects": len(project_service.list_projects())})

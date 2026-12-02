from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..core.context import ctx
from ..core.errors import AppError, bad_request, not_found, ok
from ..core.paths import new_id, validate_id
from ..schemas import ProjectBody, RenameBody, RestoreVersionBody
from ..services import project_service as svc
from ..services import backup_service, render_service

router = APIRouter(prefix="/projects", tags=["projects"])

MIME = {".wav": "audio/wav", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml"}
# Media is immutable (new uploads get new names), so the browser may cache it.
MEDIA_HEADERS = {"Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"}


@router.get("")
def list_projects():
    return ok(svc.list_projects())


@router.post("", status_code=201)
def create_project(body: ProjectBody):
    return ok(svc.save_project(body.project, body.thumbnail, create=True))


@router.post("/import", status_code=201)
def import_project(file: UploadFile = File(...)):
    name = (file.filename or "").lower()
    if name.endswith(".zip"):
        temp = ctx().settings.data_path / "temp" / f"{new_id('import')}.zip"
        try:
            size = 0
            with open(temp, "wb") as out:
                while chunk := file.file.read(1024 * 1024):
                    size += len(chunk)
                    if size > svc.MAX_IMPORT_UNCOMPRESSED:
                        raise AppError(413, "too_large", "The archive is too large to import.")
                    out.write(chunk)
            doc = svc.import_archive(temp)
        finally:
            temp.unlink(missing_ok=True)
    elif name.endswith(".json"):
        doc = svc.import_json(file.file.read(200 * 1024 * 1024 + 1))
    else:
        raise bad_request("Import a .zip exported by ToonStudio, or a project .json file.", "unsupported_file")
    return ok({"project": doc})


@router.get("/{project_id}")
def get_project(project_id: str):
    return ok({"project": svc.get_project(project_id)})


@router.put("/{project_id}")
def save_project(project_id: str, body: ProjectBody):
    validate_id(project_id, "project id")
    return ok(svc.save_project(body.project, body.thumbnail, expected_id=project_id))


@router.patch("/{project_id}")
def rename_project(project_id: str, body: RenameBody):
    return ok(svc.rename_project(project_id, body.name))


@router.delete("/{project_id}")
def delete_project(project_id: str):
    validate_id(project_id, "project id")
    render_service.cancel_project(project_id)  # a render must not outlive its project
    svc.delete_project(project_id)
    return ok({"deleted": project_id})


@router.post("/{project_id}/duplicate", status_code=201)
def duplicate_project(project_id: str):
    return ok({"project": svc.duplicate_project(project_id)})


@router.get("/{project_id}/export")
def export_project(project_id: str):
    path = svc.export_zip(project_id)
    return FileResponse(path, media_type="application/zip", filename=f"{project_id}.toonstudio.zip", background=BackgroundTask(Path.unlink, path, True))


@router.post("/{project_id}/backup", status_code=201)
def backup_project(project_id: str):
    return ok({"snapshot": svc.backup_project(project_id)})


@router.get("/{project_id}/versions")
def versions(project_id: str):
    return ok({"versions": backup_service.list_versions(project_id)})


@router.post("/{project_id}/versions/restore")
def restore_version(project_id: str, body: RestoreVersionBody):
    return ok(backup_service.restore_version(project_id, body.file))


@router.get("/{project_id}/thumbnail")
def thumbnail(project_id: str):
    path = svc.project_dir(project_id) / "thumbnail.png"
    if not path.is_file():
        raise not_found("Thumbnail")
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-cache"})


@router.get("/{project_id}/files")
def list_files(project_id: str):
    return ok({"files": svc.list_files(project_id)})


@router.get("/{project_id}/assets/validate")
def validate_assets(project_id: str):
    return ok(svc.validate_assets(project_id))


@router.post("/{project_id}/assets/cleanup")
def cleanup_assets(project_id: str):
    return ok({"removed": svc.cleanup_unused(project_id)})


@router.get("/{project_id}/files/{ref:path}")
def get_file(project_id: str, ref: str):
    path = svc.file_path(project_id, ref)
    return FileResponse(path, media_type=MIME.get(path.suffix.lower(), "application/octet-stream"), headers=MEDIA_HEADERS)
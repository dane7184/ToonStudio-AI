"""Video export: render jobs (start, progress, cancel, retry) and exported files."""
from __future__ import annotations

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse

from ..core.errors import ok
from ..schemas import RenderBody
from ..services import render_service as svc

router = APIRouter(prefix="/render", tags=["render"])


@router.post("/jobs", status_code=201)
def start(body: RenderBody):
    return ok({"job": svc.create_job(body.project_id, body.format, body.resolution)})


@router.get("/jobs")
def jobs(project_id: str | None = Query(default=None, alias="projectId"), active: bool = False):
    return ok({"jobs": svc.list_jobs(project_id, active)})


@router.get("/jobs/{job_id}")
def job(job_id: str):
    return ok({"job": svc.get_job(job_id)})


@router.post("/jobs/{job_id}/cancel")
def cancel(job_id: str):
    return ok({"job": svc.cancel_job(job_id)})


@router.post("/jobs/{job_id}/retry")
def retry(job_id: str):
    return ok({"job": svc.retry_job(job_id)})


@router.delete("/jobs/{job_id}")
def remove_job(job_id: str):
    svc.delete_job(job_id)
    return ok({"deleted": job_id})


@router.get("/exports")
def exports(project_id: str | None = Query(default=None, alias="projectId")):
    return ok({"exports": svc.list_exports(project_id)})


@router.get("/exports/{export_id}/file")
def export_file(export_id: str, download: bool = False):
    path, name, media_type = svc.export_file(export_id)
    return FileResponse(path, media_type=media_type, filename=name, content_disposition_type="attachment" if download else "inline", headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache"})


@router.delete("/exports/{export_id}")
def remove_export(export_id: str):
    svc.delete_export(export_id)
    return ok({"deleted": export_id})

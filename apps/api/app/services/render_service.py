"""Video export: render jobs and the history of exported files.

A job is one run of the Node worker (apps/renderer/src/render.ts), which
renders the frames with Remotion and adds the sound with FFmpeg. This module
queues jobs, starts the worker (at most RENDER_CONCURRENCY at a time), follows
its progress lines, and cancels by killing the worker's process tree. Finished
videos are files under data/exports/<project id>/ with a row in exported_videos.
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from ..core.config import REPO_ROOT
from ..core.context import ctx
from ..core.errors import AppError, bad_request, not_found
from ..core.paths import atomic_write, new_id, validate_id
from ..models import ExportedVideo, RenderJob, utcnow
from . import project_service, settings_service

log = logging.getLogger("toonstudio")

ACTIVE = ("queued", "running")
RESOLUTIONS = {"480p": 480, "720p": 720, "1080p": 1080}
MEDIA_TYPES = {"mp4": "video/mp4", "webm": "video/webm"}
MAX_ACTIVE_JOBS = 20
MAX_LISTED = 100
PROGRESS_WRITE_INTERVAL = 0.4
INTERRUPTED = "The server stopped while this video was rendering. Retry to render it again."
WORKER = REPO_ROOT / "apps" / "renderer" / "src" / "render.ts"
TSX = REPO_ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"


def output_size(aspect: str, resolution: str) -> tuple[int, int]:
    """Pixel size for a resolution id: the id names the short edge (same as outputSize in shared-types)."""
    short = RESOLUTIONS[resolution]
    long = round(short * 16 / 9 / 2) * 2
    if aspect == "9:16":
        return short, long
    if aspect == "16:9":
        return long, short
    return short, short


def worker_command(job_file: Path) -> list[str]:
    """Command line of the render worker. Fixed: nothing in it comes from a request."""
    node = shutil.which("node")
    if not node:
        raise AppError(503, "render_unavailable", "Node.js was not found, and video export needs it. Install Node.js 20 or newer.")
    if not WORKER.is_file() or not TSX.is_file():
        raise AppError(503, "render_unavailable", "The video renderer is not installed. Run scripts/setup (npm install).")
    return [node, str(TSX), str(WORKER), str(job_file)]


def availability() -> tuple[bool, str]:
    try:
        worker_command(Path("job.json"))
    except AppError as exc:
        return False, exc.message
    browser = REPO_ROOT / "node_modules" / ".remotion"
    if not browser.is_dir() or not any(browser.iterdir()):
        return True, "ready; the headless browser (about 130 MB) is downloaded on the first export"
    return True, "Node.js, Remotion and the headless browser are installed"


# ------------------------------------------------------------- manager ----

class _Manager:
    """Process-wide queue. Jobs survive in SQLite; this only holds what is alive right now."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.executor: ThreadPoolExecutor | None = None
        self.processes: dict[str, subprocess.Popen[bytes]] = {}
        self.cancelled: set[str] = set()
        self.futures: dict[str, Any] = {}

    def submit(self, job_id: str) -> None:
        with self.lock:
            if self.executor is None:
                self.executor = ThreadPoolExecutor(max_workers=ctx().settings.render_concurrency, thread_name_prefix="render")
            self.futures[job_id] = self.executor.submit(_run_safely, job_id)

    def cancel(self, job_id: str) -> None:
        with self.lock:
            future = self.futures.get(job_id)
            if future is not None and future.cancel():
                # Still waiting in the queue: it will never start, so there is nothing to stop.
                self.futures.pop(job_id, None)
                waiting = True
            else:
                self.cancelled.add(job_id)
                waiting = False
            process = self.processes.get(job_id)
        if waiting:
            shutil.rmtree(_work_dir(job_id), ignore_errors=True)
        elif process is not None:
            _kill_tree(process)

    def shutdown(self) -> None:
        with self.lock:
            executor, self.executor = self.executor, None
            running = list(self.processes)
        for job_id in running:
            self.cancel(job_id)
        if executor is not None:
            executor.shutdown(wait=True, cancel_futures=True)
        with self.lock:
            self.cancelled.clear()
            self.futures.clear()


manager = _Manager()


def _stall_timeout() -> float:
    """Seconds of silence from the worker after which a render counts as hung."""
    return float(ctx().settings.render_stall_timeout_seconds)


def _kill_tree(process: subprocess.Popen[bytes]) -> None:
    """Stop the worker and everything it started (the headless browser, FFmpeg)."""
    if process.poll() is not None:
        return
    try:
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], capture_output=True, timeout=15, check=False)  # noqa: S603, S607
        else:
            os.killpg(process.pid, 15)
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()


# ---------------------------------------------------------------- rows ----

def _work_dir(job_id: str) -> Path:
    return ctx().settings.data_path / "temp" / f"render-{job_id}"


def _export_dict(row: ExportedVideo) -> dict[str, Any]:
    return {
        "id": row.id,
        "jobId": row.job_id,
        "projectId": row.project_id,
        "title": row.title,
        "fileName": Path(row.file).name,
        "format": row.format,
        "width": row.width,
        "height": row.height,
        "fps": row.fps,
        "duration": row.duration,
        "sizeBytes": row.size_bytes,
        "url": f"/api/v1/render/exports/{row.id}/file",
        "createdAt": row.created_at,
    }


def _job_dict(row: RenderJob, export: ExportedVideo | None = None) -> dict[str, Any]:
    settings = json.loads(row.settings_json or "{}")
    detail = json.loads(row.detail_json or "{}")
    return {
        "id": row.id,
        "projectId": row.project_id,
        "projectName": settings.get("projectName", ""),
        "status": row.status,
        "stage": row.stage,
        "progress": round(row.progress, 4),
        "frame": detail.get("frame", 0),
        "frames": detail.get("frames", 0),
        "warnings": detail.get("warnings", []),
        "format": settings.get("format"),
        "resolution": settings.get("resolution"),
        "width": settings.get("width"),
        "height": settings.get("height"),
        "fps": settings.get("fps"),
        "duration": settings.get("duration"),
        "attempts": row.attempts,
        "error": row.error,
        "export": _export_dict(export) if export else None,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    }


def _with_exports(s: Any, rows: list[RenderJob]) -> list[dict[str, Any]]:
    exports = {e.job_id: e for e in s.query(ExportedVideo).filter(ExportedVideo.job_id.in_([r.id for r in rows])).all()} if rows else {}
    return [_job_dict(r, exports.get(r.id)) for r in rows]


def _update(job_id: str, **values: Any) -> None:
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:
            return
        for key, value in values.items():
            setattr(row, key, value)
        row.updated_at = utcnow()


# ----------------------------------------------------------------- API ----

def _snapshot(job_id: str, project_id: str) -> dict[str, Any]:
    """Freeze the project document for this job: edits made while it renders do not change the video."""
    doc = project_service.get_project(project_id)
    atomic_write(_work_dir(job_id) / "project.json", json.dumps(doc, ensure_ascii=False).encode("utf-8"))
    return doc


def create_job(project_id: str, fmt: str = "mp4", resolution: str | None = None) -> dict[str, Any]:
    validate_id(project_id, "project id")
    resolution = resolution or str(settings_service.get_all()["default_resolution"])
    if fmt not in MEDIA_TYPES or resolution not in RESOLUTIONS:
        raise bad_request("Unknown format or resolution.", "invalid_render_settings")
    worker_command(Path("job.json"))  # fail now, with a clear message, rather than in the queue
    with ctx().db.session() as s:
        if s.query(RenderJob).filter(RenderJob.status.in_(ACTIVE)).count() >= MAX_ACTIVE_JOBS:
            raise AppError(429, "too_many_renders", "Too many videos are waiting to be rendered. Wait for some to finish or cancel them.")
    job_id = new_id("job")
    doc = _snapshot(job_id, project_id)
    width, height = output_size(doc["aspectRatio"], resolution)
    fps = doc.get("fps") if doc.get("fps") in (24, 30) else 30
    settings = {"format": fmt, "resolution": resolution, "width": width, "height": height, "fps": fps, "projectName": str(doc["name"])[:160], "duration": float(sum(sc["duration"] for sc in doc["scenes"]))}
    now = utcnow()
    with ctx().db.session() as s:
        row = RenderJob(id=job_id, project_id=project_id, status="queued", progress=0, stage="", settings_json=json.dumps(settings), detail_json="{}", snapshot_file=f"temp/render-{job_id}/project.json", attempts=1, created_at=now, updated_at=now)
        s.add(row)
        s.flush()
        out = _job_dict(row)
    manager.submit(job_id)
    return out


def get_job(job_id: str) -> dict[str, Any]:
    validate_id(job_id, "job id")
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:
            raise not_found("Render job")
        return _with_exports(s, [row])[0]


def list_jobs(project_id: str | None = None, active_only: bool = False) -> list[dict[str, Any]]:
    with ctx().db.session() as s:
        q = s.query(RenderJob)
        if project_id:
            q = q.filter(RenderJob.project_id == validate_id(project_id, "project id"))
        if active_only:
            q = q.filter(RenderJob.status.in_(ACTIVE))
        return _with_exports(s, q.order_by(RenderJob.created_at.desc()).limit(MAX_LISTED).all())


def cancel_job(job_id: str) -> dict[str, Any]:
    validate_id(job_id, "job id")
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:
            raise not_found("Render job")
        if row.status not in ACTIVE:
            raise AppError(409, "not_running", "This video is not being rendered any more.")
        # Decided here, under the row: the worker thread only ever confirms it.
        row.status = "cancelled"
        row.error = None
        row.updated_at = utcnow()
    manager.cancel(job_id)
    return get_job(job_id)


def cancel_project(project_id: str) -> None:
    for job in list_jobs(project_id, active_only=True):
        try:
            cancel_job(job["id"])
        except AppError:
            pass


def retry_job(job_id: str) -> dict[str, Any]:
    """Render a failed or cancelled job again, with the same settings, from the project as it is now."""
    validate_id(job_id, "job id")
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:
            raise not_found("Render job")
        if row.status not in ("failed", "cancelled"):
            raise AppError(409, "not_retryable", "Only a failed or cancelled export can be retried.")
        project_id = row.project_id
    future = manager.futures.get(job_id)
    if future is not None and not future.done():
        raise AppError(409, "still_stopping", "The previous attempt is still stopping. Try again in a moment.")
    worker_command(Path("job.json"))
    doc = _snapshot(job_id, project_id)
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        settings = json.loads(row.settings_json or "{}")
        width, height = output_size(doc["aspectRatio"], settings["resolution"])
        settings.update(width=width, height=height, fps=doc.get("fps") if doc.get("fps") in (24, 30) else 30, projectName=str(doc["name"])[:160], duration=float(sum(sc["duration"] for sc in doc["scenes"])))
        row.settings_json = json.dumps(settings)
        row.status, row.progress, row.stage, row.error, row.detail_json = "queued", 0, "", None, "{}"
        row.attempts += 1
        row.updated_at = utcnow()
    with manager.lock:
        manager.cancelled.discard(job_id)
    manager.submit(job_id)
    return get_job(job_id)


def delete_job(job_id: str) -> None:
    """Remove a finished job from the list. Its exported video, if any, stays in the history."""
    validate_id(job_id, "job id")
    with ctx().db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:
            raise not_found("Render job")
        if row.status in ACTIVE:
            raise AppError(409, "still_running", "Cancel the export before removing it.")
        s.delete(row)


def list_exports(project_id: str | None = None) -> list[dict[str, Any]]:
    with ctx().db.session() as s:
        q = s.query(ExportedVideo)
        if project_id:
            q = q.filter(ExportedVideo.project_id == validate_id(project_id, "project id"))
        rows = q.order_by(ExportedVideo.created_at.desc()).limit(MAX_LISTED * 5).all()
        root = ctx().settings.data_path
        return [_export_dict(r) | {"missing": not (root / r.file).is_file()} for r in rows]


def export_file(export_id: str) -> tuple[Path, str, str]:
    """(path, download name, media type) of an exported video."""
    validate_id(export_id, "export id")
    with ctx().db.session() as s:
        row = s.get(ExportedVideo, export_id)
        if row is None:
            raise not_found("Exported video")
        relative, fmt = row.file, row.format
    root = (ctx().settings.data_path / "exports").resolve()
    path = (ctx().settings.data_path / relative).resolve()
    if os.path.commonpath([str(root), str(path)]) != str(root) or not path.is_file():
        raise not_found("Exported video file")
    return path, path.name, MEDIA_TYPES.get(fmt, "application/octet-stream")


def delete_export(export_id: str) -> None:
    validate_id(export_id, "export id")
    with ctx().db.session() as s:
        row = s.get(ExportedVideo, export_id)
        if row is None:
            raise not_found("Exported video")
        relative = row.file
        s.delete(row)
    root = (ctx().settings.data_path / "exports").resolve()
    path = (ctx().settings.data_path / relative).resolve()
    if os.path.commonpath([str(root), str(path)]) == str(root):
        path.unlink(missing_ok=True)
        try:
            path.parent.rmdir()  # only succeeds when that was the project's last video
        except OSError:
            pass


def recover() -> int:
    """At startup: no worker survives a restart, so jobs left queued or running are marked failed
    (they can be retried), and their half-written files are removed."""
    with ctx().db.session() as s:
        rows = s.query(RenderJob).filter(RenderJob.status.in_(ACTIVE)).all()
        for row in rows:
            row.status, row.error, row.updated_at = "failed", INTERRUPTED, utcnow()
        count = len(rows)
    temp = ctx().settings.data_path / "temp"
    for folder in temp.glob("render-*"):
        shutil.rmtree(folder, ignore_errors=True)
    for partial in (ctx().settings.data_path / "exports").glob("*/*.part.*"):
        partial.unlink(missing_ok=True)
    return count


def shutdown() -> None:
    manager.shutdown()


# -------------------------------------------------------------- worker ----

def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9-]+", "-", name).strip("-")[:50] or "video"


def _run_safely(job_id: str) -> None:
    try:
        _run(job_id)
    except Exception as exc:  # noqa: BLE001  (a job must never take the queue down)
        log.exception("render %s crashed", job_id)
        _update(job_id, status="failed", error=f"The export stopped unexpectedly: {str(exc)[:300]}")
    finally:
        shutil.rmtree(_work_dir(job_id), ignore_errors=True)
        with manager.lock:
            manager.processes.pop(job_id, None)
            manager.cancelled.discard(job_id)


def _run(job_id: str) -> None:
    c = ctx()
    data = c.settings.data_path
    with c.db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None or row.status != "queued":
            return  # cancelled or removed while it waited
        settings = json.loads(row.settings_json)
        project_id = row.project_id
        row.status, row.stage, row.updated_at = "running", "preparing", utcnow()

    work = _work_dir(job_id)
    fmt = settings["format"]
    name = f"{_safe_name(settings['projectName'])}-{time.strftime('%Y%m%d-%H%M%S')}-{job_id[-4:]}"
    final = data / "exports" / project_id / f"{name}.{fmt}"
    partial = final.with_name(f"{name}.part.{fmt}")
    job_file = work / "job.json"
    atomic_write(job_file, json.dumps({
        "projectFile": str(work / "project.json"),
        "projectDir": str(project_service.project_dir(project_id)),
        "assetBase": f"http://{c.settings.api_host}:{c.settings.api_port}/api/v1/projects/{project_id}/files",
        "output": str(partial),
        "workDir": str(work / "work"),
        "bundleDir": str(data / "cache" / "render-bundle"),
        "format": fmt,
        "width": settings["width"],
        "height": settings["height"],
        "ffmpeg": settings_service.ffmpeg_executable(),
    }).encode("utf-8"))

    result: dict[str, Any] | None = None
    error: str | None = None
    stderr_path = work / "worker.log"
    started = time.monotonic()
    with open(stderr_path, "wb") as stderr:
        group: dict[str, Any] = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if sys.platform == "win32" else {"start_new_session": True}
        try:
            process = subprocess.Popen(worker_command(job_file), cwd=str(REPO_ROOT), stdout=subprocess.PIPE, stderr=stderr, stdin=subprocess.DEVNULL, shell=False, **group)  # noqa: S603
        except (OSError, AppError) as exc:
            _update(job_id, status="failed", error=exc.message if isinstance(exc, AppError) else f"The renderer could not be started: {exc}")
            return
        with manager.lock:
            manager.processes[job_id] = process
            cancelled = job_id in manager.cancelled
        if cancelled:  # cancelled in the instant between "running" and the process starting
            _kill_tree(process)

        # Watchdog: the worker writes a line for every stage and frame, so a long silence means it
        # hangs (a stuck browser or FFmpeg). Stop it then, or it would hold the queue for ever.
        limit = _stall_timeout()
        last_line = [time.monotonic()]
        finished = threading.Event()
        stalled = threading.Event()

        def watch() -> None:
            while not finished.wait(min(1.0, limit / 4)):
                if time.monotonic() - last_line[0] > limit:
                    stalled.set()
                    _kill_tree(process)
                    return

        threading.Thread(target=watch, name=f"render-watchdog-{job_id}", daemon=True).start()

        last_write = 0.0
        assert process.stdout is not None
        try:
            for raw in process.stdout:
                last_line[0] = time.monotonic()
                try:
                    message = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(message, dict):
                    continue
                kind = message.get("type")
                if kind == "progress":
                    now = time.monotonic()
                    if now - last_write < PROGRESS_WRITE_INTERVAL:
                        continue
                    last_write = now
                    with c.db.session() as s:
                        row = s.get(RenderJob, job_id)
                        if row is not None and row.status == "running":
                            row.progress = max(0.0, min(1.0, float(message.get("progress") or 0)))
                            row.stage = str(message.get("stage") or "")[:30]
                            row.detail_json = json.dumps({"frame": int(message.get("frame") or 0), "frames": int(message.get("frames") or 0)})
                            row.updated_at = utcnow()
                elif kind == "done":
                    result = message
                elif kind == "error":
                    error = str(message.get("message") or "The export failed.")[:1000]
                    log.warning("render %s failed: %s\n%s", job_id, error, str(message.get("detail") or "")[:2000])
            code = process.wait()
        finally:
            finished.set()

    with manager.lock:
        cancelled = job_id in manager.cancelled
    if cancelled:
        partial.unlink(missing_ok=True)
        _update(job_id, status="cancelled", error=None)
        log.info("render %s cancelled after %.1fs", job_id, time.monotonic() - started)
        return
    if stalled.is_set() and result is None:
        partial.unlink(missing_ok=True)
        _update(job_id, status="failed", error=f"The export stopped responding: nothing happened for {round(limit)} seconds, so it was stopped. Retry to render it again.")
        log.warning("render %s stalled and was stopped after %.1fs", job_id, time.monotonic() - started)
        return
    if result is None or code != 0 or not partial.is_file():
        partial.unlink(missing_ok=True)
        if error is None:
            tail = stderr_path.read_text(encoding="utf-8", errors="replace").strip().splitlines()[-3:] if stderr_path.is_file() else []
            error = f"The renderer stopped unexpectedly (exit code {code}). {' '.join(tail)[:400]}".strip()
        _update(job_id, status="failed", error=error)
        return

    os.replace(partial, final)
    warnings = [str(w)[:300] for w in result.get("warnings") or []][:10]
    now = utcnow()
    with c.db.session() as s:
        row = s.get(RenderJob, job_id)
        if row is None:  # removed while rendering cannot happen (delete refuses active jobs), but never orphan a file
            final.unlink(missing_ok=True)
            return
        s.add(ExportedVideo(
            id=new_id("exp"), job_id=job_id, project_id=project_id, title=settings["projectName"], file=final.relative_to(data).as_posix(), format=fmt,
            width=int(result.get("width") or settings["width"]), height=int(result.get("height") or settings["height"]), fps=int(result.get("fps") or settings["fps"]),
            duration=float(result.get("duration") or 0), size_bytes=final.stat().st_size, created_at=now,
        ))
        row.status, row.progress, row.stage, row.error, row.updated_at = "completed", 1.0, "", None, now
        row.detail_json = json.dumps({"frame": int(result.get("frames") or 0), "frames": int(result.get("frames") or 0), "warnings": warnings})
    log.info("render %s completed in %.1fs: %s", job_id, time.monotonic() - started, final.name)

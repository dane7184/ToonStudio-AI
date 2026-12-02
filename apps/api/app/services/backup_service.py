"""Backup and restore.

Two levels:
- Versions of one project: the snapshots the server already keeps beside
  project.json (autosave, manual, before a restore). They can be listed and
  restored; restoring first snapshots the current document, so it can be undone.
- Everything: one .zip with every project (document, media, versions), the
  settings, and optionally the exported videos, for moving to another computer
  or keeping a copy elsewhere.

Restore writes only whitelisted file names into project folders, so an
archive can never place a file outside data/.
"""
from __future__ import annotations

import json
import re
import shutil
import time
import zipfile
from pathlib import Path
from typing import Any

from ..core.context import ctx
from ..core.errors import AppError, bad_request, not_found
from ..core.paths import ID_RE, new_id
from ..models import ExportedVideo, MediaAsset, ProjectVersion, utcnow
from . import project_service, settings_service
from .settings_service import SettingsUpdate

FORMAT = "toonstudio-backup"
MANIFEST = "toonstudio-backup.json"
SNAPSHOT_RE = re.compile(r"^project-\d{8}-\d{6}-\d{3}\.json$")
EXPORT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(mp4|webm)$")
MAX_BACKUP_UNCOMPRESSED = 20 * 1024 * 1024 * 1024
REASONS = {"autosave": "Autosave", "manual": "Backup", "before-restore": "Before a restore"}


# ------------------------------------------------------- project versions ----

def _snapshot_dir(project_id: str) -> Path:
    folder = project_service.project_dir(project_id)
    if not (folder / "project.json").is_file():
        raise not_found("Project")
    return folder / "snapshots"


def _describe(path: Path) -> dict[str, Any]:
    """What a snapshot holds, read from the file itself."""
    info: dict[str, Any] = {"name": "", "sceneCount": 0, "duration": 0.0, "readable": False}
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        scenes = doc.get("scenes") or []
        info.update(name=str(doc.get("name", ""))[:160], sceneCount=len(scenes), duration=round(float(sum(s.get("duration", 0) for s in scenes)), 2), readable=True)
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return info


def list_versions(project_id: str) -> list[dict[str, Any]]:
    """Saved versions of a project, newest first."""
    snaps = _snapshot_dir(project_id)
    with ctx().db.session() as s:
        reasons = {row.file: row.reason for row in s.query(ProjectVersion).filter(ProjectVersion.project_id == project_id).all()}
    out: list[dict[str, Any]] = []
    for path in sorted(snaps.glob("project-*.json"), reverse=True) if snaps.is_dir() else []:
        if not SNAPSHOT_RE.fullmatch(path.name):
            continue
        stamp = time.strptime(path.name[8:23], "%Y%m%d-%H%M%S")
        reason = reasons.get(f"snapshots/{path.name}", "autosave")
        out.append({"file": path.name, "reason": reason, "label": REASONS.get(reason, reason), "savedAt": time.strftime("%Y-%m-%dT%H:%M:%S", stamp), "sizeBytes": path.stat().st_size, **_describe(path)})
    return out


def restore_version(project_id: str, file: str) -> dict[str, Any]:
    """Make a saved version the current document. The current one is kept as a new version first."""
    snaps = _snapshot_dir(project_id)
    if not isinstance(file, str) or not SNAPSHOT_RE.fullmatch(file):
        raise bad_request("Invalid version.", "invalid_version")
    path = snaps / file
    if not path.is_file():
        raise not_found("Version")
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise AppError(422, "corrupt_version", "This version is damaged and cannot be restored.") from exc
    if not isinstance(doc, dict) or doc.get("id") != project_id:
        raise AppError(422, "corrupt_version", "This version does not belong to the project.")
    project_service._snapshot_if_due(snaps.parent, project_id, reason="before-restore", force=True)
    doc["updatedAt"] = utcnow()
    project_service.save_project(doc, expected_id=project_id, snapshot=False)
    missing = project_service.validate_assets(project_id)["missing"]
    return {"project": doc, "missing": missing}


# ------------------------------------------------------------ full backup ----

def create_backup(include_exports: bool = False) -> tuple[Path, str]:
    """Write the backup archive to data/temp and return (path, download name)."""
    c = ctx()
    data = c.settings.data_path
    out = data / "temp" / f"backup-{new_id('zip')}.zip"
    manifest: dict[str, Any] = {"format": FORMAT, "version": 1, "createdAt": utcnow(), "settings": settings_service.get_all(), "projects": [], "exports": []}
    try:
        # Media is already compressed or small; storing WAV with deflate still roughly halves it.
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=3) as z:
            for summary in project_service.list_projects():
                pid = summary["id"]
                folder = project_service.project_dir(pid)
                if not (folder / "project.json").is_file():
                    continue
                base = f"projects/{pid}"
                z.write(folder / "project.json", f"{base}/project.json")
                if (folder / "thumbnail.png").is_file():
                    z.write(folder / "thumbnail.png", f"{base}/thumbnail.png")
                for ref in project_service.list_files(pid):
                    z.write(folder / ref, f"{base}/{ref}")
                for snap in sorted((folder / "snapshots").glob("project-*.json")) if (folder / "snapshots").is_dir() else []:
                    if SNAPSHOT_RE.fullmatch(snap.name):
                        z.write(snap, f"{base}/snapshots/{snap.name}")
                manifest["projects"].append({"id": pid, "name": summary["name"]})
            if include_exports:
                with c.db.session() as s:
                    rows = s.query(ExportedVideo).order_by(ExportedVideo.created_at).all()
                    for row in rows:
                        path = data / row.file
                        if not path.is_file() or not ID_RE.fullmatch(row.project_id) or not EXPORT_RE.fullmatch(path.name):
                            continue
                        z.write(path, f"exports/{row.project_id}/{path.name}", compress_type=zipfile.ZIP_STORED)
                        manifest["exports"].append({"projectId": row.project_id, "file": path.name, "title": row.title, "format": row.format, "width": row.width, "height": row.height, "fps": row.fps, "duration": row.duration, "createdAt": row.created_at})
            z.writestr(MANIFEST, json.dumps(manifest, ensure_ascii=False, indent=1))
    except Exception:
        out.unlink(missing_ok=True)
        raise
    return out, f"toonstudio-backup-{time.strftime('%Y%m%d-%H%M%S')}.zip"


def _project_member(rel: str) -> str | None:
    """A path inside a project folder that a backup may write, or None."""
    if project_service._safe_member(rel) is not None:
        return rel
    parts = rel.split("/")
    if len(parts) == 2 and parts[0] == "snapshots" and SNAPSHOT_RE.fullmatch(parts[1]):
        return rel
    return None


def _extract(zf: zipfile.ZipFile, info: zipfile.ZipInfo, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with zf.open(info) as src, open(target, "wb") as dst:
        shutil.copyfileobj(src, dst)


def restore_backup(path: Path, mode: str = "skip", apply_settings: bool = True) -> dict[str, Any]:
    """Restore a backup archive. `mode` decides what happens to a project that
    already exists here: "skip" leaves it alone, "replace" swaps it for the one
    in the backup (the existing one is kept as a version of itself first)."""
    if mode not in ("skip", "replace"):
        raise bad_request("mode must be skip or replace.", "invalid_mode")
    try:
        zf = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise bad_request("The file is not a ToonStudio backup.", "invalid_backup") from exc
    report: dict[str, Any] = {"restored": [], "replaced": [], "skipped": [], "failed": [], "settings": 0, "exports": 0}
    with zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        try:
            manifest = json.loads(zf.read(MANIFEST).decode("utf-8"))
        except (KeyError, ValueError, UnicodeDecodeError) as exc:
            raise bad_request("The file is not a ToonStudio backup (a project .zip is imported from the dashboard instead).", "invalid_backup") from exc
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT or manifest.get("version") != 1:
            raise bad_request("This backup was made by a version of ToonStudio that is not supported.", "invalid_backup")
        if sum(i.file_size for i in infos) > MAX_BACKUP_UNCOMPRESSED:
            raise AppError(413, "too_large", "The backup is too large to restore.")

        by_project: dict[str, list[tuple[str, zipfile.ZipInfo]]] = {}
        export_files: dict[tuple[str, str], zipfile.ZipInfo] = {}
        for info in infos:
            parts = info.filename.split("/")
            if len(parts) >= 3 and parts[0] == "projects" and ID_RE.fullmatch(parts[1]):
                rel = _project_member("/".join(parts[2:]))
                if rel is not None:
                    by_project.setdefault(parts[1], []).append((rel, info))
            elif len(parts) == 3 and parts[0] == "exports" and ID_RE.fullmatch(parts[1]) and EXPORT_RE.fullmatch(parts[2]):
                export_files[(parts[1], parts[2])] = info

        for pid, members in by_project.items():
            label = pid
            try:
                doc_info = next((info for rel, info in members if rel == "project.json"), None)
                if doc_info is None or doc_info.file_size > project_service.MAX_PROJECT_JSON:
                    raise bad_request("no usable project.json", "invalid_backup")
                doc = project_service._check_document(json.loads(zf.read(doc_info).decode("utf-8")))
                if doc.get("id") != pid:
                    raise bad_request("the document belongs to another project", "invalid_backup")
                label = str(doc["name"])[:160]
                folder = project_service.project_dir(pid)
                exists = (folder / "project.json").is_file()
                if exists and mode == "skip":
                    report["skipped"].append(label)
                    continue
                if exists:
                    project_service._snapshot_if_due(folder, pid, reason="before-restore", force=True)
                    for sub in project_service.MEDIA_DIRS:  # the backup's media replaces what is there
                        shutil.rmtree(folder / sub, ignore_errors=True)
                    with ctx().db.session() as s:
                        s.query(MediaAsset).filter(MediaAsset.project_id == pid).delete()
                for rel, info in members:
                    if rel != "project.json":
                        _extract(zf, info, folder / rel)
                thumb = folder / "thumbnail.png"
                if thumb.is_file() and thumb.read_bytes()[:8] != project_service.PNG_MAGIC:
                    thumb.unlink()
                project_service.save_project(doc, expected_id=pid, upsert=True, snapshot=False)
                report["replaced" if exists else "restored"].append(label)
            except (AppError, ValueError, UnicodeDecodeError, OSError) as exc:
                if not (project_service.project_dir(pid) / "project.json").is_file():
                    shutil.rmtree(project_service.project_dir(pid), ignore_errors=True)  # nothing half-restored is left behind
                report["failed"].append({"project": label, "reason": exc.message if isinstance(exc, AppError) else str(exc)[:200]})

        if apply_settings and isinstance(manifest.get("settings"), dict):
            # Each value goes through the same validation as the Settings page; what does not fit this computer is left out.
            for key, value in manifest["settings"].items():
                if key not in SettingsUpdate.model_fields:
                    continue
                try:
                    settings_service.update(SettingsUpdate(**{key: value}))
                    report["settings"] += 1
                except ValueError:
                    continue

        data = ctx().settings.data_path
        for entry in manifest.get("exports") or []:
            if not isinstance(entry, dict):
                continue
            pid, name = str(entry.get("projectId", "")), str(entry.get("file", ""))
            info = export_files.get((pid, name))
            target = data / "exports" / pid / name
            if info is None or target.exists() or entry.get("format") not in ("mp4", "webm"):
                continue
            try:
                _extract(zf, info, target)
                with ctx().db.session() as s:
                    s.add(ExportedVideo(
                        id=new_id("exp"), job_id="", project_id=pid, file=target.relative_to(data).as_posix(), title=str(entry.get("title", ""))[:200], format=entry["format"],
                        width=int(entry.get("width") or 0), height=int(entry.get("height") or 0), fps=int(entry.get("fps") or 30), duration=float(entry.get("duration") or 0),
                        size_bytes=target.stat().st_size, created_at=str(entry.get("createdAt") or utcnow())[:40],
                    ))
                report["exports"] += 1
            except (OSError, ValueError, TypeError):
                target.unlink(missing_ok=True)
    return report


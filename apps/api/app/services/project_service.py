"""Projects on disk: data/projects/<id>/{project.json, thumbnail.png, audio/,
assets/, snapshots/}. SQLite keeps only the listing metadata."""
from __future__ import annotations

import base64
import binascii
import json
import re
import shutil
import time
import zipfile
from pathlib import Path
from typing import Any

from ..core.context import ctx
from ..core.errors import AppError, bad_request, not_found
from ..core.paths import FILENAME_RE, atomic_write, new_id, safe_join, validate_id
from ..models import MediaAsset, Project, ProjectVersion, utcnow

MAX_PROJECT_JSON = 20 * 1024 * 1024
MAX_THUMBNAIL = 2 * 1024 * 1024
MAX_IMPORT_UNCOMPRESSED = 600 * 1024 * 1024
SNAPSHOT_INTERVAL_SECONDS = 300
SNAPSHOTS_KEPT = 20
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MEDIA_DIRS = {"audio": {".wav"}, "assets": {".png", ".jpg", ".svg"}}
ASPECTS = {"9:16", "16:9", "1:1"}
REF_RE = re.compile(r"^(audio|assets)/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$")


def projects_root() -> Path:
    return ctx().settings.data_path / "projects"


def project_dir(project_id: str) -> Path:
    return projects_root() / validate_id(project_id, "project id")


def _check_document(doc: Any) -> dict[str, Any]:
    """Structural sanity check. The full schema lives in packages/scene-schema
    and is enforced by the editor; here we protect storage and the listing."""
    if not isinstance(doc, dict):
        raise bad_request("The project document must be an object.", "invalid_project")
    problems: list[dict[str, str]] = []
    if doc.get("schemaVersion") != 1:
        problems.append({"path": "schemaVersion", "message": "unsupported schema version"})
    name = doc.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 160:
        problems.append({"path": "name", "message": "name must be 1-160 characters"})
    if doc.get("aspectRatio") not in ASPECTS:
        problems.append({"path": "aspectRatio", "message": "must be 9:16, 16:9 or 1:1"})
    scenes = doc.get("scenes")
    if not isinstance(scenes, list) or not 1 <= len(scenes) <= 200:
        problems.append({"path": "scenes", "message": "a project needs between 1 and 200 scenes"})
    else:
        for i, scene in enumerate(scenes):
            if not isinstance(scene, dict) or not isinstance(scene.get("duration"), (int, float)) or not 0 < scene["duration"] <= 600:
                problems.append({"path": f"scenes.{i}.duration", "message": "invalid scene"})
                continue
            for group in ("objects", "audio"):
                if not isinstance(scene.get(group, []), list):
                    problems.append({"path": f"scenes.{i}.{group}", "message": "must be a list"})
    for ref in _references(doc) if not problems else []:
        if not REF_RE.fullmatch(ref):
            problems.append({"path": "assets", "message": f"asset reference '{ref[:60]}' must be a relative audio/ or assets/ path"})
    if problems:
        raise AppError(422, "invalid_project", "The project document is not valid.", problems)
    return doc


def _references(doc: dict[str, Any]) -> set[str]:
    refs: set[str] = set()
    for scene in doc.get("scenes", []):
        if isinstance(scene.get("backgroundSrc"), str):
            refs.add(scene["backgroundSrc"])
        for obj in scene.get("objects", []):
            if isinstance(obj, dict) and isinstance(obj.get("src"), str):
                refs.add(obj["src"])
        for clip in scene.get("audio", []):
            if isinstance(clip, dict) and isinstance(clip.get("src"), str):
                refs.add(clip["src"])
    for clip in doc.get("audio", []) or []:
        if isinstance(clip, dict) and isinstance(clip.get("src"), str):
            refs.add(clip["src"])
    return refs


def _decode_png(data_url: str) -> bytes:
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix) or len(data_url) > MAX_THUMBNAIL * 2:
        raise bad_request("Thumbnail must be a PNG data URL under 2 MB.", "invalid_thumbnail")
    try:
        raw = base64.b64decode(data_url[len(prefix):], validate=True)
    except (binascii.Error, ValueError) as exc:
        raise bad_request("Thumbnail is not valid base64.", "invalid_thumbnail") from exc
    if not raw.startswith(PNG_MAGIC) or len(raw) > MAX_THUMBNAIL:
        raise bad_request("Thumbnail is not a PNG image.", "invalid_thumbnail")
    return raw


def _summary(row: Project) -> dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "aspectRatio": row.aspect_ratio,
        "duration": row.duration,
        "sceneCount": row.scene_count,
        "thumbnail": f"/api/v1/projects/{row.id}/thumbnail?v={row.updated_at}" if row.has_thumbnail else None,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    }


def list_projects() -> list[dict[str, Any]]:
    with ctx().db.session() as s:
        rows = s.query(Project).order_by(Project.updated_at.desc()).all()
        return [_summary(r) for r in rows]


def _exists(project_id: str) -> bool:
    return (project_dir(project_id) / "project.json").is_file()


def get_project(project_id: str) -> dict[str, Any]:
    path = project_dir(project_id) / "project.json"
    if not path.is_file():
        raise not_found("Project")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise AppError(500, "corrupt_project", "project.json is damaged. Restore a copy from the project's snapshots folder.") from exc


def _snapshot_if_due(folder: Path, project_id: str, reason: str = "autosave", force: bool = False) -> None:
    current = folder / "project.json"
    if not current.is_file():
        return
    snaps = folder / "snapshots"
    snaps.mkdir(exist_ok=True)
    existing = sorted(snaps.glob("project-*.json"))
    if not force and existing and time.time() - existing[-1].stat().st_mtime < SNAPSHOT_INTERVAL_SECONDS:
        return
    name = f"project-{time.strftime('%Y%m%d-%H%M%S')}-{int(time.time() * 1000) % 1000:03d}.json"
    shutil.copy2(current, snaps / name)
    with ctx().db.session() as s:
        s.add(ProjectVersion(project_id=project_id, file=f"snapshots/{name}", reason=reason, created_at=utcnow()))
        for old in sorted(snaps.glob("project-*.json"))[:-SNAPSHOTS_KEPT]:
            old.unlink(missing_ok=True)
            s.query(ProjectVersion).filter(ProjectVersion.project_id == project_id, ProjectVersion.file == f"snapshots/{old.name}").delete()


def save_project(doc: Any, thumbnail: str | None = None, *, create: bool = False, upsert: bool = False, expected_id: str | None = None, snapshot: bool = True) -> dict[str, Any]:
    doc = _check_document(doc)
    project_id = validate_id(doc.get("id"), "project id")
    if expected_id is not None and project_id != expected_id:
        raise bad_request("The document id does not match the URL.", "id_mismatch")
    exists = _exists(project_id)
    if create and exists:
        raise AppError(409, "already_exists", "A project with this id already exists.")
    if not create and not upsert and not exists:
        raise not_found("Project")
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(raw) > MAX_PROJECT_JSON:
        raise AppError(413, "too_large", "The project document is larger than 20 MB.")
    png = _decode_png(thumbnail) if thumbnail else None

    folder = project_dir(project_id)
    for sub in ("audio", "assets", "snapshots"):
        (folder / sub).mkdir(parents=True, exist_ok=True)
    if exists and snapshot:  # callers that have just taken their own snapshot pass snapshot=False
        _snapshot_if_due(folder, project_id)
    atomic_write(folder / "project.json", raw)
    if png:
        atomic_write(folder / "thumbnail.png", png)

    now = utcnow()
    doc_updated = doc.get("updatedAt") if isinstance(doc.get("updatedAt"), str) else now
    with ctx().db.session() as s:
        row = s.get(Project, project_id)
        if row is None:
            row = Project(id=project_id, created_at=doc.get("createdAt") if isinstance(doc.get("createdAt"), str) else now, name="", aspect_ratio="9:16", updated_at=now)
            s.add(row)
        row.name = doc["name"].strip()[:160]
        row.aspect_ratio = doc["aspectRatio"]
        row.duration = float(sum(sc["duration"] for sc in doc["scenes"]))
        row.scene_count = len(doc["scenes"])
        row.has_thumbnail = 1 if (folder / "thumbnail.png").is_file() else 0
        row.updated_at = doc_updated
        s.flush()
        return _summary(row)


def rename_project(project_id: str, name: str) -> dict[str, Any]:
    doc = get_project(project_id)
    doc["name"] = name.strip()[:160]
    doc["updatedAt"] = utcnow()
    return save_project(doc, expected_id=project_id)


def delete_project(project_id: str) -> None:
    folder = project_dir(project_id)
    if not folder.is_dir():
        raise not_found("Project")
    shutil.rmtree(folder)
    with ctx().db.session() as s:
        s.query(ProjectVersion).filter(ProjectVersion.project_id == project_id).delete()
        s.query(MediaAsset).filter(MediaAsset.project_id == project_id).delete()
        s.query(Project).filter(Project.id == project_id).delete()


def duplicate_project(project_id: str) -> dict[str, Any]:
    doc = get_project(project_id)
    src = project_dir(project_id)
    copy_id = new_id("proj")
    dst = project_dir(copy_id)
    dst.mkdir(parents=True)
    for sub in ("audio", "assets"):
        if (src / sub).is_dir():
            shutil.copytree(src / sub, dst / sub)
    if (src / "thumbnail.png").is_file():
        shutil.copy2(src / "thumbnail.png", dst / "thumbnail.png")
    now = utcnow()
    doc.update({"id": copy_id, "name": f"{doc['name']} (copy)"[:160], "createdAt": now, "updatedAt": now})
    save_project(doc, expected_id=copy_id, upsert=True)
    return doc


def file_path(project_id: str, ref: str) -> Path:
    """Resolve a relative media reference inside a project folder."""
    if not REF_RE.fullmatch(ref or ""):
        raise bad_request("Invalid file reference.", "invalid_path")
    path = safe_join(project_dir(project_id), ref)
    if not path.is_file():
        raise not_found("File")
    return path


def list_files(project_id: str) -> list[str]:
    folder = project_dir(project_id)
    if not folder.is_dir():
        raise not_found("Project")
    out: list[str] = []
    for sub in MEDIA_DIRS:
        d = folder / sub
        if d.is_dir():
            out += [f"{sub}/{p.name}" for p in sorted(d.iterdir()) if p.is_file()]
    return out


def validate_assets(project_id: str) -> dict[str, list[str]]:
    """Which references point at missing files, and which files nothing references."""
    refs = _references(get_project(project_id))
    files = set(list_files(project_id))
    return {"missing": sorted(refs - files), "unused": sorted(files - refs)}


def cleanup_unused(project_id: str) -> list[str]:
    report = validate_assets(project_id)
    folder = project_dir(project_id)
    for ref in report["unused"]:
        safe_join(folder, ref).unlink(missing_ok=True)
    with ctx().db.session() as s:
        if report["unused"]:
            s.query(MediaAsset).filter(MediaAsset.project_id == project_id, MediaAsset.ref.in_(report["unused"])).delete(synchronize_session=False)
    return report["unused"]


def export_zip(project_id: str) -> Path:
    """Portable archive: project.json, thumbnail and media (no snapshots)."""
    folder = project_dir(project_id)
    if not _exists(project_id):
        raise not_found("Project")
    out = ctx().settings.data_path / "temp" / f"export-{new_id('zip')}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(folder / "project.json", "project.json")
        if (folder / "thumbnail.png").is_file():
            z.write(folder / "thumbnail.png", "thumbnail.png")
        for ref in list_files(project_id):
            z.write(folder / ref, ref)
    return out


def backup_project(project_id: str) -> str:
    folder = project_dir(project_id)
    if not _exists(project_id):
        raise not_found("Project")
    _snapshot_if_due(folder, project_id, reason="manual", force=True)
    return sorted((folder / "snapshots").glob("project-*.json"))[-1].name


def _safe_member(name: str) -> str | None:
    """Map a zip entry to an allowed relative path, or None to skip it."""
    if name in ("project.json", "thumbnail.png"):
        return name
    parts = name.split("/")
    if len(parts) == 2 and parts[0] in MEDIA_DIRS and FILENAME_RE.fullmatch(parts[1]) and Path(parts[1]).suffix.lower() in MEDIA_DIRS[parts[0]]:
        return name
    return None


def import_archive(path: Path) -> dict[str, Any]:
    """Import a .zip exported by this app. Entries are whitelisted by name, so
    paths like ../../x or absolute paths can never be written."""
    try:
        zf = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise bad_request("The file is not a ToonStudio project archive.", "invalid_archive") from exc
    with zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if sum(i.file_size for i in infos) > MAX_IMPORT_UNCOMPRESSED:
            raise AppError(413, "too_large", "The archive is too large to import.")
        names = {i.filename for i in infos}
        if "project.json" not in names:
            raise bad_request("The archive has no project.json.", "invalid_archive")
        if zf.getinfo("project.json").file_size > MAX_PROJECT_JSON:
            raise AppError(413, "too_large", "The project document is larger than 20 MB.")
        try:
            doc = json.loads(zf.read("project.json").decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise bad_request("project.json is not valid JSON.", "invalid_archive") from exc
        doc = _check_document(doc)
        new_project_id = new_id("proj")
        folder = project_dir(new_project_id)
        folder.mkdir(parents=True)
        try:
            for info in infos:
                rel = _safe_member(info.filename)
                if rel is None or rel == "project.json":
                    continue
                target = folder / rel if rel == "thumbnail.png" else safe_join(folder, rel)
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
            thumb = folder / "thumbnail.png"
            if thumb.is_file() and not thumb.read_bytes()[:8] == PNG_MAGIC:
                thumb.unlink()
            doc.update({"id": new_project_id, "updatedAt": utcnow()})
            save_project(doc, expected_id=new_project_id, upsert=True)
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            with ctx().db.session() as s:
                s.query(Project).filter(Project.id == new_project_id).delete()
            raise
    return doc


def import_json(raw: bytes) -> dict[str, Any]:
    """Import a bare project.json or a Phase 1 browser export bundle
    ({format, project, thumbnail, assets: {ref: dataURL}})."""
    if len(raw) > 200 * 1024 * 1024:
        raise AppError(413, "too_large", "The file is too large to import.")
    try:
        data = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as exc:
        raise bad_request("The file is not valid JSON.", "invalid_json") from exc
    bundle = data if isinstance(data, dict) and data.get("format") == "toonstudio-project" else None
    doc = _check_document(bundle["project"] if bundle else data)
    new_project_id = new_id("proj")
    folder = project_dir(new_project_id)
    (folder / "assets").mkdir(parents=True)
    try:
        if bundle and isinstance(bundle.get("assets"), dict):
            for ref, value in bundle["assets"].items():
                m = re.fullmatch(r"data:image/(svg\+xml|png|jpeg);base64,(.*)", value if isinstance(value, str) else "", re.S)
                if not m or not isinstance(ref, str) or not REF_RE.fullmatch(ref) or Path(ref).suffix.lower() not in MEDIA_DIRS["assets"]:
                    continue
                try:
                    safe_join(folder, ref).write_bytes(base64.b64decode(m.group(2), validate=True))
                except (binascii.Error, ValueError):
                    continue
        thumb = bundle.get("thumbnail") if bundle else None
        doc.update({"id": new_project_id, "updatedAt": utcnow()})
        try:
            save_project(doc, thumb if isinstance(thumb, str) and thumb.startswith("data:image/png;base64,") else None, expected_id=new_project_id, upsert=True)
        except AppError as exc:
            if exc.code != "invalid_thumbnail":
                raise
            save_project(doc, expected_id=new_project_id, upsert=True)
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        with ctx().db.session() as s:
            s.query(Project).filter(Project.id == new_project_id).delete()
        raise
    return doc


def cleanup_temp(max_age_seconds: float = 6 * 3600) -> int:
    """Delete stale files in data/temp. Called at startup and from the API."""
    temp = ctx().settings.data_path / "temp"
    removed = 0
    cutoff = time.time() - max_age_seconds
    for p in temp.iterdir() if temp.is_dir() else []:
        try:
            if p.is_file() and p.stat().st_mtime < cutoff:
                p.unlink()
                removed += 1
        except OSError:
            continue
    return removed
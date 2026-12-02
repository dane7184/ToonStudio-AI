from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from app.services import project_service

from .conftest import PNG_1PX, make_project, wav_bytes
from .test_api import API, create, data, error


def save(client, doc: dict) -> None:
    data(client.put(f"{API}/projects/{doc['id']}", json={"project": doc}))


def download_backup(client, exports: bool = False) -> bytes:
    resp = client.get(f"{API}/maintenance/backup?exports={'true' if exports else 'false'}")
    assert resp.status_code == 200 and resp.headers["content-type"] == "application/zip", resp.text
    assert "toonstudio-backup-" in resp.headers["content-disposition"]
    return resp.content


def restore(client, raw: bytes, status: int = 200, **form):
    return client.post(f"{API}/maintenance/restore", files={"file": ("backup.zip", raw)}, data=form), status


# ---------------------------------------------------------------- versions ----


def test_versions_are_listed_and_can_be_restored(client, data_dir: Path, monkeypatch):
    monkeypatch.setattr(project_service, "SNAPSHOT_INTERVAL_SECONDS", 0)  # a version on every save
    doc = create(client, name="Version one")
    assert data(client.get(f"{API}/projects/{doc['id']}/versions"))["versions"] == []

    doc["name"] = "Version two"
    doc["scenes"].append(doc["scenes"][0] | {"id": "scene-2", "duration": 3})
    save(client, doc)
    data(client.post(f"{API}/projects/{doc['id']}/backup"), 201)
    doc["name"] = "Version three"
    save(client, doc)

    versions = data(client.get(f"{API}/projects/{doc['id']}/versions"))["versions"]
    assert [(v["name"], v["sceneCount"], v["duration"], v["reason"], v["label"]) for v in versions] == [
        ("Version two", 2, 8.0, "autosave", "Autosave"),
        ("Version two", 2, 8.0, "manual", "Backup"),
        ("Version one", 1, 5.0, "autosave", "Autosave"),
    ]
    assert all(v["readable"] and v["sizeBytes"] > 100 and v["savedAt"].startswith("20") for v in versions)

    restored = data(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": versions[-1]["file"]}))
    assert restored["project"]["name"] == "Version one" and len(restored["project"]["scenes"]) == 1 and restored["missing"] == []
    assert data(client.get(f"{API}/projects/{doc['id']}"))["project"]["name"] == "Version one"
    assert data(client.get(f"{API}/projects"))[0]["sceneCount"] == 1
    # What was current is kept, so the restore itself can be undone.
    after = data(client.get(f"{API}/projects/{doc['id']}/versions"))["versions"]
    assert (after[0]["name"], after[0]["reason"], after[0]["label"]) == ("Version three", "before-restore", "Before a restore")
    undone = data(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": after[0]["file"]}))
    assert undone["project"]["name"] == "Version three"


def test_restoring_a_version_reports_media_that_is_gone(client, data_dir: Path, monkeypatch):
    monkeypatch.setattr(project_service, "SNAPSHOT_INTERVAL_SECONDS", 0)
    doc = create(client)
    up = data(client.post(f"{API}/media/upload", data={"projectId": doc["id"], "kind": "sfx"}, files={"file": ("a.wav", wav_bytes())}), 201)
    doc["scenes"][0]["audio"] = [{"id": "a1", "kind": "sfx", "name": "a", "src": up["ref"], "start": 0, "duration": 1}]
    save(client, doc)
    doc["scenes"][0]["audio"] = []
    save(client, doc)
    data(client.post(f"{API}/projects/{doc['id']}/assets/cleanup"))
    with_audio = data(client.get(f"{API}/projects/{doc['id']}/versions"))["versions"][0]
    assert data(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": with_audio["file"]}))["missing"] == [up["ref"]]


def test_version_requests_are_validated(client, data_dir: Path):
    doc = create(client)
    error(client.get(f"{API}/projects/proj-none/versions"), 404)
    for bad in ["../project.json", "project.json", "project-20260101-000000-000.json/../x", "snapshots/project-20260101-000000-000.json", ""]:
        error(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": bad}), 422)
    error(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": "project-20260101-000000-000.json"}), 404)
    # A snapshot that belongs to another project, or is damaged, is refused and changes nothing.
    snaps = data_dir / "projects" / doc["id"] / "snapshots"
    (snaps / "project-20260101-000000-001.json").write_text(json.dumps(make_project("proj-other", "Stranger")), encoding="utf-8")
    (snaps / "project-20260101-000000-002.json").write_text("{not json", encoding="utf-8")
    error(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": "project-20260101-000000-001.json"}), 422, "corrupt_version")
    error(client.post(f"{API}/projects/{doc['id']}/versions/restore", json={"file": "project-20260101-000000-002.json"}), 422, "corrupt_version")
    assert data(client.get(f"{API}/projects/{doc['id']}"))["project"]["name"] == "Test project"
    listed = {v["file"]: v["readable"] for v in data(client.get(f"{API}/projects/{doc['id']}/versions"))["versions"]}
    assert listed["project-20260101-000000-002.json"] is False


# ------------------------------------------------------------- full backup ----


def populate(client, monkeypatch) -> tuple[dict, dict, str]:
    monkeypatch.setattr(project_service, "SNAPSHOT_INTERVAL_SECONDS", 0)
    first = create(client, "proj-one", name="First")
    second = create(client, "proj-two", name="Second")
    up = data(client.post(f"{API}/media/upload", data={"projectId": "proj-one", "kind": "voice"}, files={"file": ("line.wav", wav_bytes())}), 201)
    first["scenes"][0]["audio"] = [{"id": "a1", "kind": "voice", "name": "line", "src": up["ref"], "start": 0, "duration": 1}]
    data(client.put(f"{API}/projects/proj-one", json={"project": first, "thumbnail": "data:image/png;base64," + __import__("base64").b64encode(PNG_1PX).decode()}))
    data(client.put(f"{API}/settings", json={"default_resolution": "1080p", "ollama_model": "gemma3:1b"}))
    return first, second, up["ref"]


def test_backup_contains_everything_and_restores_into_an_empty_install(client, data_dir: Path, monkeypatch):
    first, _second, ref = populate(client, monkeypatch)
    raw = download_backup(client)
    assert list((data_dir / "temp").glob("backup-*.zip")) == []  # the temporary archive is removed after download
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = set(z.namelist())
        manifest = json.loads(z.read("toonstudio-backup.json"))
    assert {"projects/proj-one/project.json", "projects/proj-one/thumbnail.png", f"projects/proj-one/{ref}", "projects/proj-two/project.json"} <= names
    assert any(n.startswith("projects/proj-one/snapshots/project-") for n in names)
    assert manifest["format"] == "toonstudio-backup" and {p["id"]: p["name"] for p in manifest["projects"]} == {"proj-one": "First", "proj-two": "Second"}
    assert manifest["settings"]["default_resolution"] == "1080p"

    # Lose everything, then restore.
    data(client.delete(f"{API}/projects/proj-one"))
    data(client.delete(f"{API}/projects/proj-two"))
    data(client.put(f"{API}/settings", json={"default_resolution": "480p", "ollama_model": "qwen3:0.6b"}))
    resp, _ = restore(client, raw)
    report = data(resp)
    assert sorted(report["restored"]) == ["First", "Second"] and report["skipped"] == report["replaced"] == report["failed"] == []
    assert report["settings"] >= 2 and report["exports"] == 0

    assert {p["id"]: (p["name"], p["thumbnail"] is not None) for p in data(client.get(f"{API}/projects"))} == {"proj-one": ("First", True), "proj-two": ("Second", False)}
    assert data(client.get(f"{API}/projects/proj-one"))["project"] == first
    assert client.get(f"{API}/projects/proj-one/files/{ref}").content == wav_bytes()
    assert data(client.get(f"{API}/projects/proj-one/assets/validate")) == {"missing": [], "unused": []}
    assert len(data(client.get(f"{API}/projects/proj-one/versions"))["versions"]) >= 1
    assert data(client.get(f"{API}/settings"))["settings"]["default_resolution"] == "1080p"
    assert data(client.get(f"{API}/settings"))["settings"]["ollama_model"] == "gemma3:1b"


def test_restore_skips_or_replaces_projects_that_exist(client, data_dir: Path, monkeypatch):
    first, _second, ref = populate(client, monkeypatch)
    raw = download_backup(client)
    data(client.delete(f"{API}/projects/proj-two"))
    changed = first | {"name": "First, edited later"}
    changed["scenes"][0]["audio"] = []
    save(client, changed)
    extra = data(client.post(f"{API}/media/upload", data={"projectId": "proj-one", "kind": "sfx"}, files={"file": ("new.wav", wav_bytes(0.5))}), 201)["ref"]

    resp, _ = restore(client, raw, mode="skip", settings="false")
    report = data(resp)
    assert report["skipped"] == ["First"] and report["restored"] == ["Second"] and report["settings"] == 0
    assert data(client.get(f"{API}/projects/proj-one"))["project"]["name"] == "First, edited later"

    resp, _ = restore(client, raw, mode="replace")
    report = data(resp)
    assert sorted(report["replaced"]) == ["First", "Second"] and report["restored"] == []
    assert data(client.get(f"{API}/projects/proj-one"))["project"]["name"] == "First"
    files = data(client.get(f"{API}/projects/proj-one/files"))["files"]
    assert ref in files and extra not in files  # media is the backup's, not a mix
    # The version that was replaced can still be brought back.
    versions = data(client.get(f"{API}/projects/proj-one/versions"))["versions"]
    assert any(v["name"] == "First, edited later" and v["reason"] == "before-restore" for v in versions)
    error(client.post(f"{API}/maintenance/restore", files={"file": ("b.zip", raw)}, data={"mode": "merge"}), 400, "invalid_mode")


def test_restore_refuses_other_files_and_ignores_hostile_entries(client, data_dir: Path, tmp_path: Path):
    error(client.post(f"{API}/maintenance/restore", files={"file": ("x.zip", b"not a zip")}), 400, "invalid_backup")
    plain = io.BytesIO()
    with zipfile.ZipFile(plain, "w") as z:
        z.writestr("project.json", json.dumps(make_project()))
    assert "dashboard" in error(client.post(f"{API}/maintenance/restore", files={"file": ("p.zip", plain.getvalue())}), 400, "invalid_backup")["message"]
    future = io.BytesIO()
    with zipfile.ZipFile(future, "w") as z:
        z.writestr("toonstudio-backup.json", json.dumps({"format": "toonstudio-backup", "version": 2}))
    error(client.post(f"{API}/maintenance/restore", files={"file": ("f.zip", future.getvalue())}), 400, "invalid_backup")

    outside = data_dir.parent / "escaped.txt"
    evil = io.BytesIO()
    with zipfile.ZipFile(evil, "w") as z:
        z.writestr("toonstudio-backup.json", json.dumps({"format": "toonstudio-backup", "version": 1, "settings": {"ffmpeg_path": "C:/Windows/System32/calc.exe", "theme": "light", "unknown": 1, "default_fps": 99}, "exports": [{"projectId": "proj-good", "file": "../../x.mp4", "format": "mp4"}, {"projectId": "proj-good", "file": "v.mp4", "format": "exe"}]}))
        z.writestr("projects/proj-good/project.json", json.dumps(make_project("proj-good", "Good")))
        z.writestr("projects/proj-good/audio/ok.wav", wav_bytes(0.2))
        z.writestr("projects/proj-good/audio/evil.exe", b"MZ")
        z.writestr("projects/proj-good/../../../escaped.txt", "x")
        z.writestr("projects/proj-good/snapshots/../../../escaped.txt", "x")
        z.writestr("projects/proj-good/snapshots/notes.txt", "x")
        z.writestr("projects/proj-good/thumbnail.png", b"<svg onload=alert(1)>")
        z.writestr("projects/../escaped.txt", "x")
        z.writestr("../escaped.txt", "x")
        z.writestr("exports/proj-good/v.mp4", b"video")
        z.writestr("projects/proj-wrongid/project.json", json.dumps(make_project("proj-other", "Mismatch")))
        z.writestr("projects/proj-broken/project.json", "{")
        z.writestr("projects/proj-invalid/project.json", json.dumps(make_project("proj-invalid") | {"scenes": []}))
        z.writestr("projects/proj-nodoc/audio/a.wav", wav_bytes(0.2))
    resp, _ = restore(client, evil.getvalue())
    report = data(resp)
    assert report["restored"] == ["Good"] and report["exports"] == 0
    assert sorted(f["project"] for f in report["failed"]) == ["proj-broken", "proj-invalid", "proj-nodoc", "proj-wrongid"]
    assert report["settings"] == 1  # only the theme was acceptable
    assert data(client.get(f"{API}/settings"))["settings"]["ffmpeg_path"] == "ffmpeg-not-installed"

    assert not outside.exists() and not (data_dir / "escaped.txt").exists() and not (data_dir / "projects" / "escaped.txt").exists()
    folder = data_dir / "projects" / "proj-good"
    assert sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()) == ["audio/ok.wav", "project.json"]
    assert sorted(p.name for p in (data_dir / "projects").iterdir()) == ["proj-good"]  # failed projects leave nothing behind
    assert not (data_dir / "exports" / "proj-good").exists()


def test_backup_can_include_exported_videos(client, data_dir: Path, monkeypatch):
    from app.services import render_service

    from .test_render import start, wait_for, worker as _worker  # noqa: F401

    populate(client, monkeypatch)
    import sys

    fake = Path(__file__).with_name("fake_render_worker.py")
    monkeypatch.setattr(render_service, "worker_command", lambda job_file: [sys.executable, str(fake), str(job_file), "ok"])
    job = data(client.post(f"{API}/render/jobs", json={"projectId": "proj-one"}), 201)["job"]
    done = wait_for(client, job["id"], "completed", "failed")
    video = done["export"]
    original = client.get(video["url"]).content

    assert not any(n.startswith("exports/") for n in zipfile.ZipFile(io.BytesIO(download_backup(client))).namelist())
    raw = download_backup(client, exports=True)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert f"exports/proj-one/{video['fileName']}" in z.namelist()
        assert json.loads(z.read("toonstudio-backup.json"))["exports"][0]["title"] == "First"

    data(client.delete(f"{API}/render/exports/{video['id']}"))
    resp, _ = restore(client, raw, mode="skip")
    assert data(resp)["exports"] == 1
    listed = data(client.get(f"{API}/render/exports"))["exports"]
    assert [(e["fileName"], e["title"], e["format"], e["missing"]) for e in listed] == [(video["fileName"], "First", "mp4", False)]
    assert client.get(listed[0]["url"]).content == original
    # Restoring again does not duplicate what is already there.
    resp, _ = restore(client, raw, mode="skip")
    assert data(resp)["exports"] == 0 and len(data(client.get(f"{API}/render/exports"))["exports"]) == 1

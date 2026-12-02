from __future__ import annotations

import sqlite3
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.db import Database
from app.main import create_app
from app.services import render_service

from .test_api import API, create, data, error

FAKE = Path(__file__).with_name("fake_render_worker.py")


@pytest.fixture()
def worker(monkeypatch):
    """Replace the Node worker with the fake one; `worker.mode` picks how the next job behaves."""

    class Control:
        mode = "ok"
        commands: list[list[str]] = []

    control = Control()
    control.commands = []

    def command(job_file: Path) -> list[str]:
        cmd = [sys.executable, str(FAKE), str(job_file), control.mode]
        control.commands.append(cmd)
        return cmd

    monkeypatch.setattr(render_service, "worker_command", command)
    monkeypatch.setattr(render_service, "PROGRESS_WRITE_INTERVAL", 0)
    return control


def wait_for(client, job_id: str, *statuses: str, timeout: float = 20) -> dict:
    deadline = time.monotonic() + timeout
    while True:
        job = data(client.get(f"{API}/render/jobs/{job_id}"))["job"]
        if job["status"] in statuses:
            return job
        assert time.monotonic() < deadline, f"job stayed {job['status']}"
        time.sleep(0.05)


def start(client, **body) -> dict:
    return data(client.post(f"{API}/render/jobs", json={"projectId": "proj-test1"} | body), 201)["job"]


def test_output_sizes_match_the_editor():
    assert render_service.output_size("9:16", "720p") == (720, 1280)
    assert render_service.output_size("16:9", "1080p") == (1920, 1080)
    assert render_service.output_size("16:9", "480p") == (854, 480)
    assert render_service.output_size("1:1", "480p") == (480, 480)


def test_render_job_completes_and_lands_in_the_history(client, data_dir: Path, worker):
    create(client, name="My first video!")
    job = start(client)
    assert job["status"] == "queued" and job["format"] == "mp4" and (job["width"], job["height"], job["fps"]) == (720, 1280, 30)
    assert job["projectName"] == "My first video!" and job["duration"] == 5 and job["attempts"] == 1

    done = wait_for(client, job["id"], "completed", "failed")
    assert done["status"] == "completed" and done["progress"] == 1 and done["error"] is None
    assert done["frame"] == done["frames"] == 150
    export = done["export"]
    assert export["format"] == "mp4" and export["title"] == "My first video!" and export["duration"] == 5 and export["sizeBytes"] > 10
    assert export["fileName"].startswith("My-first-video-") and export["fileName"].endswith(".mp4")
    files = list((data_dir / "exports" / "proj-test1").iterdir())
    assert [f.name for f in files] == [export["fileName"]]  # no .part file left
    assert not (data_dir / "temp" / f"render-{job['id']}").exists()

    listed = data(client.get(f"{API}/render/exports?projectId=proj-test1"))["exports"]
    assert [e["id"] for e in listed] == [export["id"]] and listed[0]["missing"] is False
    assert data(client.get(f"{API}/render/exports?projectId=proj-other"))["exports"] == []
    inline = client.get(export["url"])
    assert inline.status_code == 200 and inline.headers["content-type"] == "video/mp4" and inline.content.endswith(b"My first video!")
    assert inline.headers["content-disposition"].startswith("inline")
    assert client.get(export["url"] + "?download=true").headers["content-disposition"].startswith("attachment")
    assert client.get(export["url"], headers={"Range": "bytes=0-3"}).status_code == 206

    # The job list shows it; a finished job can be removed without losing the video.
    assert [j["id"] for j in data(client.get(f"{API}/render/jobs?projectId=proj-test1"))["jobs"]] == [job["id"]]
    assert data(client.get(f"{API}/render/jobs?active=true"))["jobs"] == []
    data(client.delete(f"{API}/render/jobs/{job['id']}"))
    error(client.get(f"{API}/render/jobs/{job['id']}"), 404)
    assert len(data(client.get(f"{API}/render/exports"))["exports"]) == 1

    # Deleting the project keeps the exported video; deleting the export removes the file.
    data(client.delete(f"{API}/projects/proj-test1"))
    assert files[0].is_file()
    data(client.delete(f"{API}/render/exports/{export['id']}"))
    assert not files[0].exists() and data(client.get(f"{API}/render/exports"))["exports"] == []
    error(client.get(export["url"]), 404)
    error(client.delete(f"{API}/render/exports/{export['id']}"), 404)


def test_the_worker_gets_a_frozen_copy_of_the_project(client, data_dir: Path, worker):
    doc = create(client, name="Before")
    worker.mode = "slow"
    job = start(client, format="webm", resolution="480p")
    marker = data_dir / "temp" / f"render-{job['id']}" / "started"
    deadline = time.monotonic() + 15
    while not marker.exists():
        assert time.monotonic() < deadline
        time.sleep(0.05)
    running = wait_for(client, job["id"], "running")
    assert running["stage"] == "rendering" and running["progress"] == 0.5 and (running["frame"], running["frames"]) == (75, 150)
    assert (running["width"], running["height"], running["format"]) == (480, 854, "webm")

    # Edits made while it renders do not reach the job.
    data(client.put(f"{API}/projects/{doc['id']}", json={"project": doc | {"name": "After"}}))
    import json

    job_file = json.loads((data_dir / "temp" / f"render-{job['id']}" / "job.json").read_text(encoding="utf-8"))
    assert json.loads(Path(job_file["projectFile"]).read_text(encoding="utf-8"))["name"] == "Before"
    assert Path(job_file["projectDir"]) == data_dir / "projects" / doc["id"] and job_file["assetBase"].endswith(f"/api/v1/projects/{doc['id']}/files")
    assert job_file["format"] == "webm" and job_file["ffmpeg"] is None  # the test config has no FFmpeg
    assert worker.commands[-1][-2] == str(data_dir / "temp" / f"render-{job['id']}" / "job.json")

    # Cancel: the worker is killed, the half-written file is removed, nothing reaches the history.
    cancelled = data(client.post(f"{API}/render/jobs/{job['id']}/cancel"))["job"]
    assert cancelled["status"] == "cancelled"
    error(client.post(f"{API}/render/jobs/{job['id']}/cancel"), 409, "not_running")
    deadline = time.monotonic() + 15
    while (data_dir / "temp" / f"render-{job['id']}").exists():
        assert time.monotonic() < deadline, "the worker was not stopped"
        time.sleep(0.05)
    assert list((data_dir / "exports" / doc["id"]).iterdir()) == []
    assert data(client.get(f"{API}/render/exports"))["exports"] == []
    assert data(client.get(f"{API}/render/jobs/{job['id']}"))["job"]["status"] == "cancelled"

    # Retry renders the project as it is now, as the same job.
    worker.mode = "ok"
    again = data(client.post(f"{API}/render/jobs/{job['id']}/retry"))["job"]
    assert again["id"] == job["id"] and again["attempts"] == 2 and again["status"] in ("queued", "running") and again["projectName"] == "After"
    done = wait_for(client, job["id"], "completed", "failed")
    assert done["status"] == "completed" and done["export"]["title"] == "After" and done["export"]["format"] == "webm"
    error(client.post(f"{API}/render/jobs/{job['id']}/retry"), 409, "not_retryable")


def test_failures_are_reported_and_can_be_retried(client, data_dir: Path, worker):
    create(client)
    worker.mode = "fail"
    failed = wait_for(client, start(client)["id"], "failed", "completed")
    assert failed["status"] == "failed" and failed["error"] == "FFmpeg failed (exit 1): no such filter" and failed["export"] is None

    worker.mode = "crash"
    crashed = wait_for(client, start(client)["id"], "failed", "completed")
    assert "exit code 3" in crashed["error"] and "Out of memory" in crashed["error"]
    assert list((data_dir / "exports").rglob("*.*")) == []

    worker.mode = "garbage"  # noise on stdout is ignored; warnings are kept
    fixed = data(client.post(f"{API}/render/jobs/{failed['id']}/retry"))["job"]
    done = wait_for(client, fixed["id"], "completed", "failed")
    assert done["status"] == "completed" and done["attempts"] == 2 and done["error"] is None and len(done["warnings"]) == 1


def test_a_render_that_stops_reporting_is_stopped_and_frees_the_queue(client, data_dir: Path, worker, monkeypatch):
    create(client)
    monkeypatch.setattr(render_service, "_stall_timeout", lambda: 1.0)
    worker.mode = "slow"  # reports progress once, then stays silent for a minute
    hung = start(client)
    waiting = start(client)  # RENDER_CONCURRENCY is 1: this one can only start once the first is stopped
    began = time.monotonic()
    failed = wait_for(client, hung["id"], "failed", "completed", "cancelled")
    assert failed["status"] == "failed" and "stopped responding" in failed["error"] and failed["export"] is None
    assert time.monotonic() - began < 15  # stopped by the watchdog, not by the worker's own 60 s
    assert list((data_dir / "exports").rglob("*.part.*")) == []

    # The queue moves on, and the stopped job can be rendered again.
    wait_for(client, waiting["id"], "running", "failed")
    data(client.post(f"{API}/render/jobs/{waiting['id']}/cancel"))
    monkeypatch.setattr(render_service, "_stall_timeout", lambda: 60.0)
    worker.mode = "ok"
    deadline = time.monotonic() + 15
    while True:
        resp = client.post(f"{API}/render/jobs/{hung['id']}/retry")
        if resp.status_code != 409:  # 409 still_stopping while the first attempt is cleaned up
            break
        assert time.monotonic() < deadline
        time.sleep(0.05)
    assert data(resp)["job"]["attempts"] == 2
    assert wait_for(client, hung["id"], "completed", "failed")["status"] == "completed"


def test_the_stall_timeout_setting_has_sane_limits():
    assert Settings(_env_file=None).render_stall_timeout_seconds == 180
    with pytest.raises(ValueError):
        Settings(_env_file=None, render_stall_timeout_seconds=1)


def test_jobs_wait_their_turn_and_can_be_cancelled_in_the_queue(client, data_dir: Path, worker):
    create(client)
    worker.mode = "slow"
    first = start(client)
    wait_for(client, first["id"], "running")
    second = start(client)  # RENDER_CONCURRENCY is 1
    time.sleep(0.3)
    assert data(client.get(f"{API}/render/jobs/{second['id']}"))["job"]["status"] == "queued"
    assert {j["id"] for j in data(client.get(f"{API}/render/jobs?active=true"))["jobs"]} == {first["id"], second["id"]}
    error(client.delete(f"{API}/render/jobs/{second['id']}"), 409, "still_running")

    assert data(client.post(f"{API}/render/jobs/{second['id']}/cancel"))["job"]["status"] == "cancelled"
    assert not (data_dir / "temp" / f"render-{second['id']}").exists()
    worker.mode = "ok"
    retried = data(client.post(f"{API}/render/jobs/{second['id']}/retry"))["job"]  # allowed at once: it never started
    assert retried["status"] == "queued"

    # Deleting the project stops its renders.
    data(client.delete(f"{API}/projects/proj-test1"))
    assert wait_for(client, first["id"], "cancelled")["status"] == "cancelled"
    assert wait_for(client, second["id"], "cancelled", "failed")["status"] in ("cancelled", "failed")
    assert sum(1 for c in worker.commands if c[-2] != "job.json") == 1  # the queued job never started a worker


def test_request_validation_and_missing_renderer(client, monkeypatch, worker):
    create(client)
    error(client.post(f"{API}/render/jobs", json={"projectId": "proj-none"}), 404)
    error(client.post(f"{API}/render/jobs", json={"projectId": "../x"}), 400, "invalid_id")
    error(client.post(f"{API}/render/jobs", json={"projectId": "proj-test1", "format": "avi"}), 422)
    error(client.post(f"{API}/render/jobs", json={"projectId": "proj-test1", "resolution": "4k"}), 422)
    error(client.get(f"{API}/render/jobs/job-none"), 404)
    error(client.get(f"{API}/render/exports/exp-none/file"), 404)
    error(client.post(f"{API}/render/jobs/job-none/retry"), 404)

    monkeypatch.undo()
    monkeypatch.setattr(render_service.shutil, "which", lambda name: None)
    assert "Node.js" in error(client.post(f"{API}/render/jobs", json={"projectId": "proj-test1"}), 503, "render_unavailable")["message"]
    checks = {c["name"]: c for c in data(client.get(f"{API}/health?full=true"))["checks"]}
    assert checks["Video export (Remotion)"]["ok"] is False and checks["Video export (Remotion)"]["required"] is False


def test_restart_marks_interrupted_jobs_failed(data_dir: Path, worker):
    settings = Settings(_env_file=None, data_dir=str(data_dir), database_url="", tts_provider="mock", ffmpeg_path="ffmpeg-not-installed", rhubarb_path="rhubarb-not-installed", ollama_base_url="http://127.0.0.1:9")
    worker.mode = "slow"
    with TestClient(create_app(settings)) as first:
        create(first)
        job = start(first)
        wait_for(first, job["id"], "running")
        # Simulate a crash: the row says "running" but no process will ever finish it.
        render_service._update(job["id"], status="running")
        render_service.manager.cancelled.clear()
    stale = data_dir / "temp" / "render-job-old"
    stale.mkdir(parents=True)
    (stale / "job.json").write_text("{}")
    with TestClient(create_app(settings)) as second:
        render_service._update(job["id"], status="running")  # as left behind by the crashed server
        assert render_service.recover() == 1
        after = data(second.get(f"{API}/render/jobs/{job['id']}"))["job"]
        assert after["status"] == "failed" and "Retry" in after["error"]
        assert not stale.exists()
        worker.mode = "ok"
        data(second.post(f"{API}/render/jobs/{job['id']}/retry"))
        assert wait_for(second, job["id"], "completed", "failed")["status"] == "completed"


def test_old_databases_get_the_new_columns(tmp_path: Path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE render_jobs (id VARCHAR(80) PRIMARY KEY, project_id VARCHAR(80), status VARCHAR(20), progress FLOAT, settings_json TEXT, snapshot_file VARCHAR(300), error TEXT, created_at VARCHAR(40), updated_at VARCHAR(40))")
    con.execute("INSERT INTO render_jobs VALUES ('job-old', 'p', 'failed', 0, '{}', '', NULL, 'a', 'b')")
    con.commit()
    con.close()
    db = Database(f"sqlite:///{path.as_posix()}")
    db.create_all()
    db.create_all()  # running it again changes nothing
    con = sqlite3.connect(path)
    assert con.execute("SELECT stage, detail_json, attempts FROM render_jobs WHERE id = 'job-old'").fetchone() == ("", "{}", 1)
    assert "title" in [r[1] for r in con.execute("PRAGMA table_info(exported_videos)")]
    con.close()
    db.dispose()

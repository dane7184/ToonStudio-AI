from __future__ import annotations

import base64
import io
import json
import zipfile
from pathlib import Path

import pytest

from app.core.config import REPO_ROOT, Settings, bundled_tool
from app.core.errors import AppError
from app.core.paths import safe_join, validate_id
from app.core.process import run_tool
from app.providers import lipsync

from .conftest import PNG_1PX, make_project, wav_bytes

API = "/api/v1"


def data(resp, status: int = 200):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert body["success"] is True and body["error"] is None
    return body["data"]


def error(resp, status: int, code: str | None = None):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert body["success"] is False and body["data"] is None
    if code:
        assert body["error"]["code"] == code
    return body["error"]


def create(client, project_id: str = "proj-test1", **kw) -> dict:
    doc = make_project(project_id, **kw)
    data(client.post(f"{API}/projects", json={"project": doc}), 201)
    return doc


# ----------------------------------------------------------- basics ----


def test_health_and_envelope(client):
    d = data(client.get(f"{API}/health"))
    assert d["status"] == "ok" and d["service"] == "toonstudio-api"
    full = data(client.get(f"{API}/health?full=true"))
    names = {c["name"]: c for c in full["checks"]}
    assert names["Database (SQLite)"]["ok"] and names["Storage directory"]["ok"]
    assert names["FFmpeg"]["ok"] is False and names["FFmpeg"]["hint"]
    assert names["Rhubarb Lip Sync"]["required"] is False
    assert full["status"] == "degraded"  # FFmpeg is required and absent in the test config
    error(client.get(f"{API}/nope"), 404, "http_error")


def test_only_local_hosts_and_origins(client):
    assert client.get(f"{API}/health", headers={"host": "evil.example.com"}).status_code == 400
    ok = client.get(f"{API}/health", headers={"origin": "http://localhost:3000"})
    assert ok.headers["access-control-allow-origin"] == "http://localhost:3000"
    bad = client.get(f"{API}/health", headers={"origin": "https://evil.example.com"})
    assert "access-control-allow-origin" not in bad.headers


def test_catalog(client):
    assert {c["id"] for c in data(client.get(f"{API}/characters"))} >= {"schoolboy", "teacher", "rabbit", "dog", "cat", "turtle", "lion", "elephant", "monkey", "bird"}
    assert len(data(client.get(f"{API}/backgrounds"))) == 13
    anims = data(client.get(f"{API}/animations"))
    assert {a["id"] for a in anims["animations"]} >= {"idle", "walking", "talking", "waving"}


# ----------------------------------------------------------- projects ----


def test_project_lifecycle(client, data_dir: Path):
    doc = create(client)
    folder = data_dir / "projects" / doc["id"]
    assert json.loads((folder / "project.json").read_text("utf-8"))["name"] == "Test project"
    assert not (data_dir / "toonstudio.db").stat().st_size == 0

    listing = data(client.get(f"{API}/projects"))
    assert listing[0] | {"thumbnail": None} == listing[0]
    assert listing[0]["sceneCount"] == 1 and listing[0]["duration"] == 5 and listing[0]["aspectRatio"] == "9:16"

    # Save with a thumbnail; the previous document is snapshotted.
    doc["name"] = "Renamed"
    doc["scenes"][0]["duration"] = 8
    thumb = "data:image/png;base64," + base64.b64encode(PNG_1PX).decode()
    saved = data(client.put(f"{API}/projects/{doc['id']}", json={"project": doc, "thumbnail": thumb}))
    assert saved["name"] == "Renamed" and saved["duration"] == 8 and saved["thumbnail"].startswith(f"{API}/projects/{doc['id']}/thumbnail")
    assert client.get(saved["thumbnail"]).content == PNG_1PX
    assert len(list((folder / "snapshots").glob("project-*.json"))) == 1
    assert data(client.get(f"{API}/projects/{doc['id']}"))["project"] == doc

    data(client.patch(f"{API}/projects/{doc['id']}", json={"name": "  Third name "}))
    assert data(client.get(f"{API}/projects/{doc['id']}"))["project"]["name"] == "Third name"
    backup = data(client.post(f"{API}/projects/{doc['id']}/backup"), 201)
    assert (folder / "snapshots" / backup["snapshot"]).is_file()

    copy = data(client.post(f"{API}/projects/{doc['id']}/duplicate"), 201)["project"]
    assert copy["id"] != doc["id"] and copy["name"] == "Third name (copy)"
    assert len(data(client.get(f"{API}/projects"))) == 2

    data(client.delete(f"{API}/projects/{doc['id']}"))
    assert not folder.exists()
    error(client.get(f"{API}/projects/{doc['id']}"), 404, "not_found")
    assert [p["id"] for p in data(client.get(f"{API}/projects"))] == [copy["id"]]


def test_project_validation(client):
    create(client)
    error(client.post(f"{API}/projects", json={"project": make_project()}), 409, "already_exists")
    error(client.put(f"{API}/projects/proj-other", json={"project": make_project()}), 400, "id_mismatch")
    error(client.put(f"{API}/projects/proj-missing", json={"project": make_project("proj-missing")}), 404)
    bad = make_project("proj-bad")
    bad["scenes"] = []
    details = error(client.post(f"{API}/projects", json={"project": bad}), 422, "invalid_project")["details"]
    assert details[0]["path"] == "scenes"
    bad = make_project("proj-bad")
    bad["aspectRatio"] = "4:3"
    error(client.post(f"{API}/projects", json={"project": bad}), 422, "invalid_project")
    bad = make_project("../escape")
    error(client.post(f"{API}/projects", json={"project": bad}), 400, "invalid_id")
    # References must stay inside the project's audio/ and assets/ folders.
    bad = make_project("proj-bad")
    bad["scenes"][0]["audio"] = [{"id": "a", "src": "../../secret.wav"}]
    error(client.post(f"{API}/projects", json={"project": bad}), 422, "invalid_project")
    error(client.post(f"{API}/projects", json={"project": make_project("proj-t"), "thumbnail": "data:text/html;base64,AAAA"}), 400, "invalid_thumbnail")
    error(client.post(f"{API}/projects", json={"nope": 1}), 422, "validation_error")


# ------------------------------------------------- filesystem safety ----


def test_safe_join_rejects_escapes(tmp_path: Path):
    base = tmp_path / "base"
    base.mkdir()
    assert safe_join(base, "audio/line-1.wav") == (base / "audio" / "line-1.wav").resolve()
    for bad in ["../x", "audio/../../x", "/etc/passwd", "C:/Windows/win.ini", "audio\\..\\x", "audio//x", "./x", "", "a\x00b", "audio/.hidden", "audio/sp ace.wav"]:
        with pytest.raises(AppError):
            safe_join(base, bad)
    for bad in ["", "..", "a/b", "a b", "x" * 81, "-lead", "a.b"]:
        with pytest.raises(AppError):
            validate_id(bad)
    assert validate_id("proj-abc_123") == "proj-abc_123"


def test_file_routes_cannot_leave_the_project(client, data_dir: Path):
    doc = create(client)
    (data_dir / "secret.txt").write_text("top secret", encoding="utf-8")
    for ref in ["../../secret.txt", "..%2F..%2Fsecret.txt", "audio/..%2F..%2F..%2Fsecret.txt", "project.json", "snapshots/x.json", "audio/%2e%2e/%2e%2e/secret.txt"]:
        r = client.get(f"{API}/projects/{doc['id']}/files/{ref}")
        assert r.status_code in (400, 404), ref
        assert b"top secret" not in r.content
    assert client.get(f"{API}/projects/..%2F..%2Fx").status_code in (400, 404)
    error(client.get(f"{API}/projects/bad id!"), 400, "invalid_id")


def test_tools_are_whitelisted():
    with pytest.raises(AppError) as exc:
        run_tool("cmd.exe", ["/c", "echo hi"])
    assert exc.value.code == "tool_not_allowed"
    with pytest.raises(AppError):
        run_tool("ffmpeg-does-not-exist-anywhere", ["-version"])  # not on the whitelist either


def test_settings_cannot_point_at_arbitrary_programs(client, tmp_path: Path):
    s = data(client.get(f"{API}/settings"))
    assert s["settings"]["ollama_base_url"] == "http://127.0.0.1:9" and s["info"]["tts_provider"] == "mock"
    updated = data(client.put(f"{API}/settings", json={"ollama_model": "qwen3:1.7b", "default_fps": 24, "theme": "light", "default_resolution": "1080p"}))
    assert updated["settings"]["ollama_model"] == "qwen3:1.7b" and updated["settings"]["default_fps"] == 24
    assert data(client.get(f"{API}/settings"))["settings"]["theme"] == "light"

    fake = tmp_path / "cmd.exe"
    fake.write_bytes(b"MZ")
    for bad in [{"ffmpeg_path": str(fake)}, {"ffmpeg_path": "powershell"}, {"rhubarb_path": "ffmpeg"}, {"ffmpeg_path": "ffmpeg; rm -rf /"}, {"default_fps": 60}, {"ollama_base_url": "file:///etc/passwd"}, {"theme": "neon"}]:
        error(client.put(f"{API}/settings", json=bad), 422, "validation_error")
    real = tmp_path / "ffmpeg.exe"
    real.write_bytes(b"MZ")
    assert data(client.put(f"{API}/settings", json={"ffmpeg_path": str(real)}))["settings"]["ffmpeg_path"] == str(real)


# ------------------------------------------------------------ uploads ----


def upload(client, project_id: str, kind: str, name: str, content: bytes, mime: str = "application/octet-stream"):
    return client.post(f"{API}/media/upload", data={"projectId": project_id, "kind": kind}, files={"file": (name, content, mime)})


def test_image_upload_is_sniffed_not_trusted(client, data_dir: Path):
    doc = create(client)
    up = data(upload(client, doc["id"], "image", "../../evil name.png", PNG_1PX, "image/png"), 201)
    assert up["ref"].startswith("assets/img-") and up["ref"].endswith(".png")
    assert (data_dir / "projects" / doc["id"] / up["ref"]).read_bytes() == PNG_1PX
    got = client.get(up["url"])
    assert got.content == PNG_1PX and got.headers["content-type"] == "image/png" and got.headers["x-content-type-options"] == "nosniff"

    svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    assert data(upload(client, doc["id"], "image", "a.svg", svg), 201)["ref"].endswith(".svg")
    error(upload(client, doc["id"], "image", "a.png", b"MZ this is not an image"), 415, "unsupported_image")
    error(upload(client, doc["id"], "image", "a.svg", svg.replace(b"<rect", b"<script>alert(1)</script><rect")), 415, "unsafe_svg")
    error(upload(client, doc["id"], "image", "a.svg", svg.replace(b"<rect", b'<rect onload="x()"')), 415, "unsafe_svg")
    error(upload(client, doc["id"], "image", "a.png", b""), 400, "empty_file")
    error(upload(client, doc["id"], "image", "big.png", PNG_1PX + b"0" * (8 * 1024 * 1024)), 413, "too_large")
    error(upload(client, "proj-none", "image", "a.png", PNG_1PX), 404)
    error(upload(client, doc["id"], "program", "a.exe", b"MZ"), 400, "invalid_kind")
    # Nothing was left behind in temp.
    assert list((data_dir / "temp").iterdir()) == []


def test_audio_upload_waveform_and_cleanup(client, data_dir: Path):
    doc = create(client)
    up = data(upload(client, doc["id"], "voice", "my take.wav", wav_bytes(1.0), "audio/wav"), 201)
    assert up["ref"].startswith("audio/voice-") and up["duration"] == pytest.approx(1.0, abs=0.01)
    wave_data = data(client.get(f"{API}/audio/waveform", params={"projectId": doc["id"], "ref": up["ref"], "points": 40}))
    assert wave_data["duration"] == pytest.approx(1.0, abs=0.01)
    assert max(wave_data["peaks"]) == 1 and wave_data["peaks"][0] == 0

    # Without FFmpeg, compressed formats are refused with an actionable message.
    err = error(upload(client, doc["id"], "voice", "take.mp3", b"ID3" + b"\x00" * 100), 503, "ffmpeg_missing")
    assert "FFmpeg" in err["message"]
    error(upload(client, doc["id"], "voice", "take.txt", b"hello"), 415, "unsupported_audio")
    error(upload(client, doc["id"], "voice", "broken.wav", b"RIFFxxxxWAVEnot really"), 503)

    report = data(client.get(f"{API}/projects/{doc['id']}/assets/validate"))
    assert report == {"missing": [], "unused": [up["ref"]]}
    doc["scenes"][0]["audio"] = [{"id": "a1", "kind": "voice", "name": "take", "src": up["ref"], "start": 0, "duration": 1}, {"id": "a2", "kind": "voice", "name": "gone", "src": "audio/missing.wav", "start": 1, "duration": 1}]
    data(client.put(f"{API}/projects/{doc['id']}", json={"project": doc}))
    assert data(client.get(f"{API}/projects/{doc['id']}/assets/validate")) == {"missing": ["audio/missing.wav"], "unused": []}
    extra = data(upload(client, doc["id"], "sfx", "boom.wav", wav_bytes(0.3)), 201)
    assert data(client.post(f"{API}/projects/{doc['id']}/assets/cleanup"))["removed"] == [extra["ref"]]
    assert data(client.get(f"{API}/projects/{doc['id']}/files"))["files"] == [up["ref"]]


# ------------------------------------------------- speech and lip-sync ----


def test_text_to_speech_with_mock_provider_and_cache(client, data_dir: Path):
    doc = create(client)
    voices = data(client.get(f"{API}/audio/voices"))
    assert voices["provider"] == "mock" and {v["id"] for v in voices["voices"]} == {"mock-female", "mock-male"}

    body = {"projectId": doc["id"], "text": "  One day I will become   a developer. ", "gender": "male", "speed": 1.0}
    first = data(client.post(f"{API}/audio/text-to-speech", json=body), 201)
    assert first["voiceId"] == "mock-male" and first["text"] == "One day I will become a developer." and first["cached"] is False
    assert first["duration"] > 1 and (data_dir / "projects" / doc["id"] / first["ref"]).is_file()
    sync = first["lipSync"]
    assert sync["provider"] == "amplitude" and "Rhubarb" in sync["warning"]
    cues = sync["cues"]
    assert cues[0]["start"] == 0 and cues[-1]["end"] == pytest.approx(first["duration"], abs=0.06)
    assert all(a["end"] == b["start"] for a, b in zip(cues, cues[1:]))
    assert {c["value"] for c in cues} <= lipsync.VISEMES and any(c["value"] == "D" for c in cues) and any(c["value"] == "X" for c in cues)

    second = data(client.post(f"{API}/audio/text-to-speech", json=body), 201)
    assert second["cached"] is True and second["ref"] != first["ref"] and second["duration"] == first["duration"]
    faster = data(client.post(f"{API}/audio/text-to-speech", json=body | {"speed": 2.0, "lipSync": False}), 201)
    assert faster["duration"] < first["duration"] * 0.7 and "lipSync" not in faster
    assert data(client.post(f"{API}/audio/text-to-speech", json=body | {"gender": "child"}), 201)["voiceId"] == "mock-female"

    again = data(client.post(f"{API}/audio/lip-sync", json={"projectId": doc["id"], "ref": first["ref"]}))
    assert again["cues"] == cues

    error(client.post(f"{API}/audio/text-to-speech", json=body | {"voiceId": "en_US-nobody"}), 400, "unknown_voice")
    error(client.post(f"{API}/audio/text-to-speech", json=body | {"text": "   "}), 400, "empty_text")
    error(client.post(f"{API}/audio/text-to-speech", json=body | {"speed": 9}), 422)
    error(client.post(f"{API}/audio/text-to-speech", json=body | {"voiceId": "../x"}), 422)
    error(client.post(f"{API}/audio/lip-sync", json={"projectId": doc["id"], "ref": "audio/../project.json"}), 400, "invalid_path")
    error(client.post(f"{API}/audio/lip-sync", json={"projectId": doc["id"], "ref": "audio/none.wav"}), 404)
    assert data(client.post(f"{API}/maintenance/clear-cache"))["removed"] >= 2


def test_amplitude_cues_follow_loudness(tmp_path: Path):
    path = tmp_path / "a.wav"
    path.write_bytes(wav_bytes(1.0, loud_from=0.5))
    cues = lipsync.amplitude_cues(path)
    assert cues[0] == {"start": 0.0, "end": 0.5, "value": "X"}
    assert cues[1]["value"] in {"D", "C", "E"} and cues[-1]["end"] == 1.0
    silent = tmp_path / "s.wav"
    silent.write_bytes(wav_bytes(0.4, loud_from=9))
    assert lipsync.amplitude_cues(silent) == [{"start": 0.0, "end": 0.4, "value": "X"}]


# ---------------------------------------------------- import / export ----


def test_export_and_import_round_trip(client, data_dir: Path):
    doc = create(client)
    img = data(upload(client, doc["id"], "image", "a.png", PNG_1PX), 201)
    aud = data(upload(client, doc["id"], "voice", "a.wav", wav_bytes(0.5)), 201)
    doc["scenes"][0]["backgroundSrc"] = img["ref"]
    doc["scenes"][0]["audio"] = [{"id": "a1", "kind": "voice", "name": "a", "src": aud["ref"], "start": 0, "duration": 0.5}]
    data(client.put(f"{API}/projects/{doc['id']}", json={"project": doc, "thumbnail": "data:image/png;base64," + base64.b64encode(PNG_1PX).decode()}))

    resp = client.get(f"{API}/projects/{doc['id']}/export")
    assert resp.status_code == 200 and resp.headers["content-type"] == "application/zip"
    names = set(zipfile.ZipFile(io.BytesIO(resp.content)).namelist())
    assert names == {"project.json", "thumbnail.png", img["ref"], aud["ref"]}
    assert list((data_dir / "temp").iterdir()) == []  # the temporary archive is removed after sending

    imported = data(client.post(f"{API}/projects/import", files={"file": ("story.zip", resp.content, "application/zip")}), 201)["project"]
    assert imported["id"] != doc["id"] and imported["scenes"] == doc["scenes"]
    assert data(client.get(f"{API}/projects/{imported['id']}/assets/validate")) == {"missing": [], "unused": []}
    assert client.get(f"{API}/projects/{imported['id']}/files/{aud['ref']}").status_code == 200
    assert any(p["id"] == imported["id"] and p["thumbnail"] for p in data(client.get(f"{API}/projects")))


def test_import_ignores_hostile_archive_entries(client, data_dir: Path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("project.json", json.dumps(make_project("proj-whatever")))
        z.writestr("../../evil.txt", "escaped")
        z.writestr("/abs.txt", "escaped")
        z.writestr("audio/../../evil2.txt", "escaped")
        z.writestr("audio/run.exe", "MZ")
        z.writestr("snapshots/old.json", "{}")
        z.writestr("assets/ok.png", PNG_1PX)
    imported = data(client.post(f"{API}/projects/import", files={"file": ("x.zip", buf.getvalue())}), 201)["project"]
    folder = data_dir / "projects" / imported["id"]
    files = sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())
    assert files == ["assets/ok.png", "project.json"]
    assert not list(data_dir.parent.rglob("evil*.txt")) and not list(data_dir.rglob("abs.txt"))

    error(client.post(f"{API}/projects/import", files={"file": ("x.zip", b"not a zip")}), 400, "invalid_archive")
    empty = io.BytesIO()
    with zipfile.ZipFile(empty, "w") as z:
        z.writestr("readme.txt", "hi")
    error(client.post(f"{API}/projects/import", files={"file": ("x.zip", empty.getvalue())}), 400, "invalid_archive")
    error(client.post(f"{API}/projects/import", files={"file": ("x.exe", b"MZ")}), 400, "unsupported_file")
    # A failed import leaves no half-created project behind.
    assert len(list((data_dir / "projects").iterdir())) == 1


def test_import_phase1_browser_bundle(client, data_dir: Path):
    doc = make_project("proj-browser")
    doc["scenes"][0]["backgroundSrc"] = "assets/img-abc.png"
    bundle = {
        "format": "toonstudio-project",
        "version": 1,
        "project": doc,
        "thumbnail": "javascript:alert(1)",
        "assets": {"assets/img-abc.png": "data:image/png;base64," + base64.b64encode(PNG_1PX).decode(), "../x.png": "data:image/png;base64,AAAA", "assets/bad.png": "data:text/html;base64,AAAA"},
    }
    imported = data(client.post(f"{API}/projects/import", files={"file": ("old.json", json.dumps(bundle))}), 201)["project"]
    folder = data_dir / "projects" / imported["id"]
    assert (folder / "assets" / "img-abc.png").read_bytes() == PNG_1PX
    assert sorted(p.name for p in (folder / "assets").iterdir()) == ["img-abc.png"]
    assert not (folder / "thumbnail.png").exists()
    error(client.post(f"{API}/projects/import", files={"file": ("x.json", b"{nope")}), 400, "invalid_json")


def test_paths_resolve_from_the_repository_root(monkeypatch, tmp_path: Path):
    monkeypatch.chdir(tmp_path)
    s = Settings(_env_file=None, data_dir="./data", database_url="sqlite:///./data/toonstudio.db")
    assert s.data_path == (REPO_ROOT / "data").resolve()
    assert s.db_url == f"sqlite:///{(REPO_ROOT / 'data' / 'toonstudio.db').resolve().as_posix()}"


# -------------------------------- real Piper + Rhubarb (when installed) ----

REAL_DATA = REPO_ROOT / "data"
HAS_PIPER = any((REAL_DATA / "models" / "voices").glob("*.onnx"))
HAS_RHUBARB = bundled_tool(REAL_DATA, "rhubarb") is not None


@pytest.mark.skipif(not (HAS_PIPER and HAS_RHUBARB), reason="Piper voice or Rhubarb not installed in data/")
def test_real_piper_speech_and_rhubarb_lipsync(tmp_path: Path):
    from app.providers.tts import PiperProvider

    piper = PiperProvider(REAL_DATA / "models" / "voices")
    voice = piper.list_voices()[0]
    assert voice.language.startswith("en")
    wav = tmp_path / "line.wav"
    text = "One day, I will become a successful developer."
    piper.synthesize(text, voice.id, 1.0, wav)
    env = lipsync.envelope(wav)
    assert 1.5 < len(env) * 0.05 < 8 and max(env) > 0.02

    cues = lipsync.rhubarb_cues(str(bundled_tool(REAL_DATA, "rhubarb")), wav, text, tmp_path)
    assert len(cues) > 8 and cues[0]["start"] == 0
    assert {c["value"] for c in cues} <= lipsync.VISEMES and len({c["value"] for c in cues}) >= 4
    assert all(a["end"] == pytest.approx(b["start"], abs=0.011) for a, b in zip(cues, cues[1:]))

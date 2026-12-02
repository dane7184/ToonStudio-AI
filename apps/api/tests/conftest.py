from __future__ import annotations

import math
import struct
import sys
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture()
def client(data_dir: Path):
    # Isolated storage, mock TTS, and tool paths that do not exist so tests never
    # depend on what happens to be installed on the machine. Port 9 is closed, so
    # no test can reach a real Ollama by accident.
    settings = Settings(_env_file=None, data_dir=str(data_dir), database_url="", tts_provider="mock", ffmpeg_path="ffmpeg-not-installed", rhubarb_path="rhubarb-not-installed", ollama_base_url="http://127.0.0.1:9")
    with TestClient(create_app(settings)) as c:
        yield c


def make_project(project_id: str = "proj-test1", name: str = "Test project") -> dict:
    return {
        "schemaVersion": 1,
        "id": project_id,
        "name": name,
        "aspectRatio": "9:16",
        "fps": 30,
        "scenes": [
            {
                "id": "scene-1",
                "name": "Scene 1",
                "duration": 5,
                "backgroundId": "classroom",
                "objects": [{"id": "obj-1", "type": "character", "name": "Boy", "characterId": "schoolboy", "x": 0.5, "y": 0.88}],
                "audio": [],
            }
        ],
        "audio": [],
        "createdAt": "2026-01-01T00:00:00.000Z",
        "updatedAt": "2026-01-01T00:00:00.000Z",
    }


def wav_bytes(seconds: float = 1.0, rate: int = 16000, loud_from: float = 0.25) -> bytes:
    """A mono 16-bit WAV: silence, then a 220 Hz tone."""
    import io

    n = int(seconds * rate)
    samples = [0 if i < loud_from * rate else int(12000 * math.sin(2 * math.pi * 220 * i / rate)) for i in range(n)]
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(struct.pack(f"<{n}h", *samples))
    return buf.getvalue()


PNG_1PX = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082"
)

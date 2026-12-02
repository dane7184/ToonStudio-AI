"""Stands in for the Node render worker in tests: same command-line contract
(a job file), same JSON lines on stdout, no browser and no FFmpeg.
Usage: fake_render_worker.py <job.json> <ok|fail|crash|slow|garbage>"""
import json
import sys
import time
from pathlib import Path

job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
mode = sys.argv[2]


def emit(**message):
    print(json.dumps(message), flush=True)


project = json.loads(Path(job["projectFile"]).read_text(encoding="utf-8"))
frames = round(sum(s["duration"] for s in project["scenes"]) * project.get("fps", 30))
emit(type="progress", stage="preparing", progress=0.02)
if mode == "garbage":
    print("webpack compiled with 1 warning", flush=True)
    print("[1, 2, 3]", flush=True)
emit(type="progress", stage="rendering", progress=0.5, frame=frames // 2, frames=frames)
if mode == "slow":
    Path(job["output"]).parent.mkdir(parents=True, exist_ok=True)
    Path(job["output"]).write_bytes(b"half a video")
    Path(job["workDir"]).parent.joinpath("started").write_text("x")
    time.sleep(60)
if mode == "fail":
    emit(type="error", message="FFmpeg failed (exit 1): no such filter", detail="stack")
    sys.exit(1)
if mode == "crash":
    print("Out of memory", file=sys.stderr, flush=True)
    sys.exit(3)
Path(job["output"]).parent.mkdir(parents=True, exist_ok=True)
Path(job["output"]).write_bytes(b"\x00\x00\x00\x18ftypmp42" + project["name"].encode())
emit(type="progress", stage="audio", progress=0.97, frame=frames, frames=frames)
emit(type="done", output=job["output"], width=job["width"], height=job["height"], fps=project.get("fps", 30), frames=frames, duration=frames / project.get("fps", 30), sizeBytes=1, audioClips=0, warnings=["An image used in the project could not be loaded and is missing from the video."] if mode == "garbage" else [])

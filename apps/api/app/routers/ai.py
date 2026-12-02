"""AI story generation (local Ollama, with a built-in template fallback)."""
from __future__ import annotations

from fastapi import APIRouter

from ..core.errors import ok
from ..schemas import StoryBody
from ..services import story_service

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/status")
def status():
    return ok(story_service.status())


@router.post("/story")
def story(body: StoryBody):
    """Always answers with a valid story: `source` says whether the model or the template wrote it."""
    return ok(story_service.generate_story(body.prompt, body.scene_count, body.mode))

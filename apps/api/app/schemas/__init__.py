"""Request bodies. JSON uses camelCase, matching the TypeScript side."""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class ProjectBody(ApiModel):
    project: dict[str, Any]
    thumbnail: str | None = Field(default=None, max_length=4 * 1024 * 1024)


class RenameBody(ApiModel):
    name: str = Field(min_length=1, max_length=160, pattern=r"\S")


class TextToSpeechBody(ApiModel):
    project_id: str
    text: str = Field(min_length=1, max_length=2000)
    voice_id: str | None = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9._-]+$")
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    gender: str | None = Field(default=None, pattern=r"^(male|female|child)$")
    lip_sync: bool = True


class LipSyncBody(ApiModel):
    project_id: str
    ref: str = Field(max_length=200)
    text: str | None = Field(default=None, max_length=2000)

class RestoreVersionBody(ApiModel):
    file: str = Field(max_length=60, pattern=r"^project-\d{8}-\d{6}-\d{3}\.json$")


class RenderBody(ApiModel):
    project_id: str
    format: str = Field(default="mp4", pattern=r"^(mp4|webm)$")
    # Short edge of the video; the default comes from the settings.
    resolution: str | None = Field(default=None, pattern=r"^(480p|720p|1080p)$")


class StoryBody(ApiModel):
    prompt: str = Field(min_length=1, max_length=1000, pattern=r"\S")
    scene_count: int = Field(default=4, ge=2, le=8)
    # "template" skips the language model and uses the built-in story templates.
    mode: str = Field(default="auto", pattern=r"^(auto|template)$")

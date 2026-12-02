"""Story generation: ask the local model for a small story plan, validate it
strictly, feed the problems back and retry, and fall back to the built-in
template generator when the model is unavailable or keeps getting it wrong.

The model never writes a project document. It only fills in this plan, whose
every id must come from the asset catalogue; the editor turns the plan into
scenes (apps/web/lib/story/build.ts)."""
from __future__ import annotations

import json
import logging
import re
import time
import unicodedata
from typing import Any

from ..core.context import ctx
from ..providers.llm import LLMUnavailable, OllamaClient
from . import settings_service, story_fallback
from .catalog_service import catalog

log = logging.getLogger("toonstudio")

MIN_SCENES, MAX_SCENES = 2, 8
MAX_CAST = 4
MAX_SPEAKERS_PER_SCENE = 3
MAX_LINES_PER_SCENE = 4
MAX_TITLE, MAX_SCENE_TITLE, MAX_NAME, MAX_NARRATION, MAX_LINE = 80, 60, 24, 240, 160
# Clips that read well while a character is speaking a line.
STORY_ACTIONS = ["talking", "idle", "waving", "thinking", "pointing", "clapping", "jumping", "laughing", "crying", "surprised", "angry", "dancing"]
MAX_ERRORS_REPORTED = 8


def _vocabulary() -> dict[str, list[str]]:
    c = catalog()
    return {
        "characters": [x["id"] for x in c["characters"]],
        "backgrounds": [x["id"] for x in c["backgrounds"]],
        "emotions": [x["id"] for x in c["expressions"]],
        "actions": [a for a in STORY_ACTIONS if a in {x["id"] for x in c["animations"]}],
    }


def story_schema(scene_count: int) -> dict[str, Any]:
    """JSON schema handed to Ollama as the output format (constrained decoding)."""
    v = _vocabulary()
    line = {
        "type": "object",
        "properties": {
            "speaker": {"type": "string", "enum": v["characters"]},
            "text": {"type": "string"},
            "emotion": {"type": "string", "enum": v["emotions"]},
            "action": {"type": "string", "enum": v["actions"]},
        },
        "required": ["speaker", "text", "emotion", "action"],
    }
    scene = {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "background": {"type": "string", "enum": v["backgrounds"]},
            "narration": {"type": "string"},
            "lines": {"type": "array", "items": line, "minItems": 1, "maxItems": MAX_LINES_PER_SCENE},
        },
        "required": ["title", "background", "narration", "lines"],
    }
    character = {"type": "object", "properties": {"id": {"type": "string", "enum": v["characters"]}, "name": {"type": "string"}}, "required": ["id", "name"]}
    return {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "characters": {"type": "array", "items": character, "minItems": 1, "maxItems": MAX_CAST},
            "scenes": {"type": "array", "items": scene, "minItems": scene_count, "maxItems": scene_count},
        },
        "required": ["title", "characters", "scenes"],
    }


# ------------------------------------------------------------ validation ----

def _clean(value: Any) -> str | None:
    """Single-line text without control or formatting characters; None when not a string."""
    if not isinstance(value, str):
        return None
    value = "".join(" " if unicodedata.category(ch)[0] == "C" else ch for ch in value)
    return " ".join(value.split())


def _token(value: Any) -> str | None:
    """Ids are matched ignoring case and spacing ('Living Room' -> 'living-room'); nothing else is guessed."""
    text = _clean(value)
    return None if text is None else re.sub(r"[\s_]+", "-", text.lower())


def validate_story(raw: Any, scene_count: int) -> tuple[dict[str, Any] | None, list[str]]:
    """Return (story, []) when `raw` is a valid story plan, otherwise (None, problems).
    Problems are written so they can be sent back to the model as corrections."""
    v = _vocabulary()
    errors: list[str] = []

    def text_field(value: Any, where: str, limit: int, required: bool = True) -> str:
        text = _clean(value)
        if text is None:
            if required or value is not None:
                errors.append(f"{where} must be a string")
            return ""
        if required and not text:
            errors.append(f"{where} must not be empty")
        if len(text) > limit:
            errors.append(f"{where} is too long ({len(text)} characters, the limit is {limit})")
        return text

    def choice(value: Any, where: str, allowed: list[str], default: str | None = None) -> str:
        if value is None and default is not None:
            return default
        token = _token(value)
        if token not in allowed:
            errors.append(f"{where} is {json.dumps(value)[:60]} but must be one of: {', '.join(allowed)}")
            return allowed[0]
        return token

    if not isinstance(raw, dict):
        return None, ["the answer must be a JSON object with title, characters and scenes"]

    title = text_field(raw.get("title"), "title", MAX_TITLE)

    cast: list[dict[str, str]] = []
    characters = raw.get("characters")
    if not isinstance(characters, list) or not 1 <= len(characters) <= MAX_CAST:
        errors.append(f"characters must be a list of 1 to {MAX_CAST} characters")
    else:
        for i, c in enumerate(characters):
            if not isinstance(c, dict):
                errors.append(f"characters[{i}] must be an object with id and name")
                continue
            cid = choice(c.get("id"), f"characters[{i}].id", v["characters"])
            name = text_field(c.get("name"), f"characters[{i}].name", MAX_NAME)
            if any(x["id"] == cid for x in cast):
                errors.append(f"characters[{i}].id repeats \"{cid}\"; each character id may be used once")
                continue
            cast.append({"id": cid, "name": name})
    cast_ids = [c["id"] for c in cast]

    scenes_out: list[dict[str, Any]] = []
    scenes = raw.get("scenes")
    if not isinstance(scenes, list) or len(scenes) != scene_count:
        got = len(scenes) if isinstance(scenes, list) else "no"
        errors.append(f"scenes must be a list of exactly {scene_count} scenes (got {got})")
        scenes = scenes if isinstance(scenes, list) else []
    for i, s in enumerate(scenes[:MAX_SCENES]):
        where = f"scenes[{i}]"
        if not isinstance(s, dict):
            errors.append(f"{where} must be an object")
            continue
        scene_title = text_field(s.get("title"), f"{where}.title", MAX_SCENE_TITLE)
        background = choice(s.get("background"), f"{where}.background", v["backgrounds"])
        narration = text_field(s.get("narration"), f"{where}.narration", MAX_NARRATION, required=False)
        lines_out: list[dict[str, str]] = []
        lines = s.get("lines", [])
        if not isinstance(lines, list) or len(lines) > MAX_LINES_PER_SCENE:
            errors.append(f"{where}.lines must be a list of at most {MAX_LINES_PER_SCENE} lines")
            lines = []
        for j, line in enumerate(lines):
            lw = f"{where}.lines[{j}]"
            if not isinstance(line, dict):
                errors.append(f"{lw} must be an object with speaker and text")
                continue
            speaker = _token(line.get("speaker"))
            if speaker not in cast_ids:
                errors.append(f"{lw}.speaker is {json.dumps(line.get('speaker'))[:60]} but must be the id of a listed character: {', '.join(cast_ids) or 'none listed'}")
                speaker = ""
            lines_out.append({
                "speaker": speaker,
                "text": text_field(line.get("text"), f"{lw}.text", MAX_LINE),
                "emotion": choice(line.get("emotion"), f"{lw}.emotion", v["emotions"], default="neutral"),
                "action": choice(line.get("action"), f"{lw}.action", v["actions"], default="talking"),
            })
        if not narration and not lines_out:
            errors.append(f"{where} needs a narration or at least one line")
        if len({line["speaker"] for line in lines_out}) > MAX_SPEAKERS_PER_SCENE:
            errors.append(f"{where} has more than {MAX_SPEAKERS_PER_SCENE} different speakers")
        scenes_out.append({"title": scene_title, "background": background, "narration": narration, "lines": lines_out})

    if errors:
        return None, errors
    return {"title": title, "characters": cast, "scenes": scenes_out}, []


def parse_answer(text: str) -> tuple[Any, str | None]:
    """Extract the JSON object from a model answer. Tolerates reasoning blocks
    and code fences around it; anything else is an error."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None, "the answer did not contain a JSON object"
    try:
        return json.loads(text[start : end + 1]), None
    except ValueError as exc:
        return None, f"the answer was not valid JSON ({str(exc)[:80]}); it may have been cut off, so keep the texts short"


# ------------------------------------------------------------ generation ----

def _system_prompt(scene_count: int) -> str:
    v = _vocabulary()
    people = "; ".join(f"{c['id']} ({c['description'].rstrip('.')})" for c in catalog()["characters"])
    return (
        "You write very short cartoon stories for vertical social videos. Answer with one JSON object and nothing else.\n"
        f"- title: at most {MAX_TITLE} characters.\n"
        f"- characters: 1 to 3 characters. id must be one of the available characters, each id used once; name is a short first name.\n"
        f"  Available characters: {people}.\n"
        f"- scenes: exactly {scene_count} scenes that tell one story with a beginning, a problem and a happy or meaningful ending.\n"
        f"  - title: a few words.\n"
        f"  - background: one of {', '.join(v['backgrounds'])}.\n"
        f"  - narration: one short sentence a narrator says, or an empty string.\n"
        f"  - lines: 1 to 3 spoken lines. speaker is the id of a character from your characters list; text is one short spoken sentence "
        f"(at most 20 words, plain words only, no stage directions); emotion is one of {', '.join(v['emotions'])}; action is one of {', '.join(v['actions'])}.\n"
        "Write in simple English. Do not use emoji, markdown or quotation marks inside the texts."
    )


def _client() -> OllamaClient:
    cfg = settings_service.get_all()
    return OllamaClient(str(cfg["ollama_base_url"]), str(cfg["ollama_model"]), ctx().settings.ai_timeout_seconds)


def status() -> dict[str, Any]:
    provider = ctx().settings.ai_provider
    if provider != "ollama":
        return {"provider": provider, "baseUrl": "", "model": "", "reachable": False, "modelInstalled": False, "models": [], "detail": "AI_PROVIDER is not 'ollama'; stories come from the built-in templates."}
    return _client().status()


def _fallback(prompt: str, scene_count: int) -> dict[str, Any]:
    story, errors = validate_story(story_fallback.generate(prompt, scene_count, catalog()), scene_count)
    if story is None:  # a bug in the templates, not something the user can fix
        raise RuntimeError(f"The built-in story template is invalid: {errors[:3]}")
    return story


def generate_story(prompt: str, scene_count: int = 4, mode: str = "auto") -> dict[str, Any]:
    """Returns {story, source: 'ollama' | 'template', model, attempts, fallbackReason}."""
    started = time.monotonic()
    prompt = " ".join(prompt.split())
    attempts: list[dict[str, Any]] = []
    settings = ctx().settings

    def result(story: dict[str, Any], source: str, model: str | None, reason: str | None) -> dict[str, Any]:
        seconds = round(time.monotonic() - started, 2)
        log.info("story source=%s model=%s attempts=%d seconds=%.2f reason=%s", source, model, len(attempts), seconds, reason)
        return {"story": story, "source": source, "model": model, "attempts": attempts, "fallbackReason": reason, "seconds": seconds}

    if mode == "template" or settings.ai_provider != "ollama":
        return result(_fallback(prompt, scene_count), "template", None, None if mode == "template" else "AI_PROVIDER is not 'ollama'.")

    client = _client()
    schema = story_schema(scene_count)
    messages = [
        {"role": "system", "content": _system_prompt(scene_count)},
        {"role": "user", "content": f"Story idea: {prompt}\nNumber of scenes: {scene_count}"},
    ]
    reason = ""
    for n in range(1, settings.ai_max_attempts + 1):
        t0 = time.monotonic()
        try:
            answer = client.chat_json(messages, schema, seed=n)
        except LLMUnavailable as exc:
            attempts.append({"attempt": n, "ok": False, "errors": [str(exc)], "seconds": round(time.monotonic() - t0, 2)})
            reason = str(exc)
            break
        raw, problem = parse_answer(answer)
        story, errors = (None, [problem]) if problem else validate_story(raw, scene_count)
        attempts.append({"attempt": n, "ok": story is not None, "errors": errors[:MAX_ERRORS_REPORTED], "seconds": round(time.monotonic() - t0, 2)})
        if story is not None:
            return result(story, "ollama", client.model, None)
        reason = f"The model's story was not valid after {n} attempt{'s' if n > 1 else ''}."
        # Show the model its own answer and exactly what was wrong with it.
        messages = messages[:2] + [
            {"role": "assistant", "content": answer[:6000]},
            {"role": "user", "content": "That answer was rejected. Problems:\n" + "\n".join(f"- {e}" for e in errors[:MAX_ERRORS_REPORTED]) + "\nSend the complete corrected JSON object again, changing only what is needed."},
        ]
    return result(_fallback(prompt, scene_count), "template", client.model, reason)

from __future__ import annotations

import copy
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.providers.llm import LLMUnavailable, OllamaClient
from app.services import story_fallback, story_service
from app.services.catalog_service import catalog

from .test_api import API, data, error

GOOD = {
    "title": "The Brave Reader",
    "characters": [{"id": "schoolgirl", "name": "Mia"}, {"id": "teacher", "name": "Ms. Lee"}],
    "scenes": [
        {"title": "A hard book", "background": "classroom", "narration": "Mia was afraid to read aloud.", "lines": [{"speaker": "teacher", "text": "Mia, will you read for us?", "emotion": "happy", "action": "pointing"}, {"speaker": "schoolgirl", "text": "I am too scared.", "emotion": "sad", "action": "talking"}]},
        {"title": "Practice", "background": "bedroom", "narration": "", "lines": [{"speaker": "schoolgirl", "text": "One page every night.", "emotion": "thinking", "action": "thinking"}]},
        {"title": "The big day", "background": "classroom", "narration": "A week later she stood up.", "lines": [{"speaker": "schoolgirl", "text": "I can do it!", "emotion": "happy", "action": "jumping"}]},
    ],
}


class FakeModel:
    """Stands in for OllamaClient.chat_json: returns the queued answers in order."""

    def __init__(self, monkeypatch, answers):
        self.answers = list(answers)
        self.calls: list[dict] = []
        fake = self

        def chat_json(client, messages, schema, seed):
            fake.calls.append({"messages": copy.deepcopy(messages), "schema": schema, "seed": seed, "model": client.model})
            answer = fake.answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer if isinstance(answer, str) else json.dumps(answer)

        monkeypatch.setattr(OllamaClient, "chat_json", chat_json)


def post(client, **body):
    return client.post(f"{API}/ai/story", json={"prompt": "A shy girl learns to read aloud", "sceneCount": 3} | body)


# ------------------------------------------------------------ validation ----


def test_validation_accepts_a_good_story_and_normalises_only_spelling(client):
    story, errors = story_service.validate_story(copy.deepcopy(GOOD), 3)
    assert errors == [] and story == GOOD

    loose = copy.deepcopy(GOOD)
    loose["title"] = "  The\tBrave \n Reader​ "
    loose["scenes"][1]["background"] = "Living Room"
    loose["scenes"][1]["lines"][0] |= {"speaker": "SchoolGirl", "extra": 1}
    del loose["scenes"][1]["lines"][0]["emotion"], loose["scenes"][1]["lines"][0]["action"], loose["scenes"][1]["narration"]
    story, errors = story_service.validate_story(loose, 3)
    assert errors == []
    assert story["title"] == "The Brave Reader" and story["scenes"][1]["background"] == "living-room"
    assert story["scenes"][1]["lines"][0] == {"speaker": "schoolgirl", "text": "One page every night.", "emotion": "neutral", "action": "talking"}


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        (lambda s: s["scenes"][0].update(background="moon"), "scenes[0].background"),
        (lambda s: s["scenes"][0]["lines"][0].update(speaker="young-man"), "must be the id of a listed character"),
        (lambda s: s["scenes"][0]["lines"][0].update(speaker="Mia"), "scenes[0].lines[0].speaker"),
        (lambda s: s["scenes"][0]["lines"][0].update(emotion="joyful"), "scenes[0].lines[0].emotion"),
        (lambda s: s["scenes"][0]["lines"][0].update(action="sleeping"), "scenes[0].lines[0].action"),
        (lambda s: s["scenes"][0]["lines"][0].update(text="x" * 161), "too long"),
        (lambda s: s["scenes"][0]["lines"][0].update(text="   "), "must not be empty"),
        (lambda s: s["scenes"][0]["lines"][0].update(text=42), "must be a string"),
        (lambda s: s["scenes"][1].update(lines=[], narration=""), "needs a narration or at least one line"),
        (lambda s: s["scenes"][0].update(lines=[s["scenes"][0]["lines"][0]] * 5), "at most 4 lines"),
        (lambda s: s["scenes"].pop(), "exactly 3 scenes (got 2)"),
        (lambda s: s.update(scenes="none"), "exactly 3 scenes"),
        (lambda s: s["characters"].append({"id": "teacher", "name": "Twin"}), "each character id may be used once"),
        (lambda s: s["characters"].append({"id": "robot", "name": "Bo"}), "characters[2].id"),
        (lambda s: s.update(characters=[]), "characters must be a list of 1 to 4"),
        (lambda s: s.update(title=""), "title must not be empty"),
    ],
)
def test_validation_rejects_everything_else(client, change, expected):
    bad = copy.deepcopy(GOOD)
    change(bad)
    story, errors = story_service.validate_story(bad, 3)
    assert story is None and any(expected in e for e in errors), errors


def test_validation_survives_garbage(client):
    for junk in (None, [], "story", 7, {"scenes": [None, 3, {"lines": [None, "x", {"speaker": ["a"]}]}], "characters": [None, {"id": {}}]}):
        story, errors = story_service.validate_story(junk, 3)
        assert story is None and errors


def test_answers_are_parsed_out_of_fences_and_reasoning(client):
    assert story_service.parse_answer('<think>{"not": "this"}</think>\n```json\n{"a": 1}\n```') == ({"a": 1}, None)
    assert story_service.parse_answer("Sorry, I cannot.")[1].startswith("the answer did not contain")
    assert "not valid JSON" in story_service.parse_answer('{"title": "cut off')[1] or "did not contain" in story_service.parse_answer('{"title": "cut off')[1]
    assert "not valid JSON" in story_service.parse_answer('{"title": "x", }')[1]


def test_schema_only_offers_catalogue_ids(client):
    schema = story_service.story_schema(5)
    scene = schema["properties"]["scenes"]
    assert scene["minItems"] == scene["maxItems"] == 5
    line = scene["items"]["properties"]["lines"]["items"]["properties"]
    assert set(line["speaker"]["enum"]) == {c["id"] for c in catalog()["characters"]}
    assert set(scene["items"]["properties"]["background"]["enum"]) == {b["id"] for b in catalog()["backgrounds"]}
    assert set(line["action"]["enum"]) <= {a["id"] for a in catalog()["animations"]} and "sleeping" not in line["action"]["enum"]


# ------------------------------------------------------- retry / fallback ----


def test_valid_first_answer_is_used(client, monkeypatch):
    model = FakeModel(monkeypatch, [GOOD])
    out = data(post(client))
    assert out["source"] == "ollama" and out["model"] == "qwen3:0.6b" and out["fallbackReason"] is None
    assert out["story"] == GOOD
    assert [a["ok"] for a in out["attempts"]] == [True]
    call = model.calls[0]
    assert call["messages"][0]["role"] == "system" and "schoolgirl" in call["messages"][0]["content"] and "exactly 3 scenes" in call["messages"][0]["content"]
    assert "A shy girl learns to read aloud" in call["messages"][1]["content"]
    assert call["schema"]["properties"]["scenes"]["minItems"] == 3


def test_invalid_answers_are_sent_back_with_their_problems(client, monkeypatch):
    wrong = copy.deepcopy(GOOD)
    wrong["scenes"][0]["background"] = "moon base"
    wrong["scenes"][2]["lines"][0]["speaker"] = "office-worker"
    model = FakeModel(monkeypatch, ["I think the story should be about...", wrong, "```json\n" + json.dumps(GOOD) + "\n```"])
    out = data(post(client))
    assert out["source"] == "ollama" and out["story"] == GOOD
    assert [a["ok"] for a in out["attempts"]] == [False, False, True]
    assert "JSON object" in out["attempts"][0]["errors"][0]
    assert len(out["attempts"][1]["errors"]) == 2

    # Each retry carries the previous answer and what was wrong with it, not the whole history.
    second, third = model.calls[1]["messages"], model.calls[2]["messages"]
    assert [m["role"] for m in second] == [m["role"] for m in third] == ["system", "user", "assistant", "user"]
    assert second[2]["content"].startswith("I think") and "did not contain a JSON object" in second[3]["content"]
    assert "moon base" in third[2]["content"]
    assert "scenes[0].background" in third[3]["content"] and "scenes[2].lines[0].speaker" in third[3]["content"] and "classroom" in third[3]["content"]
    assert [c["seed"] for c in model.calls] == [1, 2, 3]


def test_template_takes_over_after_three_bad_answers(client, monkeypatch):
    bad = copy.deepcopy(GOOD)
    bad["scenes"] = bad["scenes"][:1]
    model = FakeModel(monkeypatch, [bad, "{", bad, GOOD])
    out = data(post(client))
    assert out["source"] == "template" and len(model.calls) == 3 and len(out["attempts"]) == 3
    assert out["fallbackReason"] == "The model's story was not valid after 3 attempts."
    assert story_service.validate_story(out["story"], 3) == (out["story"], [])


def test_unreachable_model_falls_back_without_retrying(client, monkeypatch):
    model = FakeModel(monkeypatch, [LLMUnavailable("Ollama is not reachable at http://127.0.0.1:9."), GOOD])
    out = data(post(client))
    assert out["source"] == "template" and len(model.calls) == 1
    assert "not reachable" in out["fallbackReason"] and out["attempts"][0]["ok"] is False


def test_real_client_against_a_closed_port(client):
    # No patching: the test settings point Ollama at a closed port.
    status = data(client.get(f"{API}/ai/status"))
    assert status["reachable"] is False and status["model"] == "qwen3:0.6b" and "not reachable" in status["detail"]
    out = data(post(client))
    assert out["source"] == "template" and "not reachable" in out["fallbackReason"]


def test_template_mode_never_calls_the_model(client, monkeypatch):
    model = FakeModel(monkeypatch, [GOOD])
    out = data(post(client, mode="template"))
    assert out["source"] == "template" and out["fallbackReason"] is None and out["attempts"] == [] and model.calls == []


def test_request_validation(client):
    error(post(client, prompt="   "), 422)
    error(post(client, prompt="x" * 1001), 422)
    error(post(client, sceneCount=1), 422)
    error(post(client, sceneCount=9), 422)
    error(post(client, mode="cloud"), 422)


# ------------------------------------------------------------- template ----


def test_template_is_deterministic_and_always_valid(client):
    prompts = [
        "A boy who wants to pass his exam", "make me a short video about a woman starting a business in the city", "friendship", "x",
        "Tell a story about a girl and her teacher in the library", "a man who gets sick and goes to hospital", "ក្មេងប្រុសម្នាក់", "THE END!!! ???",
        "a developer and a woman build an app " * 20,
    ]
    for prompt in prompts:
        for n in range(2, 9):
            story = story_fallback.generate(prompt, n, catalog())
            assert story == story_fallback.generate(prompt, n, catalog())
            checked, errors = story_service.validate_story(story, n)
            assert errors == [] and checked == story, (prompt, n, errors)
            assert len(story["scenes"]) == n
    assert story_fallback.generate(prompts[0], 4, catalog()) != story_fallback.generate(prompts[1], 4, catalog())


def test_template_follows_the_prompt(client):
    story = story_fallback.generate("Make a video about a boy who wants to pass his exam", 4, catalog())
    assert story["characters"][0]["id"] == "schoolboy" and story["title"] == "Boy Who Wants To Pass His"
    plain = story_fallback.generate("A boy who wants to pass his exam", 4, catalog())  # no lead-in: the article stays
    assert plain["scenes"][0]["narration"].startswith("A story about a boy who wants to pass his exam.") and plain["title"] == story["title"]
    assert story["scenes"][0]["background"] == "classroom" and story["scenes"][0]["narration"].startswith("A story about a boy who wants to pass his exam.")
    office = story_fallback.generate("a woman gets her first job", 6, catalog())
    assert office["characters"][0]["id"] == "young-woman" and len(office["characters"]) == 2 and office["scenes"][0]["background"] == "office"
    assert story_fallback.generate("two friends in a restaurant", 3, catalog())["scenes"][0]["background"] == "restaurant"
    # Animals named in the idea become the cast: the first one is the hero, the second the helper.
    race = story_fallback.generate("A slow turtle and a fast rabbit race in the park", 5, catalog())
    assert [c["id"] for c in race["characters"]] == ["turtle", "rabbit"] and race["scenes"][0]["background"] == "park"
    assert story_service.validate_story(race, 5) == (race, [])
    assert story_fallback.generate("a kitten who is afraid of the puppy next door", 6, catalog())["characters"][0]["id"] == "cat"
    jungle = story_fallback.generate("A little bird teaches a proud lion to sing", 5, catalog())
    assert [c["id"] for c in jungle["characters"]] == ["bird", "lion"] and story_service.validate_story(jungle, 5) == (jungle, [])
    assert story_fallback.generate("the monkey and the elephant", 5, catalog())["characters"][0]["id"] == "monkey"


# ------------------------------------------------ the HTTP client itself ----


@pytest.fixture()
def fake_ollama():
    """A local HTTP server that speaks just enough of Ollama's API."""
    state = {"requests": [], "answers": []}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, status, body):
            raw = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            self._send(200, {"models": [{"name": "qwen3:0.6b", "model": "qwen3:0.6b"}, {"name": "llama3.2:latest"}]})

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            state["requests"].append(body)
            status, answer = state["answers"].pop(0)
            self._send(status, answer)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    state["url"] = f"http://127.0.0.1:{server.server_address[1]}"
    yield state
    server.shutdown()
    server.server_close()


def test_ollama_client_over_http(fake_ollama):
    llm = OllamaClient(fake_ollama["url"] + "/", "qwen3:0.6b", timeout=5)
    assert llm.status() | {"models": None} == {"provider": "ollama", "baseUrl": fake_ollama["url"], "model": "qwen3:0.6b", "reachable": True, "modelInstalled": True, "models": None, "detail": ""}
    assert OllamaClient(fake_ollama["url"], "llama3.2").status()["modelInstalled"] is True
    missing = OllamaClient(fake_ollama["url"], "gemma3:1b").status()
    assert missing["reachable"] is True and missing["modelInstalled"] is False and "ollama pull gemma3:1b" in missing["detail"]

    fake_ollama["answers"] = [(200, {"message": {"role": "assistant", "content": '{"a": 1}'}, "done": True, "done_reason": "stop"})]
    assert llm.chat_json([{"role": "user", "content": "hi"}], {"type": "object"}, seed=7) == '{"a": 1}'
    sent = fake_ollama["requests"][0]
    assert sent["model"] == "qwen3:0.6b" and sent["stream"] is False and sent["format"] == {"type": "object"} and sent["think"] is False and sent["options"]["seed"] == 7

    # A model without a thinking mode: the request is repeated without the field.
    fake_ollama["answers"] = [(400, {"error": '"gemma3:1b" does not support thinking'}), (200, {"message": {"content": "{}"}})]
    assert llm.chat_json([], {}, seed=1) == "{}"
    assert "think" not in fake_ollama["requests"][-1]

    for status, body in [(404, {"error": "model 'qwen3:0.6b' not found"}), (500, {"error": "out of memory"}), (200, {"done": True}), (200, {"message": {"content": None}})]:
        fake_ollama["answers"] = [(status, body)]
        with pytest.raises(LLMUnavailable):
            llm.chat_json([], {}, seed=1)


def test_story_endpoint_end_to_end_over_http(client, fake_ollama):
    data(client.put(f"{API}/settings", json={"ollama_base_url": fake_ollama["url"]}))
    assert data(client.get(f"{API}/ai/status"))["modelInstalled"] is True
    broken = copy.deepcopy(GOOD)
    broken["scenes"][1]["background"] = "garden"
    fake_ollama["answers"] = [(200, {"message": {"content": json.dumps(broken)}}), (200, {"message": {"content": json.dumps(GOOD)}})]
    out = data(post(client))
    assert out["source"] == "ollama" and out["story"] == GOOD and [a["ok"] for a in out["attempts"]] == [False, True]
    assert "scenes[1].background" in fake_ollama["requests"][1]["messages"][3]["content"]

"""Local LLM access through Ollama's HTTP API. Nothing here talks to a cloud
service: the base URL comes from the settings and defaults to localhost."""
from __future__ import annotations

from typing import Any

import httpx


class LLMUnavailable(Exception):
    """The model cannot be used at all (server down, model missing, timeout).
    Retrying the same request would not help."""


class OllamaClient:
    id = "ollama"

    def __init__(self, base_url: str, model: str, timeout: float = 120.0):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout = timeout

    def status(self) -> dict[str, Any]:
        """Is the server reachable and is the configured model pulled?"""
        out: dict[str, Any] = {"provider": self.id, "baseUrl": self.base_url, "model": self.model, "reachable": False, "modelInstalled": False, "models": [], "detail": ""}
        try:
            r = httpx.get(f"{self.base_url}/api/tags", timeout=1.5)
            r.raise_for_status()
            models = [str(m.get("name") or m.get("model") or "") for m in r.json().get("models", [])]
        except (httpx.HTTPError, ValueError, AttributeError):
            out["detail"] = f"Ollama is not reachable at {self.base_url}."
            return out
        models = [m for m in models if m]
        wanted = self.model if ":" in self.model else f"{self.model}:latest"
        installed = wanted in models or self.model in models
        out.update(reachable=True, modelInstalled=installed, models=models[:50])
        out["detail"] = "" if installed else f"The model '{self.model}' is not pulled yet. Run: ollama pull {self.model}"
        return out

    def chat_json(self, messages: list[dict[str, str]], schema: dict[str, Any], seed: int) -> str:
        """One non-streaming chat turn whose answer is constrained to `schema`.
        Returns the raw text of the answer."""
        body: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "format": schema,
            "think": False,  # reasoning models would spend the token budget thinking
            "options": {"temperature": 0.7, "seed": seed, "num_predict": 1500, "num_ctx": 4096},
        }
        r = self._post(body)
        if r.status_code == 400 and "think" in r.text.lower():
            # Models without a thinking mode may refuse the field outright.
            body.pop("think")
            r = self._post(body)
        if r.status_code == 404 or (r.status_code >= 400 and "not found" in r.text.lower()):
            raise LLMUnavailable(f"The model '{self.model}' is not pulled. Run: ollama pull {self.model}")
        if r.status_code >= 400:
            raise LLMUnavailable(f"Ollama answered with HTTP {r.status_code}: {r.text[:160]}")
        try:
            data = r.json()
            content = data["message"]["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise LLMUnavailable("Ollama returned an answer in an unexpected format.") from exc
        if not isinstance(content, str):
            raise LLMUnavailable("Ollama returned an answer in an unexpected format.")
        return content

    def _post(self, body: dict[str, Any]) -> httpx.Response:
        try:
            return httpx.post(f"{self.base_url}/api/chat", json=body, timeout=httpx.Timeout(self.timeout, connect=3.0))
        except httpx.TimeoutException as exc:
            raise LLMUnavailable(f"The model did not answer within {int(self.timeout)} seconds.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailable(f"Ollama is not reachable at {self.base_url}.") from exc

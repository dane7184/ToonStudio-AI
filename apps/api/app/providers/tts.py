"""Text-to-speech providers. Add an engine by subclassing TTSProvider and
registering it in `get_tts_provider`."""
from __future__ import annotations

import json
import math
import struct
import threading
import wave
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from pathlib import Path

from ..core.errors import AppError, bad_request

# Piper voice datasets with a known speaker gender (used only for sensible defaults).
KNOWN_GENDERS = {
    "amy": "female", "lessac": "female", "kristin": "female", "hfc_female": "female", "ljspeech": "female", "alba": "female", "jenny_dioco": "female", "cori": "female",
    "ryan": "male", "joe": "male", "john": "male", "bryce": "male", "danny": "male", "hfc_male": "male", "kusal": "male", "norman": "male", "alan": "male", "northern_english_male": "male",
}


@dataclass
class VoiceInfo:
    id: str
    name: str
    language: str
    gender: str
    quality: str
    provider: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


class TTSProvider(ABC):
    id: str

    @abstractmethod
    def list_voices(self) -> list[VoiceInfo]: ...

    @abstractmethod
    def synthesize(self, text: str, voice_id: str, speed: float, out_path: Path) -> None:
        """Write a WAV file with `text` spoken by `voice_id`."""


class PiperProvider(TTSProvider):
    """Offline neural TTS on the CPU. Keeps at most one voice model in memory."""

    id = "piper"

    def __init__(self, voices_dir: Path):
        self.voices_dir = voices_dir
        self._lock = threading.Lock()
        self._loaded: tuple[str, object] | None = None

    def list_voices(self) -> list[VoiceInfo]:
        voices: list[VoiceInfo] = []
        for model in sorted(self.voices_dir.glob("*.onnx")):
            config = model.with_suffix(".onnx.json")
            if not config.is_file():
                continue
            try:
                meta = json.loads(config.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            dataset = str(meta.get("dataset") or model.stem.split("-")[1] if "-" in model.stem else model.stem)
            lang = meta.get("language") or {}
            code = str(lang.get("code") or model.stem.split("-")[0])
            quality = str((meta.get("audio") or {}).get("quality") or "")
            label = f"{dataset.replace('_', ' ').title()} ({lang.get('name_english') or code}{', ' + quality if quality else ''})"
            voices.append(VoiceInfo(id=model.stem, name=label, language=code, gender=KNOWN_GENDERS.get(dataset.lower(), "unknown"), quality=quality, provider=self.id))
        return voices

    def synthesize(self, text: str, voice_id: str, speed: float, out_path: Path) -> None:
        model = self.voices_dir / f"{voice_id}.onnx"
        if not model.is_file() or model.parent.resolve() != self.voices_dir.resolve():
            raise bad_request(f"Voice '{voice_id}' is not installed.", "unknown_voice")
        try:
            from piper import PiperVoice, SynthesisConfig
        except ImportError as exc:
            raise AppError(503, "tts_unavailable", "Piper is not installed. Run scripts/setup to install it.") from exc
        with self._lock:
            if self._loaded is None or self._loaded[0] != voice_id:
                self._loaded = None  # drop the previous model before loading another
                self._loaded = (voice_id, PiperVoice.load(str(model)))
            voice = self._loaded[1]
            with wave.open(str(out_path), "wb") as wav:
                voice.synthesize_wav(text, wav, syn_config=SynthesisConfig(length_scale=1.0 / speed))  # type: ignore[attr-defined]


class MockTTSProvider(TTSProvider):
    """Development stand-in: speech-shaped beeps, one burst per word. No models needed."""

    id = "mock"

    def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo("mock-female", "Mock voice (high)", "en_US", "female", "test", self.id),
            VoiceInfo("mock-male", "Mock voice (low)", "en_US", "male", "test", self.id),
        ]

    def synthesize(self, text: str, voice_id: str, speed: float, out_path: Path) -> None:
        if voice_id not in ("mock-female", "mock-male"):
            raise bad_request(f"Voice '{voice_id}' is not installed.", "unknown_voice")
        rate = 22050
        pitch = 220.0 if voice_id == "mock-female" else 130.0
        samples: list[int] = []
        for word in text.split() or ["."]:
            length = int(rate * min(0.6, 0.09 + 0.055 * len(word)) / speed)
            for i in range(length):
                env = math.sin(math.pi * i / length)
                samples.append(int(9000 * env * math.sin(2 * math.pi * pitch * i / rate)))
            samples.extend([0] * int(rate * 0.07 / speed))
        with wave.open(str(out_path), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(rate)
            wav.writeframes(struct.pack(f"<{len(samples)}h", *samples))


_providers: dict[str, TTSProvider] = {}


def get_tts_provider(name: str, voices_dir: Path) -> TTSProvider:
    key = f"{name}|{voices_dir}"
    if key not in _providers:
        if name == "piper":
            _providers[key] = PiperProvider(voices_dir)
        elif name == "mock":
            _providers[key] = MockTTSProvider()
        else:
            raise AppError(500, "unknown_tts_provider", f"Unknown TTS provider '{name}'. Use 'piper' or 'mock'.")
    return _providers[key]
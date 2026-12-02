from __future__ import annotations

from typing import Protocol

from ..config import settings
from ..voices import VALID_VOICE_IDS
from .groq_client import get_groq_client


class TTSProvider(Protocol):
    async def synthesize(self, text: str, voice: str) -> bytes: ...


class GroqOrpheusProvider:
    """
    Groq Canopy Labs Orpheus V1 English TTS provider.
    API limit: <= 200 characters per call, WAV output.
    """

    async def synthesize(self, text: str, voice: str = "troy") -> bytes:
        clean_text = text.strip()
        if not clean_text:
            return b""
        # Guardrail against the 200-char API ceiling
        if len(clean_text) > 195:
            clean_text = clean_text[:195].rsplit(" ", 1)[0].strip() or clean_text[:195]

        safe_voice = voice if voice in VALID_VOICE_IDS else "troy"
        client = get_groq_client()
        response = await client.audio.speech.create(
            model=settings.TTS_MODEL,
            voice=safe_voice,
            input=clean_text,
            response_format="wav",
        )
        return await response.read()


_tts_provider: TTSProvider | None = None


def get_tts_provider() -> TTSProvider:
    global _tts_provider
    if _tts_provider is None:
        _tts_provider = GroqOrpheusProvider()
    return _tts_provider

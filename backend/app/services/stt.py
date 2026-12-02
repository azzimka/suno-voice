from __future__ import annotations

from ..config import settings
from .groq_client import get_groq_client

# Common Whisper hallucinations on near-silent clips
_SILENCE_ARTIFACTS = {
    "",
    ".",
    "..",
    "...",
    "thank you.",
    "thank you",
    "thanks.",
    "thanks for watching.",
    "thanks for watching!",
    "you",
    "bye.",
    "bye",
    "subtitles by the amara.org community",
}


async def transcribe_audio(
    audio_bytes: bytes,
    filename: str = "speech.webm",
) -> str:
    if not audio_bytes or len(audio_bytes) < 600:
        return ""

    client = get_groq_client()
    result = await client.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model=settings.STT_MODEL,
        language="en",
        temperature=0.0,
        response_format="json",
    )
    text = (getattr(result, "text", "") or "").strip()
    if text.lower().strip() in _SILENCE_ARTIFACTS:
        return ""
    return text

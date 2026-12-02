from __future__ import annotations

import io
import struct
import wave

from ..config import settings
from .groq_client import get_groq_client

MAX_AUDIO_BYTES = 1024 * 1024


def has_audible_samples(audio: bytes) -> bool:
    """Reject quiet PCM input before paying for a transcription."""
    try:
        with wave.open(io.BytesIO(audio), "rb") as wav:
            if wav.getsampwidth() != 2:
                return True
            samples = wav.readframes(wav.getnframes())
    except (wave.Error, EOFError, ValueError) as exc:
        raise ValueError("Invalid WAV recording.") from exc

    if len(samples) % 2:
        raise ValueError("Invalid WAV recording.")
    frame_samples = max(1, len(samples) // 2)
    energy = sum(sample * sample for (sample,) in struct.iter_unpack("<h", samples))
    return energy >= frame_samples * 64**2


async def transcribe_audio(
    audio_bytes: bytes,
    filename: str = "speech.webm",
) -> str:
    if not audio_bytes or len(audio_bytes) < 600:
        return ""
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise ValueError("Recording is too large.")
    if audio_bytes.startswith(b"RIFF") and not has_audible_samples(audio_bytes):
        return ""

    client = get_groq_client()
    result = await client.audio.transcriptions.create(
        file=("speech.wav" if audio_bytes.startswith(b"RIFF") else filename, audio_bytes),
        model=settings.STT_MODEL,
        language="en",
        temperature=0.0,
        response_format="json",
    )
    return (getattr(result, "text", "") or "").strip()

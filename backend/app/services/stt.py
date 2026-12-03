from __future__ import annotations

import io
import re
import struct
import wave
from typing import Any

from ..config import settings
from .groq_client import get_groq_client

MAX_AUDIO_BYTES = 1024 * 1024
MIN_PCM_RMS = 260  # ~ -42 dBFS: blocks silent clips and faint distant-room chatter
MIN_PCM_PEAK = 420
MIN_DURATION_SEC = 0.14

# Known Whisper training-set subtitle/caption hallucinations that humans don't speak
_ARTIFACT_PATTERNS = (
    re.compile(r"^\s*\[.*\]\s*$"),
    re.compile(r"^\s*\(.*\)\s*$"),
    re.compile(r"^\s*[♪♫.\-_,!?\s]+\s*$"),
    re.compile(r"subtitles?\s+by\b", re.IGNORECASE),
    re.compile(r"\bamara\.org\b", re.IGNORECASE),
    re.compile(r"\bthanks?\s+for\s+watching\b", re.IGNORECASE),
    re.compile(r"\bplease\s+subscribe\b", re.IGNORECASE),
    re.compile(r"\bmbc\b", re.IGNORECASE),
)


def has_audible_samples(audio: bytes) -> bool:
    """Reject silent, near-silent, or ultra-short PCM input before calling Whisper."""
    try:
        with wave.open(io.BytesIO(audio), "rb") as wav:
            if wav.getsampwidth() != 2:
                return True
            sample_rate = max(1, wav.getframerate())
            nframes = wav.getnframes()
            if (nframes / sample_rate) < MIN_DURATION_SEC:
                return False
            samples = wav.readframes(nframes)
    except (wave.Error, EOFError, ValueError) as exc:
        raise ValueError("Invalid WAV recording.") from exc

    if len(samples) % 2:
        raise ValueError("Invalid WAV recording.")
    frame_samples = max(1, len(samples) // 2)
    energy = 0
    peak = 0
    for (sample,) in struct.iter_unpack("<h", samples):
        energy += sample * sample
        abs_s = -sample if sample < 0 else sample
        if abs_s > peak:
            peak = abs_s
    return peak >= MIN_PCM_PEAK and energy >= frame_samples * (MIN_PCM_RMS**2)


def _is_whisper_artifact(text: str) -> bool:
    clean = text.strip()
    if not clean:
        return True
    return any(pattern.search(clean) for pattern in _ARTIFACT_PATTERNS)


def _seg_get(seg: Any, key: str, default: Any = None) -> Any:
    if isinstance(seg, dict):
        return seg.get(key, default)
    return getattr(seg, key, default)


def extract_clean_transcript(result: Any) -> str:
    """
    Filters Whisper verbose_json segments using no_speech_prob, avg_logprob,
    compression_ratio, and subtitle-artifact rules so silence/rustling/distant
    muffled voices never produce hallucinated turns.
    """
    segments = getattr(result, "segments", None)
    if segments:
        kept: list[str] = []
        for seg in segments:
            seg_text = str(_seg_get(seg, "text", "") or "").strip()
            if not seg_text or _is_whisper_artifact(seg_text):
                continue

            no_speech = float(_seg_get(seg, "no_speech_prob", 0.0) or 0.0)
            avg_logprob = float(_seg_get(seg, "avg_logprob", 0.0) or 0.0)
            compression = float(_seg_get(seg, "compression_ratio", 1.0) or 1.0)

            if no_speech >= 0.65:
                continue
            if no_speech >= 0.45 and avg_logprob <= -0.75:
                continue
            if avg_logprob <= -1.10:
                continue
            if compression >= 2.4:
                continue

            kept.append(seg_text)
        return " ".join(kept).strip()

    text = str(getattr(result, "text", "") or "").strip()
    return "" if _is_whisper_artifact(text) else text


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
        response_format="verbose_json",
    )
    return extract_clean_transcript(result)

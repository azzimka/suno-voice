from __future__ import annotations

import re

# Strip markdown artifacts that hurt TTS cadence and clean Apple subtitles
_MD_CODE_BLOCK = re.compile(r"```[\s\S]*?```")
_MD_INLINE_CODE = re.compile(r"`([^`]*)`")
_MD_BOLD_ITALIC = re.compile(r"(\*\*|__|\*|_)")
_MD_HEADERS = re.compile(r"(?m)^\s{0,3}#{1,6}\s+")
_MD_BULLETS = re.compile(r"(?m)^\s*[-*•]\s+")
_MULTI_SPACE = re.compile(r"\s+")

# Natural sentence endings (avoid splitting common abbreviations like Mr., Dr., e.g.)
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")
_CLAUSE_BREAKS = re.compile(r"[,;:\u2014\u2013—–]\s+")


def sanitize_for_speech(text: str) -> str:
    """Clean markdown formatting into natural spoken English while preserving clarity."""
    cleaned = _MD_CODE_BLOCK.sub("", text)
    cleaned = _MD_INLINE_CODE.sub(r"\1", cleaned)
    cleaned = _MD_HEADERS.sub("", cleaned)
    cleaned = _MD_BULLETS.sub("", cleaned)
    cleaned = _MD_BOLD_ITALIC.sub("", cleaned)
    cleaned = _MULTI_SPACE.sub(" ", cleaned)
    return cleaned.strip()


def split_long_piece(text: str, max_chars: int = 180) -> list[str]:
    """Guarantee every emitted TTS chunk is strictly <= max_chars."""
    text = sanitize_for_speech(text)
    if not text:
        return []
    if len(text) <= max_chars:
        return [text]

    chunks: list[str] = []
    remaining = text
    while len(remaining) > max_chars:
        window = remaining[:max_chars]
        # 1. Prefer sentence ending inside window (after 40% mark)
        cut = -1
        for m in re.finditer(r"[.!?](?:\s|$)", window):
            if m.end() >= max_chars * 0.35:
                cut = m.end()
        # 2. Otherwise prefer clause boundary (, ; : —)
        if cut == -1:
            for m in re.finditer(r"[,;:\u2014\u2013—–]\s+", window):
                if m.end() >= max_chars * 0.35:
                    cut = m.end()
        # 3. Otherwise break cleanly on last whitespace
        if cut == -1:
            space_idx = window.rfind(" ")
            cut = space_idx + 1 if space_idx > 0 else max_chars

        piece = remaining[:cut].strip()
        if piece:
            chunks.append(piece)
        remaining = remaining[cut:].strip()

    if remaining:
        chunks.append(remaining)
    return chunks


class SpeechChunker:
    """
    Incremental streaming chunker for Groq Orpheus TTS (hard limit 200 chars).
    Targets fast Time-To-First-Audio by emitting the first completed sentence
    immediately (>= 16 chars) while keeping every emitted chunk strictly <= max_chars.
    """

    def __init__(self, max_chars: int = 180, min_first_chunk: int = 16) -> None:
        self.max_chars = min(max_chars, 190)
        self.min_first_chunk = min_first_chunk
        self._buffer = ""
        self._emitted_any = False

    def feed(self, token: str) -> list[str]:
        if not token:
            return []
        self._buffer += token
        out: list[str] = []

        # Clean streaming buffer gently only when emitting
        while True:
            # Check for sentence boundary with trailing whitespace or newline
            match = re.search(r"([.!?])(?:\s+|\n+)", self._buffer)
            if match:
                end_idx = match.end()
                candidate = self._buffer[:end_idx]
                clean = sanitize_for_speech(candidate)
                # Avoid splitting tiny fragments like "Dr. " or "U.S. "
                if clean and (
                    len(clean) >= (self.min_first_chunk if not self._emitted_any else 28)
                    or len(clean) >= self.max_chars // 2
                ):
                    parts = split_long_piece(clean, self.max_chars)
                    out.extend(parts)
                    if parts:
                        self._emitted_any = True
                    self._buffer = self._buffer[end_idx:]
                    continue

            # If buffer is getting close to max_chars without a sentence break, split cleanly
            clean_buf = sanitize_for_speech(self._buffer)
            if len(clean_buf) >= self.max_chars:
                parts = split_long_piece(clean_buf, self.max_chars)
                if len(parts) > 1:
                    out.extend(parts[:-1])
                    self._emitted_any = True
                    self._buffer = parts[-1]
                    continue
                else:
                    out.extend(parts)
                    self._emitted_any = True
                    self._buffer = ""
                    break
            break

        return out

    def flush(self) -> list[str]:
        clean = sanitize_for_speech(self._buffer)
        self._buffer = ""
        if not clean:
            return []
        parts = split_long_piece(clean, self.max_chars)
        if parts:
            self._emitted_any = True
        return parts

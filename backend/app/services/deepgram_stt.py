from __future__ import annotations

import asyncio
import json
import logging
import re
import ssl
import time
from typing import Any, Awaitable, Callable
from urllib.parse import urlencode

import certifi
import websockets
from websockets.asyncio.client import ClientConnection
from websockets.exceptions import ConnectionClosed

from ..config import settings

logger = logging.getLogger(__name__)

DEEPGRAM_WS_ENDPOINT = "wss://api.deepgram.com/v1/listen"
_SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())


def _clean_keyterms(keyterms: list[str] | None) -> list[str]:
    """Normalize persona keyterms to safe, concise alphanumeric phrases."""
    if not keyterms:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in keyterms:
        phrase = re.sub(r"[^A-Za-z0-9 ]+", " ", str(raw or ""))
        phrase = " ".join(phrase.split())
        if 2 <= len(phrase) <= 40:
            lowered = phrase.lower()
            if lowered not in seen:
                seen.add(lowered)
                cleaned.append(phrase)
        if len(cleaned) >= 3:
            break
    return cleaned


def build_deepgram_listen_url(keyterms: list[str] | None = None) -> str:
    """Build the Deepgram Nova-3 live streaming WebSocket URL."""
    params: list[tuple[str, str]] = [
        ("model", settings.DEEPGRAM_STT_MODEL),
        ("language", "en"),
        ("encoding", "linear16"),
        ("sample_rate", "16000"),
        ("channels", "1"),
        ("interim_results", "true"),
        ("punctuate", "true"),
        ("smart_format", "true"),
        ("endpointing", "450"),
        ("utterance_end_ms", "1100"),
        ("vad_events", "true"),
    ]
    for term in _clean_keyterms(keyterms):
        params.append(("keyterm", term))
    return f"{DEEPGRAM_WS_ENDPOINT}?{urlencode(params, doseq=True)}"


class DeepgramLiveSession:
    """
    Persistent per-turn/session WebSocket bridge to Deepgram Nova-3 live STT.
    Keeps committed finals 1:1 with what the user sees on screen and triggers
    the downstream LLM/TTS turn on speech_final or UtteranceEnd without a second STT pass.
    """

    def __init__(
        self,
        on_transcript: Callable[[str, str], Awaitable[None]],
        on_utterance_final: Callable[[str], Awaitable[None]],
        on_error: Callable[[str], Awaitable[None]] | None = None,
        keyterms: list[str] | None = None,
    ) -> None:
        self._on_transcript = on_transcript
        self._on_utterance_final = on_utterance_final
        self._on_error = on_error
        self._keyterms = _clean_keyterms(keyterms)

        self._ws: ClientConnection | None = None
        self._send_lock = asyncio.Lock()
        self._reader_task: asyncio.Task[None] | None = None
        self._keepalive_task: asyncio.Task[None] | None = None
        self._flush_timer_task: asyncio.Task[None] | None = None
        self._closed = False
        self._last_audio_ts = time.monotonic()

        self._committed_parts: list[str] = []
        self._interim: str = ""
        self._last_emitted: tuple[str, str] | None = None

    @property
    def is_connected(self) -> bool:
        return not self._closed and self._ws is not None

    async def start(self) -> None:
        if self._ws is not None:
            return
        if not settings.DEEPGRAM_API_KEY:
            raise RuntimeError("DEEPGRAM_API_KEY is not configured.")

        self._closed = False
        url = build_deepgram_listen_url(self._keyterms)
        self._ws = await websockets.connect(
            url,
            additional_headers={"Authorization": f"Token {settings.DEEPGRAM_API_KEY}"},
            ssl=_SSL_CONTEXT,
            proxy=None,
            open_timeout=8,
            ping_interval=20,
            ping_timeout=20,
        )
        self._last_audio_ts = time.monotonic()
        self._reader_task = asyncio.create_task(self._reader_loop())
        self._keepalive_task = asyncio.create_task(self._keepalive_loop())

    async def _send_frame(self, payload: bytes | str) -> bool:
        ws = self._ws
        if self._closed or ws is None:
            return False
        try:
            async with self._send_lock:
                if self._closed or self._ws is not ws:
                    return False
                await ws.send(payload)
            return True
        except ConnectionClosed:
            self._ws = None
            return False
        except Exception as exc:
            logger.warning("Deepgram send failed: %s", exc)
            return False

    async def send_audio(self, pcm_bytes: bytes) -> bool:
        if not pcm_bytes:
            return False
        self._last_audio_ts = time.monotonic()
        return await self._send_frame(pcm_bytes)

    def _cancel_flush_timer(self) -> None:
        task = self._flush_timer_task
        self._flush_timer_task = None
        if task and task is not asyncio.current_task() and not task.done():
            task.cancel()

    def _schedule_flush(self, delay: float) -> None:
        self._cancel_flush_timer()
        if self._closed:
            return

        async def _delayed() -> None:
            try:
                await asyncio.sleep(delay)
                if self._closed:
                    return
                if self._committed_parts or self._interim:
                    final_text = " ".join(
                        part for part in [*self._committed_parts, self._interim] if part
                    ).strip()
                    await self._flush_utterance(final_text)
            except asyncio.CancelledError:
                return

        self._flush_timer_task = asyncio.create_task(_delayed())

    async def finalize(self) -> None:
        await self._send_frame(json.dumps({"type": "Finalize"}))
        if self._committed_parts or self._interim:
            # Failsafe: if Deepgram already flushed or sends an empty finalize ack,
            # never leave the user stuck in "Listening".
            self._schedule_flush(0.4)

    def reset_utterance(self) -> None:
        self._cancel_flush_timer()
        self._committed_parts.clear()
        self._interim = ""
        self._last_emitted = None

    async def _flush_utterance(self, final_text: str) -> None:
        clean = final_text.strip()
        self.reset_utterance()
        if clean:
            await self._on_utterance_final(clean)

    async def handle_event(self, data: dict[str, Any]) -> None:
        """Process a single decoded JSON event from Deepgram."""
        event_type = data.get("type")
        if event_type == "Results":
            channel = data.get("channel") or {}
            alternatives = channel.get("alternatives") or []
            transcript = ""
            if alternatives and isinstance(alternatives[0], dict):
                transcript = str(alternatives[0].get("transcript") or "").strip()

            is_final = bool(data.get("is_final"))
            speech_final = bool(data.get("speech_final"))
            from_finalize = bool(data.get("from_finalize"))

            if is_final:
                if transcript:
                    self._committed_parts.append(transcript)
                self._interim = ""
            else:
                self._interim = transcript
                if transcript:
                    self._cancel_flush_timer()

            committed_str = " ".join(self._committed_parts).strip()
            pair = (committed_str, self._interim)
            if pair != self._last_emitted and (committed_str or self._interim):
                self._last_emitted = pair
                await self._on_transcript(committed_str, self._interim)

            if (speech_final or from_finalize) and committed_str:
                await self._flush_utterance(committed_str)
            elif is_final and committed_str and not self._interim:
                # Watchdog: if Deepgram committed text without speech_final and no more
                # words arrive within 1.25s, hand off automatically to the LLM.
                self._schedule_flush(1.25)

        elif event_type == "UtteranceEnd":
            if self._committed_parts or self._interim:
                final_text = " ".join(
                    part for part in [*self._committed_parts, self._interim] if part
                ).strip()
                await self._flush_utterance(final_text)

        elif event_type == "Error":
            msg = str(data.get("description") or data.get("message") or "Deepgram STT error")
            logger.warning("Deepgram stream error event: %s", msg)
            if self._on_error:
                await self._on_error(msg)

    async def _keepalive_loop(self) -> None:
        try:
            while not self._closed and self._ws is not None:
                await asyncio.sleep(4.0)
                if self._closed or self._ws is None:
                    break
                if (time.monotonic() - self._last_audio_ts) >= 3.5:
                    ok = await self._send_frame(json.dumps({"type": "KeepAlive"}))
                    if not ok:
                        break
        except asyncio.CancelledError:
            raise

    async def _reader_loop(self) -> None:
        ws = self._ws
        if ws is None:
            return
        try:
            async for raw in ws:
                if self._closed:
                    break
                if not isinstance(raw, str):
                    continue
                try:
                    data = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if isinstance(data, dict):
                    await self.handle_event(data)
        except asyncio.CancelledError:
            raise
        except ConnectionClosed as exc:
            if not self._closed:
                logger.warning("Deepgram stream closed unexpectedly: %s", exc)
                if self._on_error and exc.code not in (1000, 1001):
                    await self._on_error("Live speech recognition reconnecting...")
        except Exception as exc:
            if not self._closed:
                logger.exception("Deepgram reader failed: %s", exc)
                if self._on_error:
                    await self._on_error("Live speech recognition error.")
        finally:
            if self._ws is ws:
                self._ws = None

    async def close(self) -> None:
        self._closed = True
        self._cancel_flush_timer()
        ws = self._ws
        self._ws = None

        current_task = asyncio.current_task()
        for task in (self._keepalive_task, self._reader_task):
            if task and task is not current_task and not task.done():
                task.cancel()
        for task in (self._keepalive_task, self._reader_task):
            if task and task is not current_task:
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
        self._keepalive_task = None
        self._reader_task = None

        if ws is not None:
            try:
                await ws.send(json.dumps({"type": "CloseStream"}))
            except Exception:
                pass
            try:
                await ws.close()
            except Exception:
                pass

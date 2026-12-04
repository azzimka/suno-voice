from __future__ import annotations

import asyncio
import json
import logging
import struct
import uuid
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..auth import verify_ws_user_id
from ..config import settings
from ..database import db
from ..services.chunker import SpeechChunker
from ..services.deepgram_stt import DeepgramLiveSession
from ..services.llm import stream_llm_reply
from ..services.memory import update_chat_memories_background
from ..services.stt import MAX_AUDIO_BYTES, transcribe_audio
from ..services.tts import get_tts_provider

logger = logging.getLogger(__name__)
router = APIRouter()
INPUT_AUDIO_MAGIC = b"SONA"
INPUT_AUDIO_HEADER = len(INPUT_AUDIO_MAGIC) + 36
STREAM_AUDIO_MAGIC = b"SPCM"


def read_turn_id(value: object) -> str | None:
    if not isinstance(value, str) or len(value) != 36:
        return None
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return None


def pack_audio_frame(meta: dict[str, Any], wav_bytes: bytes) -> bytes:
    """
    Zero-bloat binary frame:
    [4-byte big-endian uint32 meta_len][UTF-8 JSON meta][raw WAV bytes]
    """
    meta_bytes = json.dumps(meta, ensure_ascii=False).encode("utf-8")
    return struct.pack(">I", len(meta_bytes)) + meta_bytes + wav_bytes


@router.websocket("/ws/chat/{chat_id}")
async def voice_chat_ws(websocket: WebSocket, chat_id: str):
    user_id = await verify_ws_user_id(websocket)
    if not user_id:
        await websocket.close(code=4401, reason="Unauthorized")
        return

    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        await websocket.close(code=4404, reason="Chat not found")
        return

    await websocket.accept()
    send_lock = asyncio.Lock()
    dg_lock = asyncio.Lock()
    dg_session: DeepgramLiveSession | None = None
    stream_turn_id: str | None = None
    active_task: asyncio.Task[None] | None = None
    active_turn_id: str | None = None
    background_tasks: set[asyncio.Task[Any]] = set()

    async def safe_send_json(payload: dict[str, Any]) -> None:
        async with send_lock:
            await websocket.send_json(payload)

    async def safe_send_bytes(data: bytes) -> None:
        async with send_lock:
            await websocket.send_bytes(data)

    async def cancel_active_turn() -> None:
        nonlocal active_task, active_turn_id
        if active_task and not active_task.done():
            active_task.cancel()
            try:
                await active_task
            except (asyncio.CancelledError, Exception):
                pass
        active_task = None
        active_turn_id = None

    async def run_turn(
        turn_id: str,
        audio_bytes: bytes | None = None,
        text_override: str | None = None,
        input_source_override: str | None = None,
    ) -> None:
        try:
            # Always fetch freshest chat settings (role/voice/model may have been edited mid-session)
            current_chat = await db.get_chat(chat_id, user_id=user_id)
            if not current_chat:
                await safe_send_json(
                    {"type": "error", "turn_id": turn_id, "message": "Chat no longer exists."}
                )
                return

            # 1. STT (if audio)
            if audio_bytes is not None:
                await safe_send_json({"type": "state", "status": "transcribing", "turn_id": turn_id})
                user_text = await transcribe_audio(audio_bytes)
            else:
                user_text = (text_override or "").strip()

            if not user_text:
                await safe_send_json({"type": "state", "status": "idle", "turn_id": turn_id})
                return

            history = await db.list_messages(chat_id, limit=settings.HISTORY_WINDOW)
            user_message = await db.add_message(chat_id, "user", user_text)
            await safe_send_json(
                {
                    "type": "user_transcript_final",
                    "turn_id": turn_id,
                    "text": user_text,
                    "message": user_message,
                }
            )

            memories = await db.list_memories(chat_id)

            await safe_send_json({"type": "state", "status": "thinking", "turn_id": turn_id})

            # 2. Stream LLM -> SpeechChunker -> Concurrent Orpheus TTS Pool -> Ordered Binary Sender
            chunker = SpeechChunker(max_chars=settings.TTS_MAX_CHARS)
            tts = get_tts_provider()
            voice = current_chat.get("voice") or "troy"

            tts_sem = asyncio.Semaphore(settings.TTS_CONCURRENCY)
            tts_tasks: dict[int, asyncio.Task[tuple[str, bytes]]] = {}
            ready_event = asyncio.Event()
            llm_done = False
            total_chunks = 0
            full_reply_parts: list[str] = []
            first_audio_sent = False

            async def synthesize_one(seq_idx: int, chunk_text: str) -> tuple[str, bytes]:
                try:
                    async with tts_sem:
                        wav = await tts.synthesize(chunk_text, voice=voice)
                        return chunk_text, wav
                finally:
                    ready_event.set()

            async def ordered_sender() -> None:
                nonlocal first_audio_sent
                next_seq = 0
                while True:
                    if next_seq in tts_tasks:
                        task = tts_tasks[next_seq]
                        if task.done():
                            tts_tasks.pop(next_seq, None)
                            chunk_text, wav = task.result()
                            if wav:
                                if not first_audio_sent:
                                    first_audio_sent = True
                                    await safe_send_json(
                                        {
                                            "type": "state",
                                            "status": "speaking",
                                            "turn_id": turn_id,
                                        }
                                    )
                                frame = pack_audio_frame(
                                    {
                                        "type": "audio_chunk",
                                        "turn_id": turn_id,
                                        "seq": next_seq,
                                        "text": chunk_text,
                                    },
                                    wav,
                                )
                                await safe_send_bytes(frame)
                            next_seq += 1
                            continue
                    elif llm_done and next_seq >= total_chunks:
                        break

                    ready_event.clear()
                    # Re-check condition before waiting to avoid missed wakeups
                    if next_seq in tts_tasks and tts_tasks[next_seq].done():
                        continue
                    if llm_done and next_seq >= total_chunks:
                        break
                    await ready_event.wait()

            sender_task = asyncio.create_task(ordered_sender())

            try:
                async for token in stream_llm_reply(
                    current_chat,
                    history,
                    memories,
                    user_text,
                    input_source=input_source_override or ("voice" if audio_bytes is not None else "text"),
                ):
                    full_reply_parts.append(token)
                    await safe_send_json(
                        {
                            "type": "ai_text_delta",
                            "turn_id": turn_id,
                            "delta": token,
                        }
                    )
                    for piece in chunker.feed(token):
                        seq = total_chunks
                        total_chunks += 1
                        tts_tasks[seq] = asyncio.create_task(synthesize_one(seq, piece))

                for piece in chunker.flush():
                    seq = total_chunks
                    total_chunks += 1
                    tts_tasks[seq] = asyncio.create_task(synthesize_one(seq, piece))

                llm_done = True
                ready_event.set()
                await sender_task
            except BaseException:
                sender_task.cancel()
                for t in list(tts_tasks.values()):
                    t.cancel()
                await asyncio.gather(sender_task, *tts_tasks.values(), return_exceptions=True)
                raise

            full_reply = "".join(full_reply_parts).strip()
            if full_reply:
                assistant_message = await db.add_message(chat_id, "assistant", full_reply)
                await safe_send_json(
                    {
                        "type": "turn_complete",
                        "turn_id": turn_id,
                        "full_text": full_reply,
                        "message": assistant_message,
                    }
                )

                # 3. Decoupled zero-latency background memory extraction
                async def _bg_memory() -> None:
                    updated = await update_chat_memories_background(
                        db, chat_id, user_text, full_reply
                    )
                    try:
                        await safe_send_json(
                            {
                                "type": "memory_updated",
                                "memories": updated,
                            }
                        )
                    except Exception:
                        pass

                bg_task = asyncio.create_task(_bg_memory())
                background_tasks.add(bg_task)
                bg_task.add_done_callback(background_tasks.discard)

            await safe_send_json({"type": "state", "status": "idle", "turn_id": turn_id})

        except asyncio.CancelledError:
            # Clean barge-in interruption
            raise
        except Exception as exc:
            logger.exception("Voice turn failed: %s", exc)
            try:
                await safe_send_json(
                    {
                        "type": "error",
                        "turn_id": turn_id,
                        "message": "Voice turn failed. Please try again.",
                    }
                )
                await safe_send_json({"type": "state", "status": "idle", "turn_id": turn_id})
            except Exception:
                pass

    async def on_dg_transcript(committed: str, interim: str) -> None:
        nonlocal stream_turn_id
        if stream_turn_id is None:
            stream_turn_id = str(uuid.uuid4())
        if active_task and not active_task.done() and (committed or len(interim) >= 2):
            await cancel_active_turn()
        await safe_send_json(
            {
                "type": "user_transcript_delta",
                "turn_id": stream_turn_id,
                "committed": committed,
                "interim": interim,
            }
        )

    async def on_dg_utterance_final(final_text: str) -> None:
        nonlocal stream_turn_id, active_turn_id, active_task
        turn_id = stream_turn_id or str(uuid.uuid4())
        stream_turn_id = None
        await cancel_active_turn()
        active_turn_id = turn_id
        active_task = asyncio.create_task(
            run_turn(turn_id, text_override=final_text, input_source_override="voice")
        )

    async def on_dg_error(msg: str) -> None:
        logger.warning("Deepgram stream notice: %s", msg)
        try:
            await safe_send_json({"type": "error", "message": msg})
        except Exception:
            pass

    async def ensure_deepgram() -> DeepgramLiveSession | None:
        nonlocal dg_session
        if not settings.DEEPGRAM_API_KEY:
            return None
        async with dg_lock:
            if dg_session is not None and dg_session.is_connected:
                return dg_session
            if dg_session is not None:
                await dg_session.close()
                dg_session = None
            fresh_chat = await db.get_chat(chat_id, user_id=user_id)
            role_name = str(fresh_chat.get("role_name") or "") if fresh_chat else ""
            session = DeepgramLiveSession(
                on_transcript=on_dg_transcript,
                on_utterance_final=on_dg_utterance_final,
                on_error=on_dg_error,
                keyterms=[role_name] if role_name else None,
            )
            try:
                await session.start()
            except Exception as exc:
                logger.warning("Could not open Deepgram stream: %s", exc)
                await safe_send_json(
                    {
                        "type": "error",
                        "message": "Live speech stream could not connect. Please try again.",
                    }
                )
                return None
            dg_session = session
            return session

    async def close_deepgram() -> None:
        nonlocal dg_session, stream_turn_id
        async with dg_lock:
            session = dg_session
            dg_session = None
            stream_turn_id = None
        if session is not None:
            await session.close()

    try:
        await safe_send_json(
            {
                "type": "ready",
                "chat_id": chat_id,
                "stt_mode": "deepgram" if settings.DEEPGRAM_API_KEY else "groq",
            }
        )
        while True:
            incoming = await websocket.receive()
            if incoming.get("type") == "websocket.disconnect":
                break

            if incoming.get("bytes") is not None:
                audio_data = incoming["bytes"]
                if audio_data.startswith(STREAM_AUDIO_MAGIC):
                    pcm = audio_data[len(STREAM_AUDIO_MAGIC):]
                    if pcm:
                        session = await ensure_deepgram()
                        if session is not None:
                            await session.send_audio(pcm)
                    continue
                turn_id = str(uuid.uuid4())
                if audio_data.startswith(INPUT_AUDIO_MAGIC):
                    turn_id = read_turn_id(
                        audio_data[len(INPUT_AUDIO_MAGIC):INPUT_AUDIO_HEADER].decode("ascii", "replace")
                    )
                    audio_data = audio_data[INPUT_AUDIO_HEADER:]
                    if not turn_id or not audio_data.startswith(b"RIFF"):
                        await safe_send_json(
                            {"type": "error", "turn_id": turn_id, "message": "Invalid recording."}
                        )
                        continue
                if len(audio_data) > MAX_AUDIO_BYTES:
                    await safe_send_json(
                        {"type": "error", "turn_id": turn_id, "message": "Recording is too large."}
                    )
                    continue
                await cancel_active_turn()
                active_turn_id = turn_id
                active_task = asyncio.create_task(run_turn(turn_id, audio_bytes=audio_data))

            elif incoming.get("text") is not None:
                try:
                    msg = json.loads(incoming["text"])
                except json.JSONDecodeError:
                    continue
                if not isinstance(msg, dict):
                    continue

                msg_type = msg.get("type")
                if msg_type == "stream_start":
                    await ensure_deepgram()
                elif msg_type == "stream_stop":
                    await close_deepgram()
                elif msg_type == "stream_finalize":
                    if dg_session is not None:
                        await dg_session.finalize()
                elif msg_type == "interrupt":
                    if dg_session is not None:
                        dg_session.reset_utterance()
                    stream_turn_id = None
                    if "turn_id" not in msg:
                        await cancel_active_turn()
                        await safe_send_json({"type": "state", "status": "idle"})
                    else:
                        turn_id = read_turn_id(msg["turn_id"])
                        if turn_id and turn_id == active_turn_id:
                            await cancel_active_turn()
                elif msg_type == "text_input":
                    text = str(msg.get("text") or "").strip()
                    if text:
                        await cancel_active_turn()
                        active_turn_id = read_turn_id(msg.get("turn_id")) or str(uuid.uuid4())
                        active_task = asyncio.create_task(run_turn(active_turn_id, text_override=text))
                elif msg_type == "ping":
                    await safe_send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        await close_deepgram()
        await cancel_active_turn()
        for t in list(background_tasks):
            t.cancel()

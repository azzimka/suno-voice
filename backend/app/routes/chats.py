from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile

from ..auth import get_current_user_id
from ..database import db
from ..schemas import ChatCreate, ChatUpdate, MemoryCreate, MemoryUpdate, VoicePreviewRequest
from ..services.stt import MAX_AUDIO_BYTES, transcribe_audio
from ..services.tts import get_tts_provider
from ..voices import LLM_MODELS, ORPHEUS_VOICES, ROLE_ICON_KEYS, VALID_VOICE_IDS

router = APIRouter(prefix="/api", tags=["sona"])
logger = logging.getLogger(__name__)


@router.post("/transcribe-live")
async def transcribe_live(
    file: UploadFile = File(...),
    _user_id: str = Depends(get_current_user_id),
):
    """Lightweight interim STT endpoint for word-by-word live user transcription."""
    audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Recording is too large.")
    try:
        text = await transcribe_audio(audio_bytes, filename=file.filename or "live.webm")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        logger.warning("Live transcription failed", exc_info=True)
        raise HTTPException(status_code=502, detail="Live transcription is unavailable.") from exc
    return {"text": text}


@router.get("/meta")
async def get_meta():
    return {
        "voices": ORPHEUS_VOICES,
        "models": LLM_MODELS,
        "icons": ROLE_ICON_KEYS,
    }


@router.post("/voices/preview")
async def preview_voice(
    req: VoicePreviewRequest,
    _user_id: str = Depends(get_current_user_id),
):
    voice = req.voice if req.voice in VALID_VOICE_IDS else "troy"
    label = next((v["label"] for v in ORPHEUS_VOICES if v["id"] == voice), voice.title())
    sample = (
        req.text.strip()
        if req.text and req.text.strip()
        else f"Hi, I'm {label}. Tell me who you want me to be, and let's start talking."
    )
    tts = get_tts_provider()
    try:
        wav_bytes = await tts.synthesize(sample, voice=voice)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Voice preview failed: {exc}")
    return Response(content=wav_bytes, media_type="audio/wav")


@router.get("/chats")
async def list_chats(user_id: str = Depends(get_current_user_id)):
    return {"chats": await db.list_chats(user_id=user_id)}


@router.post("/chats", status_code=201)
async def create_chat(payload: ChatCreate, user_id: str = Depends(get_current_user_id)):
    chat = await db.create_chat(payload.model_dump(), user_id=user_id)
    return {"chat": chat}


@router.get("/chats/{chat_id}")
async def get_chat(chat_id: str, user_id: str = Depends(get_current_user_id)):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    messages = await db.list_messages(chat_id)
    memories = await db.list_memories(chat_id)
    return {"chat": chat, "messages": messages, "memories": memories}


@router.patch("/chats/{chat_id}")
async def update_chat(
    chat_id: str, payload: ChatUpdate, user_id: str = Depends(get_current_user_id)
):
    chat = await db.update_chat(chat_id, payload.model_dump(exclude_none=True), user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"chat": chat}


@router.delete("/chats/{chat_id}")
async def delete_chat(chat_id: str, user_id: str = Depends(get_current_user_id)):
    deleted = await db.delete_chat(chat_id, user_id=user_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"deleted": True}


@router.delete("/chats/{chat_id}/messages")
async def clear_messages(chat_id: str, user_id: str = Depends(get_current_user_id)):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    await db.clear_messages(chat_id)
    return {"cleared": True}


@router.get("/chats/{chat_id}/memories")
async def list_memories(chat_id: str, user_id: str = Depends(get_current_user_id)):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"memories": await db.list_memories(chat_id)}


@router.post("/chats/{chat_id}/memories", status_code=201)
async def add_memory(
    chat_id: str, payload: MemoryCreate, user_id: str = Depends(get_current_user_id)
):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    mem = await db.add_memory(chat_id, payload.category, payload.fact)
    return {"memory": mem}


@router.patch("/memories/{memory_id}")
async def update_memory(
    memory_id: str, payload: MemoryUpdate, user_id: str = Depends(get_current_user_id)
):
    mem = await db.update_memory(
        memory_id, category=payload.category, fact=payload.fact, user_id=user_id
    )
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"memory": mem}


@router.delete("/memories/{memory_id}")
async def delete_memory(memory_id: str, user_id: str = Depends(get_current_user_id)):
    deleted = await db.delete_memory(memory_id, user_id=user_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"deleted": True}


@router.delete("/chats/{chat_id}/memories")
async def clear_memories(chat_id: str, user_id: str = Depends(get_current_user_id)):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    await db.clear_memories(chat_id)
    return {"cleared": True}

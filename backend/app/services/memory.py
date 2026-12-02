from __future__ import annotations

import json
import logging
from typing import Any

from ..config import settings
from ..database import Database
from .groq_client import get_groq_client

logger = logging.getLogger(__name__)

_EXTRACTION_SYSTEM_PROMPT = """You maintain a concise, accurate memory card about the user for a single voice chat.
Given EXISTING_MEMORIES and the LATEST_EXCHANGE, extract only durable, useful facts the user revealed about themselves (name, background, goals, preferences, projects, constraints, opinions, ongoing context).

Return strict JSON with this exact schema:
{
  "add": [{"category": "identity|goal|preference|project|context", "fact": "Short clear fact in English"}],
  "update": [{"id": "existing_id", "fact": "Updated fact in English"}],
  "remove": ["existing_id"]
}

Rules:
- If no new durable user facts appeared, return {"add": [], "update": [], "remove": []}.
- Never duplicate existing memories. Use "update" when an existing fact is refined or corrected.
- Keep each fact concise (under 140 characters), third-person ("User prefers...", "User is building...").
- Only store facts stated by the user, never invent assumptions.
"""


def _extract_json(raw: str) -> dict[str, Any] | None:
    raw = raw.strip()
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        start = raw.find("{")
        end = raw.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(raw[start : end + 1])
            except json.JSONDecodeError:
                return None
    return None


async def update_chat_memories_background(
    database: Database,
    chat_id: str,
    user_text: str,
    assistant_text: str,
) -> list[dict[str, Any]]:
    """
    Runs asynchronously after a voice turn finishes (0ms added to response latency).
    Returns the updated memory list if any changes were applied, else existing list.
    """
    existing = await database.list_memories(chat_id)
    existing_compact = [
        {"id": m["id"], "category": m["category"], "fact": m["fact"]}
        for m in existing
    ]

    user_payload = (
        f"EXISTING_MEMORIES:\n{json.dumps(existing_compact, ensure_ascii=False)}\n\n"
        f"LATEST_EXCHANGE:\nUser: {user_text}\nAssistant: {assistant_text}"
    )

    try:
        client = get_groq_client()
        kwargs: dict[str, Any] = {
            "model": settings.MEMORY_LLM_MODEL,
            "messages": [
                {"role": "system", "content": _EXTRACTION_SYSTEM_PROMPT},
                {"role": "user", "content": user_payload},
            ],
            "temperature": 0.1,
            "max_completion_tokens": 350,
            "response_format": {"type": "json_object"},
        }
        if settings.MEMORY_LLM_MODEL.startswith("openai/gpt-oss"):
            kwargs["reasoning_effort"] = "low"

        resp = await client.chat.completions.create(**kwargs)
        raw = resp.choices[0].message.content or ""
        parsed = _extract_json(raw)
        if not isinstance(parsed, dict):
            return existing

        existing_ids = {m["id"] for m in existing}
        existing_facts_lower = {m["fact"].strip().lower() for m in existing}
        changed = False

        for mem_id in parsed.get("remove") or []:
            if isinstance(mem_id, str) and mem_id in existing_ids:
                await database.delete_memory(mem_id)
                changed = True

        for item in parsed.get("update") or []:
            if (
                isinstance(item, dict)
                and isinstance(item.get("id"), str)
                and item["id"] in existing_ids
                and isinstance(item.get("fact"), str)
                and item["fact"].strip()
            ):
                await database.update_memory(item["id"], fact=item["fact"].strip())
                changed = True

        for item in parsed.get("add") or []:
            if not isinstance(item, dict):
                continue
            fact = str(item.get("fact") or "").strip()
            cat = str(item.get("category") or "context").strip().lower()
            if fact and fact.lower() not in existing_facts_lower:
                await database.add_memory(chat_id, cat, fact)
                existing_facts_lower.add(fact.lower())
                changed = True

        return await database.list_memories(chat_id) if changed else existing
    except Exception as exc:
        logger.warning("Background memory extraction skipped: %s", exc)
        return existing

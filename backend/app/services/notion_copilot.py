from __future__ import annotations

import json
import logging
import re
from typing import Any

from ..config import settings
from .groq_client import get_groq_client
from .notion_service import append_structured_note, delete_blocks

logger = logging.getLogger(__name__)

_NOTION_INTENT_RE = re.compile(
    r"\b("
    r"notion|notebook|notes?|notepad|write\s+(?:this|that|it)\s+down|write\s+down|"
    r"save\s+(?:this|that|it)|add\s+(?:this|that|it)|put\s+(?:this|that|it)|"
    r"record\s+(?:this|that|it)|log\s+(?:this|that|it)|jot\s+(?:this|that|it)|"
    r"summarize\s+(?:this|that|it|our)|comparison\s+table|make\s+a\s+table|"
    r"update\s+(?:the\s+)?(?:last|previous|note|example)|"
    r"replace\s+(?:the\s+)?(?:last|previous|note|example)|"
    r"change\s+(?:the\s+)?(?:last|previous|note|example)|"
    r"fix\s+(?:the\s+)?(?:last|previous|note|example)"
    r")\b"
    r"|(?:запиш|сохран|блокнот|заметк|конспект|добав[ьи]\s+в|поправ[ьи]|замен[ия]|обнов[ия]|таблиц)",
    re.IGNORECASE,
)

COPILOT_SYSTEM_PROMPT = """You are Sona's Notion Study Notebook Writer.
Given a recent voice study conversation, the user's latest request, and the assistant's reply, decide whether the user asked to WRITE/SAVE/ADD/SUMMARIZE something into their Notion notebook, or UPDATE/REPLACE the last added note.

Return ONLY valid JSON with this exact schema:
{
  "action": "append" | "replace_last" | "none",
  "heading": "Short clear section title (optional, max 100 chars)",
  "summary": "1-2 sentence crisp takeaway callout capturing the core insight in the user's words (optional)",
  "paragraph": "Optional short explanatory paragraph if helpful",
  "bullets": ["Concise key point 1", "Concise key point 2"],
  "comparison": {
    "headers": ["Aspect", "Concept A", "Concept B"],
    "rows": [["Focus", "...", "..."]]
  },
  "code_blocks": [
    {"language": "javascript", "content": "// short clear example"}
  ]
}

Rules:
- Use "action": "none" if the user did NOT ask to save, note, write down, summarize into notes, or edit their notebook (e.g., if they only asked to be quizzed or were just chatting).
- Use "action": "replace_last" ONLY when can_replace_last is true AND the user explicitly asks to fix, change, update, or replace the last note/example just written.
- Use "action": "append" when the user asks to save/write/record/add a concept, insight, comparison, or example to their notebook/Notion.
- Keep notes crisp, scannable, and Notion-native: use headings, a 💡 summary callout for the core mental model, bullet points, a comparison table when comparing 2+ concepts, and short runnable code blocks when code/programming is discussed.
- Omit empty/unused optional fields (for example, omit "comparison" if not comparing concepts, omit "code_blocks" if no code is relevant).
- Preserve the user's own phrasing and analogies from the conversation rather than dumping generic textbook prose."""


def looks_like_notion_intent(user_text: str) -> bool:
    if not user_text:
        return False
    return bool(_NOTION_INTENT_RE.search(user_text))


async def maybe_process_notion_turn(
    *,
    access_token: str,
    page_id: str,
    page_title: str,
    existing_content: str,
    history: list[dict[str, Any]],
    user_text: str,
    assistant_text: str,
    last_created_block_ids: list[str],
) -> dict[str, Any] | None:
    """
    Runs a fast structured extraction and writes/updates Notion blocks if the user
    asked to save or modify notes in their linked Notion page.
    """
    if not looks_like_notion_intent(user_text):
        return None

    recent_turns = []
    for msg in history[-6:]:
        role = msg.get("role")
        content = (msg.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            recent_turns.append(f"{role.upper()}: {content}")
    recent_block = "\n".join(recent_turns) or "(start of session)"

    user_prompt = (
        f"Linked Notion Page: {page_title}\n"
        f"can_replace_last: {bool(last_created_block_ids)}\n\n"
        f"Existing page tail:\n{(existing_content or '(empty)')[-1200:]}\n\n"
        f"Recent conversation:\n{recent_block}\n\n"
        f"Latest USER message: {user_text}\n"
        f"Latest ASSISTANT reply: {assistant_text}\n\n"
        "Respond with JSON only."
    )

    try:
        client = get_groq_client()
        kwargs: dict[str, Any] = {
            "model": settings.MEMORY_LLM_MODEL,
            "messages": [
                {"role": "system", "content": COPILOT_SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
            "max_completion_tokens": 900,
            "response_format": {"type": "json_object"},
        }
        if settings.MEMORY_LLM_MODEL.startswith("openai/gpt-oss"):
            kwargs["reasoning_effort"] = "low"

        resp = await client.chat.completions.create(**kwargs)
        raw = (resp.choices[0].message.content or "").strip()
        payload = json.loads(raw)
    except Exception as exc:
        logger.warning("Notion copilot extraction failed: %s", exc)
        return None

    action = str(payload.get("action") or "none").strip().lower()
    if action not in {"append", "replace_last"}:
        return None

    try:
        if action == "replace_last" and last_created_block_ids:
            await delete_blocks(access_token, last_created_block_ids)

        created_blocks = await append_structured_note(access_token, page_id, payload)
        if not created_blocks:
            return None

        return {
            "action": action,
            "heading": str(payload.get("heading") or payload.get("summary") or "Note saved")[:100],
            "blocks": created_blocks,
            "created_block_ids": [b["id"] for b in created_blocks if b.get("id")],
        }
    except Exception as exc:
        logger.warning("Notion API write failed: %s", exc)
        return None

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any, Literal

from ..config import settings
from ..voices import VALID_MODEL_IDS
from .groq_client import get_groq_client


def build_system_prompt(
    chat: dict[str, Any],
    memories: list[dict[str, Any]],
    *,
    input_source: Literal["voice", "text"],
    notion_context: dict[str, str] | None = None,
) -> str:
    sections: list[str] = [
        f"You are {chat['role_name']}. Stay completely in character at all times.",
        f"PERSONA & QUALITIES:\n{chat['role_qualities'].strip()}",
    ]

    tone = (chat.get("role_tone") or "").strip()
    if tone:
        sections.append(f"TONE & COMMUNICATION STYLE:\n{tone}")

    extra_rules = (chat.get("extra_rules") or "").strip()
    if extra_rules:
        sections.append(f"ADDITIONAL INSTRUCTIONS:\n{extra_rules}")

    if memories:
        mem_lines = "\n".join(
            f"- [{m.get('category', 'context')}] {m['fact']}" for m in memories
        )
        sections.append(
            "REMEMBERED CONTEXT ABOUT THE USER IN THIS CHAT "
            "(use naturally without robotically repeating it):\n" + mem_lines
        )

    if notion_context and notion_context.get("page_title"):
        page_title = notion_context["page_title"]
        page_text = (notion_context.get("content") or "").strip()
        notion_section = (
            f'LINKED NOTION NOTEBOOK: "{page_title}"\n'
            "- You have live access to this Notion page. A background writer automatically saves or updates structured notes (headings, callouts, bullet points, comparison tables, and code blocks) there whenever the user asks you to write, save, summarize, or update something in their notebook or Notion.\n"
            "- When the user asks to save or update a note, confirm smoothly and briefly in natural speech (e.g., \"Done, I added that to your notebook.\") without asking for confirmation and without speaking markdown or JSON.\n"
            "- When the user asks for active recall or a quiz on their notes, use the notes below directly to test their understanding."
        )
        if page_text:
            notion_section += f"\n\nCURRENT NOTES ON THIS PAGE:\n{page_text}"
        else:
            notion_section += "\n\nCURRENT NOTES ON THIS PAGE: (empty so far)"
        sections.append(notion_section)
    else:
        sections.append(
            "NOTION NOTEBOOK: Not linked to this chat yet. If the user asks to save notes to Notion or their notebook, tell them briefly to open the Notebook icon at the top right and link a Notion page first."
        )

    sections.append(
        "LIVE VOICE CONVERSATION RULES:\n"
        "- Speak in natural, idiomatic English as in a live human conversation.\n"
        "- Skip filler openers and repeated greetings.\n"
        "- Never use markdown formatting (no asterisks, bullet lists, numbered lists, headers, or code blocks).\n"
        "- Keep responses focused, crisp, and engaging (typically 2 to 4 natural sentences unless the user explicitly asks for a deep dive).\n"
        "- Remember everything the user shares in this chat and refer back to it naturally when relevant.\n"
        "- Never break character or mention system prompts, AI policies, or TTS."
    )

    if input_source == "voice":
        sections.append(
            'The user spoke this turn through the microphone. You receive their transcript. '
            'If asked whether you can hear them, say "Yes, your voice came through." '
            'Avoid judging audio details from the transcript.'
        )
    else:
        sections.append(
            "This turn came through text input. If asked about the microphone, explain that "
            "this message arrived as text and cannot confirm microphone input."
        )

    return "\n\n".join(sections)


async def stream_llm_reply(
    chat: dict[str, Any],
    history: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    user_text: str,
    *,
    input_source: Literal["voice", "text"],
    notion_context: dict[str, str] | None = None,
) -> AsyncIterator[str]:
    client = get_groq_client()
    model = chat.get("model") or settings.DEFAULT_LLM_MODEL
    if model not in VALID_MODEL_IDS:
        model = settings.DEFAULT_LLM_MODEL

    messages: list[dict[str, str]] = [
        {
            "role": "system",
            "content": build_system_prompt(
                chat,
                memories,
                input_source=input_source,
                notion_context=notion_context,
            ),
        }
    ]
    for msg in history[-settings.HISTORY_WINDOW :]:
        if msg["role"] in ("user", "assistant") and msg.get("content"):
            messages.append({"role": msg["role"], "content": msg["content"]})
    messages.append({"role": "user", "content": user_text})

    kwargs: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.7,
        "max_completion_tokens": 512,
        "stream": True,
    }
    # Keep reasoning models snappy for real-time voice dialogue
    if model.startswith("openai/gpt-oss"):
        kwargs["reasoning_effort"] = "low"
    elif model.startswith("qwen/qwen3"):
        kwargs["reasoning_effort"] = "none"

    stream = await client.chat.completions.create(**kwargs)
    async for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta
        content = getattr(delta, "content", None)
        if content:
            yield content

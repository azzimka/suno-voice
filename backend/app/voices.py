from __future__ import annotations

ORPHEUS_VOICES: list[dict[str, str]] = [
    {"id": "troy", "label": "Troy", "gender": "Male", "style": "Clear, balanced, conversational"},
    {"id": "daniel", "label": "Daniel", "gender": "Male", "style": "Calm, thoughtful, steady"},
    {"id": "austin", "label": "Austin", "gender": "Male", "style": "Warm, direct, energetic"},
    {"id": "hannah", "label": "Hannah", "gender": "Female", "style": "Natural, articulate, warm"},
    {"id": "diana", "label": "Diana", "gender": "Female", "style": "Crisp, confident, poised"},
    {"id": "autumn", "label": "Autumn", "gender": "Female", "style": "Soft, expressive, friendly"},
]

VALID_VOICE_IDS: set[str] = {v["id"] for v in ORPHEUS_VOICES}

LLM_MODELS: list[dict[str, str]] = [
    {
        "id": "openai/gpt-oss-120b",
        "label": "GPT-4",
        "note": "Deepest reasoning & nuance",
    },
    {
        "id": "qwen/qwen3.8-27b",
        "label": "Qwen 3.8",
        "note": "Ultra-fast & crisp dialogue",
    },
]

VALID_MODEL_IDS: set[str] = {m["id"] for m in LLM_MODELS}

ROLE_ICON_KEYS: list[str] = [
    "spark",
    "compass",
    "prism",
    "orbit",
    "shield",
    "wave",
]

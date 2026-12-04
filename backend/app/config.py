from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent

# Load .env from project root first, then backend/.env if present
load_dotenv(PROJECT_ROOT / ".env", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)


class Settings:
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    DEEPGRAM_API_KEY: str = os.getenv("DEEPGRAM_API_KEY", "").strip()
    DEEPGRAM_STT_MODEL: str = os.getenv("SONA_DEEPGRAM_MODEL", "nova-3").strip() or "nova-3"
    NOTION_CLIENT_ID: str = os.getenv("NOTION_CLIENT_ID", "").strip()
    NOTION_CLIENT_SECRET: str = os.getenv("NOTION_CLIENT_SECRET", "").strip()
    NOTION_REDIRECT_URI: str = os.getenv("NOTION_REDIRECT_URI", "").strip()
    STT_MODEL: str = "whisper-large-v3"
    DEFAULT_LLM_MODEL: str = os.getenv("SONA_DEFAULT_LLM", "openai/gpt-oss-120b")
    MEMORY_LLM_MODEL: str = os.getenv("SONA_MEMORY_LLM", "openai/gpt-oss-20b")
    TTS_MODEL: str = os.getenv("SONA_TTS_MODEL", "canopylabs/orpheus-v1-english")
    TTS_MAX_CHARS: int = int(os.getenv("SONA_TTS_MAX_CHARS", "180"))
    TTS_CONCURRENCY: int = int(os.getenv("SONA_TTS_CONCURRENCY", "2"))
    HISTORY_WINDOW: int = int(os.getenv("SONA_HISTORY_WINDOW", "24"))
    FIREBASE_SERVICE_ACCOUNT_JSON: str = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    AUTH_ENABLED: bool = (
        os.getenv("SONA_AUTH_ENABLED", "").strip().lower() in {"1", "true", "yes"}
        if os.getenv("SONA_AUTH_ENABLED")
        else bool(os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip())
    )
    DB_BACKEND: str = (
        os.getenv("SONA_DB_BACKEND")
        or (
            "firestore"
            if (os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip() or os.getenv("K_SERVICE"))
            else "sqlite"
        )
    ).strip().lower()
    FIRESTORE_DATABASE: str = os.getenv("SONA_FIRESTORE_DATABASE", "(default)")
    DB_PATH: Path = Path(
        os.getenv("SONA_DB_PATH", str(BACKEND_DIR / "data" / "sona.db"))
    )
    CORS_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv(
            "SONA_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000",
        ).split(",")
        if origin.strip()
    ]


settings = Settings()

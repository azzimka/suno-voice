from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import PROJECT_ROOT, settings
from .database import db
from .routes.chats import router as chats_router
from .routes.notion import router as notion_router
from .routes.voice_ws import router as voice_ws_router
from .services.groq_client import close_groq_client
from .services.notion_service import is_notion_configured


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await db.init()
    yield
    await close_groq_client()


app = FastAPI(
    title="Sona Voice AI",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "groq_configured": bool(settings.GROQ_API_KEY),
        "stt_backend": "deepgram" if settings.DEEPGRAM_API_KEY else "groq",
        "notion_configured": is_notion_configured(),
        "auth_enabled": settings.AUTH_ENABLED,
        "db_backend": settings.DB_BACKEND,
    }


app.include_router(chats_router)
app.include_router(notion_router)
app.include_router(voice_ws_router)

# Serve built frontend automatically in production / Docker
_DIST_DIR: Path = PROJECT_ROOT / "frontend" / "dist"
if _DIST_DIR.exists():
    app.mount("/", StaticFiles(directory=str(_DIST_DIR), html=True), name="frontend")

from __future__ import annotations

import httpx
from groq import AsyncGroq

from ..config import settings

_client: AsyncGroq | None = None


def get_groq_client() -> AsyncGroq:
    global _client
    if _client is None:
        if not settings.GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY is not configured in environment or .env")
        http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(30.0, connect=8.0),
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
        _client = AsyncGroq(
            api_key=settings.GROQ_API_KEY,
            http_client=http_client,
        )
    return _client


async def close_groq_client() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None

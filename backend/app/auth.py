from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import Header, HTTPException, WebSocket

from .config import settings

logger = logging.getLogger(__name__)
_firebase_app: Any = None


def get_firebase_app() -> Any:
    """Lazily initializes and returns the singleton Firebase Admin app."""
    global _firebase_app
    if _firebase_app is not None:
        return _firebase_app

    import firebase_admin
    from firebase_admin import credentials

    try:
        _firebase_app = firebase_admin.get_app()
        return _firebase_app
    except ValueError:
        pass

    if settings.FIREBASE_SERVICE_ACCOUNT_JSON:
        info = json.loads(settings.FIREBASE_SERVICE_ACCOUNT_JSON)
        cred = credentials.Certificate(info)
        _firebase_app = firebase_admin.initialize_app(cred)
    else:
        _firebase_app = firebase_admin.initialize_app()

    return _firebase_app


async def verify_firebase_id_token(token: str) -> dict[str, Any]:
    from firebase_admin import auth as firebase_auth

    app = get_firebase_app()
    return await asyncio.to_thread(firebase_auth.verify_id_token, token, app=app)


async def get_current_user_id(authorization: str | None = Header(default=None)) -> str:
    if not settings.AUTH_ENABLED:
        return "local"

    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing bearer token.")

    try:
        decoded = await verify_firebase_id_token(token)
        uid = decoded.get("uid")
        if not uid:
            raise HTTPException(status_code=401, detail="Invalid authentication token.")
        return str(uid)
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Firebase token verification failed: %s", exc)
        raise HTTPException(status_code=401, detail="Invalid or expired session. Please sign in again.") from exc


async def verify_ws_user_id(websocket: WebSocket) -> str | None:
    if not settings.AUTH_ENABLED:
        return "local"

    token = (websocket.query_params.get("token") or "").strip()
    if not token:
        return None

    try:
        decoded = await verify_firebase_id_token(token)
        uid = decoded.get("uid")
        return str(uid) if uid else None
    except Exception as exc:
        logger.warning("WebSocket Firebase token verification failed: %s", exc)
        return None

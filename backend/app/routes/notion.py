from __future__ import annotations

import html
import json
import logging
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from ..auth import get_current_user_id
from ..config import settings
from ..database import db
from ..services.notion_service import (
    append_structured_note,
    build_authorize_url,
    build_oauth_state,
    exchange_code_for_token,
    get_page_blocks,
    is_notion_configured,
    search_pages,
    verify_oauth_state,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["notion"])


class NotionAuthUrlRequest(BaseModel):
    frontend_origin: str | None = Field(default=None, max_length=300)


class NotionQuickNoteRequest(BaseModel):
    heading: str | None = Field(default=None, max_length=200)
    summary: str | None = Field(default=None, max_length=1800)
    paragraph: str | None = Field(default=None, max_length=1800)
    bullets: list[str] | None = None


def _resolve_redirect_uri(request: Request) -> str:
    if settings.NOTION_REDIRECT_URI:
        return settings.NOTION_REDIRECT_URI
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc).split(",")[0].strip()
    # Notion OAuth forbids IP addresses in Redirect URIs; map 127.0.0.1 -> localhost for local dev.
    if host.startswith("127.0.0.1"):
        host = host.replace("127.0.0.1", "localhost", 1)
    return f"{proto}://{host}/api/notion/callback"


def _sanitize_origin(raw: str | None, fallback_request: Request) -> str:
    if raw:
        parsed = urlparse(raw.strip())
        if parsed.scheme in {"http", "https"} and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}"
    proto = (fallback_request.headers.get("x-forwarded-proto") or fallback_request.url.scheme or "http").split(",")[0].strip()
    host = (fallback_request.headers.get("x-forwarded-host") or fallback_request.headers.get("host") or fallback_request.url.netloc).split(",")[0].strip()
    return f"{proto}://{host}"


def _callback_html(*, ok: bool, origin: str, message: str) -> HTMLResponse:
    safe_msg = html.escape(message)
    payload_json = json.dumps({"type": "sona-notion-oauth", "ok": ok, "message": message})
    redirect_url = f"{origin}/?notion={'connected' if ok else 'error'}"
    redirect_json = json.dumps(redirect_url)
    origin_json = json.dumps(origin)
    body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sona · Notion</title>
  <style>
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
      background: linear-gradient(135deg, #ebf6ff 0%, #e6edff 50%, #d6c7ff 100%);
      color: #0f172a;
    }}
    .card {{
      background: rgba(255,255,255,0.88);
      border: 1px solid rgba(255,255,255,0.95);
      border-radius: 24px;
      padding: 28px 32px;
      text-align: center;
      box-shadow: 0 14px 36px rgba(15,23,42,0.1);
      max-width: 360px;
    }}
    h1 {{ margin: 0 0 8px; font-size: 18px; }}
    p {{ margin: 0; font-size: 14px; color: #475569; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>{"Notion Connected" if ok else "Connection Failed"}</h1>
    <p>{safe_msg}</p>
  </div>
  <script>
    (function () {{
      var payload = {payload_json};
      var origin = {origin_json};
      if (window.opener && !window.opener.closed) {{
        try {{
          window.opener.postMessage(payload, origin);
        }} catch (e) {{
          window.opener.postMessage(payload, "*");
        }}
        setTimeout(function () {{ window.close(); }}, 450);
      }} else {{
        setTimeout(function () {{ window.location.replace({redirect_json}); }}, 700);
      }}
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(content=body, status_code=200 if ok else 400)


@router.get("/notion/status")
async def notion_status(user_id: str = Depends(get_current_user_id)):
    configured = is_notion_configured()
    conn = await db.get_notion_connection(user_id=user_id)
    if not conn or not conn.get("access_token"):
        return {
            "configured": configured,
            "connected": False,
            "workspace_name": "",
            "workspace_icon": "",
            "owner_email": "",
        }
    return {
        "configured": configured,
        "connected": True,
        "workspace_name": conn.get("workspace_name") or "Notion Workspace",
        "workspace_icon": conn.get("workspace_icon") or "",
        "owner_email": conn.get("owner_email") or "",
    }


@router.post("/notion/auth-url")
async def notion_auth_url(
    payload: NotionAuthUrlRequest | None = None,
    request: Request = None,  # type: ignore[assignment]
    user_id: str = Depends(get_current_user_id),
):
    if not is_notion_configured():
        raise HTTPException(
            status_code=503,
            detail="Notion OAuth is not configured on the server yet.",
        )
    redirect_uri = _resolve_redirect_uri(request)
    frontend_origin = _sanitize_origin(
        payload.frontend_origin if payload else None, request
    )
    state = build_oauth_state(
        user_id=user_id,
        frontend_origin=frontend_origin,
        redirect_uri=redirect_uri,
    )
    return {"url": build_authorize_url(redirect_uri=redirect_uri, state=state)}


@router.get("/notion/callback")
async def notion_oauth_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
):
    verified = verify_oauth_state(state or "")
    origin = _sanitize_origin(
        verified.get("origin") if verified else None, request
    )

    if error:
        return _callback_html(
            ok=False,
            origin=origin,
            message=f"Notion authorization was cancelled ({error}).",
        )

    if not verified or not code:
        return _callback_html(
            ok=False,
            origin=origin,
            message="Invalid or expired Notion authorization session. Please try again.",
        )

    user_id = str(verified["uid"])
    redirect_uri = str(verified["redirect_uri"])
    try:
        token_data = await exchange_code_for_token(code=code, redirect_uri=redirect_uri)
    except httpx.HTTPStatusError as exc:
        logger.warning("Notion OAuth token exchange failed (%s): %s", exc.response.status_code, exc.response.text[:300])
        return _callback_html(
            ok=False,
            origin=origin,
            message="Could not complete Notion sign-in. Check your Redirect URI and try again.",
        )
    except Exception as exc:
        logger.warning("Notion OAuth token exchange error: %s", exc)
        return _callback_html(
            ok=False,
            origin=origin,
            message="Unexpected error while connecting Notion.",
        )

    owner = token_data.get("owner") or {}
    owner_user = owner.get("user") if isinstance(owner, dict) else None
    owner_email = ""
    if isinstance(owner_user, dict):
        person = owner_user.get("person") or {}
        owner_email = str(person.get("email") or owner_user.get("name") or "")

    await db.upsert_notion_connection(
        user_id=user_id,
        data={
            "access_token": token_data.get("access_token", ""),
            "workspace_id": token_data.get("workspace_id", ""),
            "workspace_name": token_data.get("workspace_name", "Notion Workspace"),
            "workspace_icon": token_data.get("workspace_icon", ""),
            "bot_id": token_data.get("bot_id", ""),
            "owner_email": owner_email,
        },
    )

    workspace = token_data.get("workspace_name") or "your Notion workspace"
    return _callback_html(
        ok=True,
        origin=origin,
        message=f"Connected to {workspace}. Returning to Sona...",
    )


@router.delete("/notion/disconnect")
async def notion_disconnect(user_id: str = Depends(get_current_user_id)):
    await db.delete_notion_connection(user_id=user_id)
    return {"disconnected": True}


@router.get("/notion/pages")
async def list_notion_pages(
    q: str = Query(default=""),
    user_id: str = Depends(get_current_user_id),
):
    conn = await db.get_notion_connection(user_id=user_id)
    if not conn or not conn.get("access_token"):
        raise HTTPException(status_code=401, detail="Notion is not connected.")
    try:
        pages = await search_pages(conn["access_token"], query=q)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 401:
            raise HTTPException(status_code=401, detail="Notion session expired. Please reconnect.") from exc
        raise HTTPException(status_code=502, detail="Could not load pages from Notion.") from exc
    return {"pages": pages}


@router.get("/chats/{chat_id}/notion/content")
async def get_chat_notion_content(
    chat_id: str,
    user_id: str = Depends(get_current_user_id),
):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    page_id = (chat.get("notion_page_id") or "").strip()
    if not page_id:
        return {"linked": False, "page_id": "", "page_title": "", "page_url": "", "blocks": []}

    conn = await db.get_notion_connection(user_id=user_id)
    if not conn or not conn.get("access_token"):
        raise HTTPException(status_code=401, detail="Notion is not connected.")

    try:
        blocks = await get_page_blocks(conn["access_token"], page_id)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 401:
            raise HTTPException(status_code=401, detail="Notion session expired. Please reconnect.") from exc
        if exc.response.status_code == 404:
            raise HTTPException(
                status_code=404,
                detail="Linked Notion page is no longer shared with Sona. Choose another page.",
            ) from exc
        raise HTTPException(status_code=502, detail="Failed to read Notion page.") from exc

    return {
        "linked": True,
        "page_id": page_id,
        "page_title": chat.get("notion_page_title") or "Untitled",
        "page_url": chat.get("notion_page_url") or "",
        "blocks": blocks,
    }


@router.post("/chats/{chat_id}/notion/note")
async def append_chat_notion_note(
    chat_id: str,
    payload: NotionQuickNoteRequest,
    user_id: str = Depends(get_current_user_id),
):
    chat = await db.get_chat(chat_id, user_id=user_id)
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    page_id = (chat.get("notion_page_id") or "").strip()
    if not page_id:
        raise HTTPException(status_code=400, detail="No Notion page is linked to this chat.")

    conn = await db.get_notion_connection(user_id=user_id)
    if not conn or not conn.get("access_token"):
        raise HTTPException(status_code=401, detail="Notion is not connected.")

    created = await append_structured_note(
        conn["access_token"],
        page_id,
        payload.model_dump(exclude_none=True),
    )
    return {"blocks": created}

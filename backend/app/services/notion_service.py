from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import ssl
import time
from typing import Any
from urllib.parse import urlencode

import certifi
import httpx

from ..config import settings

logger = logging.getLogger(__name__)

NOTION_API_BASE = "https://api.notion.com/v1"
NOTION_VERSION = "2022-06-28"
OAUTH_STATE_TTL_SECONDS = 900  # 15 minutes

VALID_NOTION_CODE_LANGUAGES = {
    "abap", "arduino", "bash", "basic", "c", "clojure", "coffeescript", "c++",
    "c#", "css", "dart", "diff", "docker", "elixir", "elm", "erlang", "flow",
    "fortran", "f#", "gherkin", "glsl", "go", "graphql", "groovy", "haskell",
    "html", "java", "javascript", "json", "julia", "kotlin", "latex", "less",
    "lisp", "livescript", "lua", "makefile", "markdown", "markup", "matlab",
    "mermaid", "nix", "objective-c", "ocaml", "pascal", "perl", "php",
    "plain text", "powershell", "prolog", "protobuf", "python", "r", "reason",
    "ruby", "rust", "sass", "scala", "scheme", "scss", "shell", "solidity",
    "sql", "swift", "toml", "typescript", "vb.net", "verilog", "vhdl",
    "visual basic", "webassembly", "xml", "yaml",
}

LANGUAGE_ALIASES = {
    "js": "javascript",
    "ts": "typescript",
    "tsx": "typescript",
    "jsx": "javascript",
    "py": "python",
    "sh": "bash",
    "zsh": "bash",
    "yml": "yaml",
    "cpp": "c++",
    "csharp": "c#",
    "cs": "c#",
    "text": "plain text",
    "txt": "plain text",
    "md": "markdown",
}


def is_notion_configured() -> bool:
    return bool(settings.NOTION_CLIENT_ID and settings.NOTION_CLIENT_SECRET)


def _ssl_context() -> ssl.SSLContext:
    return ssl.create_default_context(cafile=certifi.where())


def _http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=20.0, verify=_ssl_context(), trust_env=False)


def _notion_headers(access_token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {access_token}",
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
    }


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * ((4 - len(encoded) % 4) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def build_oauth_state(user_id: str, frontend_origin: str, redirect_uri: str) -> str:
    payload = {
        "uid": user_id,
        "origin": frontend_origin,
        "redirect_uri": redirect_uri,
        "exp": int(time.time()) + OAUTH_STATE_TTL_SECONDS,
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        settings.NOTION_CLIENT_SECRET.encode("utf-8"),
        body.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{body}.{_b64url_encode(sig)}"


def verify_oauth_state(state: str) -> dict[str, Any] | None:
    if not state or "." not in state or not settings.NOTION_CLIENT_SECRET:
        return None
    body, sig_b64 = state.split(".", 1)
    expected_sig = hmac.new(
        settings.NOTION_CLIENT_SECRET.encode("utf-8"),
        body.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        data = json.loads(_b64url_decode(body).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or int(data.get("exp", 0)) < int(time.time()):
        return None
    return data


def build_authorize_url(redirect_uri: str, state: str) -> str:
    params = urlencode(
        {
            "client_id": settings.NOTION_CLIENT_ID,
            "response_type": "code",
            "owner": "user",
            "redirect_uri": redirect_uri,
            "state": state,
        }
    )
    return f"{NOTION_API_BASE}/oauth/authorize?{params}"


async def exchange_code_for_token(code: str, redirect_uri: str) -> dict[str, Any]:
    basic = base64.b64encode(
        f"{settings.NOTION_CLIENT_ID}:{settings.NOTION_CLIENT_SECRET}".encode("utf-8")
    ).decode("ascii")
    async with _http_client() as client:
        res = await client.post(
            f"{NOTION_API_BASE}/oauth/token",
            headers={
                "Authorization": f"Basic {basic}",
                "Content-Type": "application/json",
                "Notion-Version": NOTION_VERSION,
            },
            json={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
            },
        )
        res.raise_for_status()
        return res.json()


def _extract_plain_text(rich_text: list[dict[str, Any]] | None) -> str:
    if not rich_text:
        return ""
    return "".join(str(item.get("plain_text") or "") for item in rich_text).strip()


def _extract_page_title(page: dict[str, Any]) -> str:
    props = page.get("properties") or {}
    for prop in props.values():
        if isinstance(prop, dict) and prop.get("type") == "title":
            title = _extract_plain_text(prop.get("title"))
            if title:
                return title
    return "Untitled"


def _extract_page_icon(page: dict[str, Any]) -> str:
    icon = page.get("icon")
    if not isinstance(icon, dict):
        return ""
    if icon.get("type") == "emoji":
        return str(icon.get("emoji") or "")
    return ""


async def search_pages(access_token: str, query: str = "") -> list[dict[str, Any]]:
    payload: dict[str, Any] = {
        "filter": {"value": "page", "property": "object"},
        "sort": {"direction": "descending", "timestamp": "last_edited_time"},
        "page_size": 40,
    }
    if query.strip():
        payload["query"] = query.strip()

    async with _http_client() as client:
        res = await client.post(
            f"{NOTION_API_BASE}/search",
            headers=_notion_headers(access_token),
            json=payload,
        )
        res.raise_for_status()
        data = res.json()

    pages: list[dict[str, Any]] = []
    for item in data.get("results", []):
        if item.get("archived") or item.get("in_trash"):
            continue
        pages.append(
            {
                "id": item["id"],
                "title": _extract_page_title(item),
                "url": item.get("url", ""),
                "icon": _extract_page_icon(item),
                "last_edited_time": item.get("last_edited_time", ""),
            }
        )
    return pages


def _simplify_block(block: dict[str, Any]) -> dict[str, Any] | None:
    btype = block.get("type", "")
    bid = block.get("id", "")
    body = block.get(btype) or {}

    if btype in {"heading_1", "heading_2", "heading_3"}:
        text = _extract_plain_text(body.get("rich_text"))
        return {"id": bid, "type": btype, "text": text} if text else None

    if btype in {"paragraph", "bulleted_list_item", "numbered_list_item", "quote", "toggle"}:
        text = _extract_plain_text(body.get("rich_text"))
        return {"id": bid, "type": btype, "text": text} if text else None

    if btype == "to_do":
        text = _extract_plain_text(body.get("rich_text"))
        return {"id": bid, "type": "to_do", "text": text, "checked": bool(body.get("checked"))} if text else None

    if btype == "callout":
        text = _extract_plain_text(body.get("rich_text"))
        icon = ""
        if isinstance(body.get("icon"), dict) and body["icon"].get("type") == "emoji":
            icon = str(body["icon"].get("emoji") or "")
        return {"id": bid, "type": "callout", "text": text, "icon": icon} if text else None

    if btype == "code":
        text = _extract_plain_text(body.get("rich_text"))
        lang = str(body.get("language") or "plain text")
        return {"id": bid, "type": "code", "text": text, "language": lang} if text else None

    if btype == "divider":
        return {"id": bid, "type": "divider", "text": ""}

    if btype == "table":
        return {
            "id": bid,
            "type": "table",
            "text": "",
            "has_column_header": bool(body.get("has_column_header")),
            "rows": [],
        }

    return None


async def get_page_blocks(
    access_token: str, page_id: str, limit: int = 80
) -> list[dict[str, Any]]:
    async with _http_client() as client:
        res = await client.get(
            f"{NOTION_API_BASE}/blocks/{page_id}/children",
            headers=_notion_headers(access_token),
            params={"page_size": min(limit, 100)},
        )
        res.raise_for_status()
        results = res.json().get("results", [])

        simplified: list[dict[str, Any]] = []
        for raw in results:
            if raw.get("archived") or raw.get("in_trash"):
                continue
            item = _simplify_block(raw)
            if not item:
                continue
            if item["type"] == "table" and raw.get("has_children"):
                try:
                    t_res = await client.get(
                        f"{NOTION_API_BASE}/blocks/{raw['id']}/children",
                        headers=_notion_headers(access_token),
                        params={"page_size": 30},
                    )
                    if t_res.status_code == 200:
                        rows: list[list[str]] = []
                        for row_block in t_res.json().get("results", []):
                            if row_block.get("type") == "table_row":
                                cells = row_block.get("table_row", {}).get("cells", [])
                                rows.append([_extract_plain_text(cell) for cell in cells])
                        item["rows"] = rows
                except Exception:
                    pass
            simplified.append(item)

        return simplified


def render_blocks_as_text(blocks: list[dict[str, Any]], max_chars: int = 3500) -> str:
    """Compact plain-text representation of Notion blocks for LLM Active Recall context."""
    lines: list[str] = []
    for b in blocks:
        btype = b.get("type", "")
        text = (b.get("text") or "").strip()
        if btype == "heading_1":
            lines.append(f"# {text}")
        elif btype == "heading_2":
            lines.append(f"## {text}")
        elif btype == "heading_3":
            lines.append(f"### {text}")
        elif btype in {"bulleted_list_item", "numbered_list_item", "to_do"}:
            lines.append(f"- {text}")
        elif btype == "callout":
            lines.append(f"[Key point] {text}")
        elif btype == "code":
            lang = b.get("language", "")
            lines.append(f"```{lang}\n{text}\n```")
        elif btype == "table":
            for row in b.get("rows", []):
                lines.append(" | ".join(row))
        elif text:
            lines.append(text)
    joined = "\n".join(lines).strip()
    if len(joined) > max_chars:
        return joined[-max_chars:]
    return joined


def _rich_text(content: str) -> list[dict[str, Any]]:
    # Notion limits each rich_text segment to 2000 chars
    clean = content.strip()
    if not clean:
        return []
    chunks = [clean[i : i + 1900] for i in range(0, len(clean), 1900)]
    return [{"type": "text", "text": {"content": chunk}} for chunk in chunks]


def _normalize_code_language(lang: str | None) -> str:
    raw = (lang or "plain text").strip().lower()
    mapped = LANGUAGE_ALIASES.get(raw, raw)
    return mapped if mapped in VALID_NOTION_CODE_LANGUAGES else "plain text"


def build_notion_blocks_from_note(note: dict[str, Any]) -> list[dict[str, Any]]:
    """Convert a structured AI note payload into valid Notion API block objects."""
    blocks: list[dict[str, Any]] = []

    heading = str(note.get("heading") or "").strip()
    if heading:
        blocks.append(
            {
                "object": "block",
                "type": "heading_2",
                "heading_2": {"rich_text": _rich_text(heading[:200])},
            }
        )

    summary = str(note.get("summary") or "").strip()
    if summary:
        blocks.append(
            {
                "object": "block",
                "type": "callout",
                "callout": {
                    "rich_text": _rich_text(summary[:1800]),
                    "icon": {"type": "emoji", "emoji": "💡"},
                },
            }
        )

    paragraph = str(note.get("paragraph") or "").strip()
    if paragraph:
        blocks.append(
            {
                "object": "block",
                "type": "paragraph",
                "paragraph": {"rich_text": _rich_text(paragraph[:1800])},
            }
        )

    bullets = note.get("bullets") or []
    if isinstance(bullets, list):
        for item in bullets[:12]:
            text = str(item or "").strip()
            if text:
                blocks.append(
                    {
                        "object": "block",
                        "type": "bulleted_list_item",
                        "bulleted_list_item": {"rich_text": _rich_text(text[:1000])},
                    }
                )

    comparison = note.get("comparison")
    if isinstance(comparison, dict):
        headers = comparison.get("headers") or []
        rows = comparison.get("rows") or []
        if isinstance(headers, list) and len(headers) >= 2 and isinstance(rows, list) and rows:
            col_count = min(len(headers), 4)
            table_rows = [
                {
                    "object": "block",
                    "type": "table_row",
                    "table_row": {
                        "cells": [_rich_text(str(h)[:300]) for h in headers[:col_count]]
                    },
                }
            ]
            for row in rows[:10]:
                if not isinstance(row, list):
                    continue
                padded = list(row[:col_count]) + [""] * max(0, col_count - len(row))
                table_rows.append(
                    {
                        "object": "block",
                        "type": "table_row",
                        "table_row": {
                            "cells": [_rich_text(str(cell)[:400]) for cell in padded]
                        },
                    }
                )
            blocks.append(
                {
                    "object": "block",
                    "type": "table",
                    "table": {
                        "table_width": col_count,
                        "has_column_header": True,
                        "has_row_header": False,
                        "children": table_rows,
                    },
                }
            )

    code_items = note.get("code_blocks")
    if not code_items and isinstance(note.get("code"), dict):
        code_items = [note["code"]]
    if isinstance(code_items, list):
        for code in code_items[:3]:
            if not isinstance(code, dict):
                continue
            code_text = str(code.get("content") or "").strip()
            if not code_text:
                continue
            lang = _normalize_code_language(code.get("language"))
            blocks.append(
                {
                    "object": "block",
                    "type": "code",
                    "code": {
                        "rich_text": _rich_text(code_text[:1900]),
                        "language": lang,
                    },
                }
            )

    return blocks


async def append_structured_note(
    access_token: str, page_id: str, note: dict[str, Any]
) -> list[dict[str, Any]]:
    children = build_notion_blocks_from_note(note)
    if not children:
        return []

    async with _http_client() as client:
        res = await client.patch(
            f"{NOTION_API_BASE}/blocks/{page_id}/children",
            headers=_notion_headers(access_token),
            json={"children": children},
        )
        res.raise_for_status()
        created_raw = res.json().get("results", [])

    created: list[dict[str, Any]] = []
    for raw in created_raw:
        item = _simplify_block(raw)
        if item:
            created.append(item)
    return created


async def delete_blocks(access_token: str, block_ids: list[str]) -> None:
    if not block_ids:
        return
    async with _http_client() as client:
        for bid in block_ids:
            try:
                await client.delete(
                    f"{NOTION_API_BASE}/blocks/{bid}",
                    headers=_notion_headers(access_token),
                )
            except Exception as exc:
                logger.warning("Failed to delete Notion block %s: %s", bid, exc)

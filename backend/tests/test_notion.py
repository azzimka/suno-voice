from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from app.config import settings
from app.database import Database
from app.services.notion_copilot import looks_like_notion_intent
from app.services.notion_service import (
    build_notion_blocks_from_note,
    build_oauth_state,
    verify_oauth_state,
)


def test_notion_oauth_state_roundtrip_and_tamper(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "NOTION_CLIENT_SECRET", "test-secret-123")
    state = build_oauth_state(
        user_id="user_42",
        frontend_origin="http://localhost:8000",
        redirect_uri="http://localhost:8000/api/notion/callback",
    )
    verified = verify_oauth_state(state)
    assert verified is not None
    assert verified["uid"] == "user_42"
    assert verified["redirect_uri"] == "http://localhost:8000/api/notion/callback"

    assert verify_oauth_state(state + "tampered") is None


def test_build_notion_blocks_from_structured_note():
    blocks = build_notion_blocks_from_note(
        {
            "heading": "Declarative vs Imperative",
            "summary": "Imperative specifies HOW; declarative specifies WHAT.",
            "bullets": ["Imperative mutates state step-by-step", "Declarative describes target output"],
            "comparison": {
                "headers": ["Aspect", "Imperative", "Declarative"],
                "rows": [["Focus", "How", "What"], ["Example", "for loop", "Array.map / SQL"]],
            },
            "code_blocks": [{"language": "js", "content": "const doubled = nums.map(n => n * 2);"}],
        }
    )
    types = [b["type"] for b in blocks]
    assert types == [
        "heading_2",
        "callout",
        "bulleted_list_item",
        "bulleted_list_item",
        "table",
        "code",
    ]
    assert blocks[-1]["code"]["language"] == "javascript"
    assert blocks[4]["table"]["table_width"] == 3
    assert len(blocks[4]["table"]["children"]) == 3


def test_looks_like_notion_intent_english_and_russian():
    assert looks_like_notion_intent("Save this comparison to my notebook") is True
    assert looks_like_notion_intent("Write this down in Notion") is True
    assert looks_like_notion_intent("Запиши это в наш блокнот с примером") is True
    assert looks_like_notion_intent("Поправь последний пример на SQL") is True
    assert looks_like_notion_intent("Hey, how are you doing today?") is False


def test_sqlite_notion_connection_and_chat_page_link(tmp_path: Path):
    async def _run():
        test_db = Database(db_path=tmp_path / "notion_test.db")
        await test_db.init()

        chat = await test_db.create_chat(
            {"role_name": "CS Mentor", "role_qualities": "Patient coding mentor"},
            user_id="u1",
        )
        assert chat["notion_page_id"] == ""

        await test_db.upsert_notion_connection(
            "u1",
            {
                "access_token": "tok_abc",
                "workspace_id": "ws_1",
                "workspace_name": "Main Notion",
            },
        )
        conn = await test_db.get_notion_connection("u1")
        assert conn is not None
        assert conn["workspace_name"] == "Main Notion"

        linked = await test_db.update_chat(
            chat["id"],
            {
                "notion_page_id": "page_123",
                "notion_page_title": "Programming Notes",
                "notion_page_url": "https://www.notion.so/page_123",
            },
            user_id="u1",
        )
        assert linked is not None
        assert linked["notion_page_id"] == "page_123"
        assert linked["notion_page_title"] == "Programming Notes"

        await test_db.delete_notion_connection("u1")
        assert await test_db.get_notion_connection("u1") is None
        unlinked = await test_db.get_chat(chat["id"], user_id="u1")
        assert unlinked is not None
        assert unlinked["notion_page_id"] == ""

    asyncio.run(_run())

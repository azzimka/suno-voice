from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import aiosqlite

from .config import settings


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or settings.DB_PATH

    async def connect(self) -> aiosqlite.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = await aiosqlite.connect(str(self.db_path))
        conn.row_factory = aiosqlite.Row
        await conn.execute("PRAGMA journal_mode=WAL;")
        await conn.execute("PRAGMA foreign_keys=ON;")
        await conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    async def init(self) -> None:
        conn = await self.connect()
        try:
            await conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS chats (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'local',
                    role_name TEXT NOT NULL,
                    role_qualities TEXT NOT NULL,
                    role_tone TEXT NOT NULL DEFAULT '',
                    extra_rules TEXT NOT NULL DEFAULT '',
                    voice TEXT NOT NULL DEFAULT 'troy',
                    model TEXT NOT NULL DEFAULT 'openai/gpt-oss-120b',
                    icon_key TEXT NOT NULL DEFAULT 'spark',
                    notion_page_id TEXT NOT NULL DEFAULT '',
                    notion_page_title TEXT NOT NULL DEFAULT '',
                    notion_page_url TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    chat_id TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_messages_chat_created
                    ON messages(chat_id, created_at);

                CREATE TABLE IF NOT EXISTS chat_memories (
                    id TEXT PRIMARY KEY,
                    chat_id TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'context',
                    fact TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_memories_chat
                    ON chat_memories(chat_id, updated_at);

                CREATE TABLE IF NOT EXISTS notion_connections (
                    user_id TEXT PRIMARY KEY,
                    access_token TEXT NOT NULL,
                    workspace_id TEXT NOT NULL DEFAULT '',
                    workspace_name TEXT NOT NULL DEFAULT '',
                    workspace_icon TEXT NOT NULL DEFAULT '',
                    bot_id TEXT NOT NULL DEFAULT '',
                    owner_email TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );
                """
            )
            cur = await conn.execute("PRAGMA table_info(chats)")
            cols = {row["name"] for row in await cur.fetchall()}
            if "user_id" not in cols:
                await conn.execute(
                    "ALTER TABLE chats ADD COLUMN user_id TEXT NOT NULL DEFAULT 'local'"
                )
            if "notion_page_id" not in cols:
                await conn.execute(
                    "ALTER TABLE chats ADD COLUMN notion_page_id TEXT NOT NULL DEFAULT ''"
                )
            if "notion_page_title" not in cols:
                await conn.execute(
                    "ALTER TABLE chats ADD COLUMN notion_page_title TEXT NOT NULL DEFAULT ''"
                )
            if "notion_page_url" not in cols:
                await conn.execute(
                    "ALTER TABLE chats ADD COLUMN notion_page_url TEXT NOT NULL DEFAULT ''"
                )
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_chats_user_updated ON chats(user_id, updated_at DESC)"
            )
            await conn.commit()
        finally:
            await conn.close()

    # ---------- Chats ----------

    async def list_chats(self, user_id: str = "local") -> list[dict[str, Any]]:
        conn = await self.connect()
        try:
            cur = await conn.execute(
                """
                SELECT c.*,
                    (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS message_count,
                    (SELECT COUNT(*) FROM chat_memories cm WHERE cm.chat_id = c.id) AS memory_count
                FROM chats c
                WHERE c.user_id = ?
                ORDER BY c.updated_at DESC
                """,
                (user_id,),
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]
        finally:
            await conn.close()

    async def get_chat(self, chat_id: str, user_id: str | None = None) -> dict[str, Any] | None:
        conn = await self.connect()
        try:
            if user_id is not None:
                cur = await conn.execute(
                    """
                    SELECT c.*,
                        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS message_count,
                        (SELECT COUNT(*) FROM chat_memories cm WHERE cm.chat_id = c.id) AS memory_count
                    FROM chats c
                    WHERE c.id = ? AND c.user_id = ?
                    """,
                    (chat_id, user_id),
                )
            else:
                cur = await conn.execute(
                    """
                    SELECT c.*,
                        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS message_count,
                        (SELECT COUNT(*) FROM chat_memories cm WHERE cm.chat_id = c.id) AS memory_count
                    FROM chats c
                    WHERE c.id = ?
                    """,
                    (chat_id,),
                )
            row = await cur.fetchone()
            return dict(row) if row else None
        finally:
            await conn.close()

    async def create_chat(self, data: dict[str, Any], user_id: str = "local") -> dict[str, Any]:
        chat_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        conn = await self.connect()
        try:
            await conn.execute(
                """
                INSERT INTO chats (
                    id, user_id, role_name, role_qualities, role_tone, extra_rules,
                    voice, model, icon_key, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    chat_id,
                    user_id,
                    data["role_name"].strip(),
                    data["role_qualities"].strip(),
                    data.get("role_tone", "").strip(),
                    data.get("extra_rules", "").strip(),
                    data.get("voice", "troy"),
                    data.get("model", settings.DEFAULT_LLM_MODEL),
                    data.get("icon_key", "spark"),
                    now,
                    now,
                ),
            )
            await conn.commit()
        finally:
            await conn.close()
        created = await self.get_chat(chat_id, user_id=user_id)
        assert created is not None
        return created

    async def update_chat(
        self, chat_id: str, patch: dict[str, Any], user_id: str | None = None
    ) -> dict[str, Any] | None:
        allowed = {
            "role_name",
            "role_qualities",
            "role_tone",
            "extra_rules",
            "voice",
            "model",
            "icon_key",
            "notion_page_id",
            "notion_page_title",
            "notion_page_url",
        }
        updates = {
            k: (v.strip() if isinstance(v, str) else v)
            for k, v in patch.items()
            if k in allowed and v is not None
        }
        if not updates:
            return await self.get_chat(chat_id, user_id=user_id)

        updates["updated_at"] = _utc_now()
        cols = ", ".join(f"{k} = ?" for k in updates)

        conn = await self.connect()
        try:
            if user_id is not None:
                values = list(updates.values()) + [chat_id, user_id]
                cur = await conn.execute(
                    f"UPDATE chats SET {cols} WHERE id = ? AND user_id = ?", values
                )
            else:
                values = list(updates.values()) + [chat_id]
                cur = await conn.execute(f"UPDATE chats SET {cols} WHERE id = ?", values)
            await conn.commit()
            if cur.rowcount == 0:
                return None
        finally:
            await conn.close()
        return await self.get_chat(chat_id, user_id=user_id)

    async def delete_chat(self, chat_id: str, user_id: str | None = None) -> bool:
        conn = await self.connect()
        try:
            if user_id is not None:
                cur = await conn.execute(
                    "DELETE FROM chats WHERE id = ? AND user_id = ?", (chat_id, user_id)
                )
            else:
                cur = await conn.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
            await conn.commit()
            return cur.rowcount > 0
        finally:
            await conn.close()

    async def touch_chat(self, chat_id: str) -> None:
        conn = await self.connect()
        try:
            await conn.execute(
                "UPDATE chats SET updated_at = ? WHERE id = ?",
                (_utc_now(), chat_id),
            )
            await conn.commit()
        finally:
            await conn.close()

    # ---------- Messages ----------

    async def list_messages(self, chat_id: str, limit: int | None = None) -> list[dict[str, Any]]:
        conn = await self.connect()
        try:
            if limit is not None:
                cur = await conn.execute(
                    """
                    SELECT * FROM (
                        SELECT id, chat_id, role, content, created_at
                        FROM messages
                        WHERE chat_id = ?
                        ORDER BY created_at DESC
                        LIMIT ?
                    ) sub
                    ORDER BY created_at ASC
                    """,
                    (chat_id, limit),
                )
            else:
                cur = await conn.execute(
                    """
                    SELECT id, chat_id, role, content, created_at
                    FROM messages
                    WHERE chat_id = ?
                    ORDER BY created_at ASC
                    """,
                    (chat_id,),
                )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]
        finally:
            await conn.close()

    async def add_message(self, chat_id: str, role: str, content: str) -> dict[str, Any]:
        msg_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        conn = await self.connect()
        try:
            await conn.execute(
                """
                INSERT INTO messages (id, chat_id, role, content, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (msg_id, chat_id, role, content.strip(), now),
            )
            await conn.execute(
                "UPDATE chats SET updated_at = ? WHERE id = ?",
                (now, chat_id),
            )
            await conn.commit()
        finally:
            await conn.close()
        return {
            "id": msg_id,
            "chat_id": chat_id,
            "role": role,
            "content": content.strip(),
            "created_at": now,
        }

    async def clear_messages(self, chat_id: str) -> None:
        conn = await self.connect()
        try:
            await conn.execute("DELETE FROM messages WHERE chat_id = ?", (chat_id,))
            await conn.execute(
                "UPDATE chats SET updated_at = ? WHERE id = ?",
                (_utc_now(), chat_id),
            )
            await conn.commit()
        finally:
            await conn.close()

    # ---------- Memories ----------

    async def list_memories(self, chat_id: str) -> list[dict[str, Any]]:
        conn = await self.connect()
        try:
            cur = await conn.execute(
                """
                SELECT id, chat_id, category, fact, created_at, updated_at
                FROM chat_memories
                WHERE chat_id = ?
                ORDER BY updated_at DESC
                """,
                (chat_id,),
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]
        finally:
            await conn.close()

    async def add_memory(self, chat_id: str, category: str, fact: str) -> dict[str, Any]:
        mem_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        clean_cat = (category or "context").strip().lower()[:40]
        clean_fact = fact.strip()[:320]
        conn = await self.connect()
        try:
            await conn.execute(
                """
                INSERT INTO chat_memories (id, chat_id, category, fact, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (mem_id, chat_id, clean_cat, clean_fact, now, now),
            )
            await conn.commit()
        finally:
            await conn.close()
        return {
            "id": mem_id,
            "chat_id": chat_id,
            "category": clean_cat,
            "fact": clean_fact,
            "created_at": now,
            "updated_at": now,
        }

    async def update_memory(
        self,
        memory_id: str,
        category: str | None = None,
        fact: str | None = None,
        user_id: str | None = None,
    ) -> dict[str, Any] | None:
        updates: dict[str, Any] = {}
        if category is not None:
            updates["category"] = category.strip().lower()[:40]
        if fact is not None:
            updates["fact"] = fact.strip()[:320]
        if not updates:
            return None
        updates["updated_at"] = _utc_now()
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn = await self.connect()
        try:
            if user_id is not None:
                values = list(updates.values()) + [memory_id, user_id]
                cur = await conn.execute(
                    f"""
                    UPDATE chat_memories
                    SET {cols}
                    WHERE id = ? AND chat_id IN (SELECT id FROM chats WHERE user_id = ?)
                    """,
                    values,
                )
            else:
                values = list(updates.values()) + [memory_id]
                cur = await conn.execute(
                    f"UPDATE chat_memories SET {cols} WHERE id = ?", values
                )
            await conn.commit()
            if cur.rowcount == 0:
                return None
            cur2 = await conn.execute(
                "SELECT id, chat_id, category, fact, created_at, updated_at FROM chat_memories WHERE id = ?",
                (memory_id,),
            )
            row = await cur2.fetchone()
            return dict(row) if row else None
        finally:
            await conn.close()

    async def delete_memory(self, memory_id: str, user_id: str | None = None) -> bool:
        conn = await self.connect()
        try:
            if user_id is not None:
                cur = await conn.execute(
                    """
                    DELETE FROM chat_memories
                    WHERE id = ? AND chat_id IN (SELECT id FROM chats WHERE user_id = ?)
                    """,
                    (memory_id, user_id),
                )
            else:
                cur = await conn.execute("DELETE FROM chat_memories WHERE id = ?", (memory_id,))
            await conn.commit()
            return cur.rowcount > 0
        finally:
            await conn.close()

    async def clear_memories(self, chat_id: str) -> None:
        conn = await self.connect()
        try:
            await conn.execute("DELETE FROM chat_memories WHERE chat_id = ?", (chat_id,))
            await conn.commit()
        finally:
            await conn.close()

    # ---------- Notion Connections ----------

    async def get_notion_connection(self, user_id: str = "local") -> dict[str, Any] | None:
        conn = await self.connect()
        try:
            cur = await conn.execute(
                """
                SELECT user_id, access_token, workspace_id, workspace_name,
                       workspace_icon, bot_id, owner_email, updated_at
                FROM notion_connections
                WHERE user_id = ?
                """,
                (user_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else None
        finally:
            await conn.close()

    async def upsert_notion_connection(
        self, user_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        now = _utc_now()
        record = {
            "user_id": user_id,
            "access_token": str(data.get("access_token") or ""),
            "workspace_id": str(data.get("workspace_id") or ""),
            "workspace_name": str(data.get("workspace_name") or ""),
            "workspace_icon": str(data.get("workspace_icon") or ""),
            "bot_id": str(data.get("bot_id") or ""),
            "owner_email": str(data.get("owner_email") or ""),
            "updated_at": now,
        }
        conn = await self.connect()
        try:
            await conn.execute(
                """
                INSERT INTO notion_connections (
                    user_id, access_token, workspace_id, workspace_name,
                    workspace_icon, bot_id, owner_email, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    access_token = excluded.access_token,
                    workspace_id = excluded.workspace_id,
                    workspace_name = excluded.workspace_name,
                    workspace_icon = excluded.workspace_icon,
                    bot_id = excluded.bot_id,
                    owner_email = excluded.owner_email,
                    updated_at = excluded.updated_at
                """,
                (
                    record["user_id"],
                    record["access_token"],
                    record["workspace_id"],
                    record["workspace_name"],
                    record["workspace_icon"],
                    record["bot_id"],
                    record["owner_email"],
                    record["updated_at"],
                ),
            )
            await conn.commit()
        finally:
            await conn.close()
        return record

    async def delete_notion_connection(self, user_id: str = "local") -> bool:
        conn = await self.connect()
        try:
            cur = await conn.execute(
                "DELETE FROM notion_connections WHERE user_id = ?", (user_id,)
            )
            await conn.execute(
                """
                UPDATE chats
                SET notion_page_id = '', notion_page_title = '', notion_page_url = ''
                WHERE user_id = ?
                """,
                (user_id,),
            )
            await conn.commit()
            return cur.rowcount > 0
        finally:
            await conn.close()


if settings.DB_BACKEND == "firestore":
    from .firestore_db import FirestoreDatabase

    db: Database | FirestoreDatabase = FirestoreDatabase()
else:
    db = Database()

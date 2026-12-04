from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from .auth import get_firebase_app
from .config import settings


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class FirestoreDatabase:
    """Async Firestore backend using top-level collections (zero composite indexes required)."""

    def __init__(self, database_id: str | None = None) -> None:
        self.database_id = database_id or settings.FIRESTORE_DATABASE
        self._client: Any = None

    def _get_client(self) -> Any:
        if self._client is None:
            if settings.FIREBASE_SERVICE_ACCOUNT_JSON:
                from firebase_admin import firestore_async

                app = get_firebase_app()
                self._client = firestore_async.client(app=app, database_id=self.database_id)
            else:
                from google.cloud import firestore

                self._client = firestore.AsyncClient(database=self.database_id)
        return self._client

    async def init(self) -> None:
        self._get_client()

    async def _delete_by_chat_id(self, collection_name: str, chat_id: str) -> None:
        from google.cloud.firestore_v1.base_query import FieldFilter

        client = self._get_client()
        docs = [
            doc
            async for doc in client.collection(collection_name)
            .where(filter=FieldFilter("chat_id", "==", chat_id))
            .stream()
        ]
        for i in range(0, len(docs), 400):
            batch = client.batch()
            for doc in docs[i : i + 400]:
                batch.delete(doc.reference)
            await batch.commit()

    # ---------- Chats ----------

    async def list_chats(self, user_id: str = "local") -> list[dict[str, Any]]:
        from google.cloud.firestore_v1.base_query import FieldFilter

        client = self._get_client()
        chats = [
            doc.to_dict()
            async for doc in client.collection("chats")
            .where(filter=FieldFilter("user_id", "==", user_id))
            .stream()
        ]
        chats.sort(key=lambda c: c.get("updated_at", ""), reverse=True)
        return chats

    async def get_chat(self, chat_id: str, user_id: str | None = None) -> dict[str, Any] | None:
        client = self._get_client()
        snap = await client.collection("chats").document(chat_id).get()
        if not snap.exists:
            return None
        doc = snap.to_dict()
        if user_id is not None and doc.get("user_id", "local") != user_id:
            return None
        return doc

    async def create_chat(self, data: dict[str, Any], user_id: str = "local") -> dict[str, Any]:
        client = self._get_client()
        chat_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        doc = {
            "id": chat_id,
            "user_id": user_id,
            "role_name": data["role_name"].strip(),
            "role_qualities": data["role_qualities"].strip(),
            "role_tone": data.get("role_tone", "").strip(),
            "extra_rules": data.get("extra_rules", "").strip(),
            "voice": data.get("voice", "troy"),
            "model": data.get("model", settings.DEFAULT_LLM_MODEL),
            "icon_key": data.get("icon_key", "spark"),
            "notion_page_id": "",
            "notion_page_title": "",
            "notion_page_url": "",
            "message_count": 0,
            "memory_count": 0,
            "created_at": now,
            "updated_at": now,
        }
        await client.collection("chats").document(chat_id).set(doc)
        return doc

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
        existing = await self.get_chat(chat_id, user_id=user_id)
        if not existing:
            return None
        if not updates:
            return existing

        client = self._get_client()
        ref = client.collection("chats").document(chat_id)
        updates["updated_at"] = _utc_now()
        await ref.update(updates)
        updated = await ref.get()
        return updated.to_dict() if updated.exists else None

    async def delete_chat(self, chat_id: str, user_id: str | None = None) -> bool:
        existing = await self.get_chat(chat_id, user_id=user_id)
        if not existing:
            return False

        client = self._get_client()
        await self._delete_by_chat_id("messages", chat_id)
        await self._delete_by_chat_id("memories", chat_id)
        await client.collection("chats").document(chat_id).delete()
        return True

    async def touch_chat(self, chat_id: str) -> None:
        client = self._get_client()
        ref = client.collection("chats").document(chat_id)
        snap = await ref.get()
        if snap.exists:
            await ref.update({"updated_at": _utc_now()})

    # ---------- Messages ----------

    async def list_messages(self, chat_id: str, limit: int | None = None) -> list[dict[str, Any]]:
        from google.cloud.firestore_v1.base_query import FieldFilter

        client = self._get_client()
        rows = [
            doc.to_dict()
            async for doc in client.collection("messages")
            .where(filter=FieldFilter("chat_id", "==", chat_id))
            .stream()
        ]
        rows.sort(key=lambda m: m.get("created_at", ""))
        if limit is not None and limit > 0:
            return rows[-limit:]
        return rows

    async def add_message(self, chat_id: str, role: str, content: str) -> dict[str, Any]:
        from google.cloud import firestore

        client = self._get_client()
        msg_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        doc = {
            "id": msg_id,
            "chat_id": chat_id,
            "role": role,
            "content": content.strip(),
            "created_at": now,
        }
        await client.collection("messages").document(msg_id).set(doc)
        chat_ref = client.collection("chats").document(chat_id)
        chat_snap = await chat_ref.get()
        if chat_snap.exists:
            await chat_ref.update(
                {
                    "updated_at": now,
                    "message_count": firestore.Increment(1),
                }
            )
        return doc

    async def clear_messages(self, chat_id: str) -> None:
        client = self._get_client()
        await self._delete_by_chat_id("messages", chat_id)
        chat_ref = client.collection("chats").document(chat_id)
        chat_snap = await chat_ref.get()
        if chat_snap.exists:
            await chat_ref.update({"updated_at": _utc_now(), "message_count": 0})

    # ---------- Memories ----------

    async def list_memories(self, chat_id: str) -> list[dict[str, Any]]:
        from google.cloud.firestore_v1.base_query import FieldFilter

        client = self._get_client()
        rows = [
            doc.to_dict()
            async for doc in client.collection("memories")
            .where(filter=FieldFilter("chat_id", "==", chat_id))
            .stream()
        ]
        rows.sort(key=lambda m: m.get("updated_at", ""), reverse=True)
        return rows

    async def add_memory(self, chat_id: str, category: str, fact: str) -> dict[str, Any]:
        from google.cloud import firestore

        client = self._get_client()
        mem_id = uuid.uuid4().hex[:12]
        now = _utc_now()
        clean_cat = (category or "context").strip().lower()[:40]
        clean_fact = fact.strip()[:320]
        doc = {
            "id": mem_id,
            "chat_id": chat_id,
            "category": clean_cat,
            "fact": clean_fact,
            "created_at": now,
            "updated_at": now,
        }
        await client.collection("memories").document(mem_id).set(doc)
        chat_ref = client.collection("chats").document(chat_id)
        chat_snap = await chat_ref.get()
        if chat_snap.exists:
            await chat_ref.update({"memory_count": firestore.Increment(1)})
        return doc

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

        client = self._get_client()
        ref = client.collection("memories").document(memory_id)
        snap = await ref.get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if user_id is not None:
            chat = await self.get_chat(str(data.get("chat_id", "")), user_id=user_id)
            if not chat:
                return None

        updates["updated_at"] = _utc_now()
        await ref.update(updates)
        updated = await ref.get()
        return updated.to_dict() if updated.exists else None

    async def delete_memory(self, memory_id: str, user_id: str | None = None) -> bool:
        from google.cloud import firestore

        client = self._get_client()
        ref = client.collection("memories").document(memory_id)
        snap = await ref.get()
        if not snap.exists:
            return False

        data = snap.to_dict() or {}
        chat_id = data.get("chat_id")
        if user_id is not None:
            chat = await self.get_chat(str(chat_id or ""), user_id=user_id)
            if not chat:
                return False

        await ref.delete()
        if chat_id:
            chat_ref = client.collection("chats").document(chat_id)
            chat_snap = await chat_ref.get()
            if chat_snap.exists:
                current = (chat_snap.to_dict() or {}).get("memory_count", 0)
                if current > 0:
                    await chat_ref.update({"memory_count": firestore.Increment(-1)})
        return True

    async def clear_memories(self, chat_id: str) -> None:
        client = self._get_client()
        await self._delete_by_chat_id("memories", chat_id)
        chat_ref = client.collection("chats").document(chat_id)
        chat_snap = await chat_ref.get()
        if chat_snap.exists:
            await chat_ref.update({"memory_count": 0})

    # ---------- Notion Connections ----------

    async def get_notion_connection(self, user_id: str = "local") -> dict[str, Any] | None:
        client = self._get_client()
        snap = await client.collection("notion_connections").document(user_id).get()
        if not snap.exists:
            return None
        return snap.to_dict()

    async def upsert_notion_connection(
        self, user_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        client = self._get_client()
        record = {
            "user_id": user_id,
            "access_token": str(data.get("access_token") or ""),
            "workspace_id": str(data.get("workspace_id") or ""),
            "workspace_name": str(data.get("workspace_name") or ""),
            "workspace_icon": str(data.get("workspace_icon") or ""),
            "bot_id": str(data.get("bot_id") or ""),
            "owner_email": str(data.get("owner_email") or ""),
            "updated_at": _utc_now(),
        }
        await client.collection("notion_connections").document(user_id).set(record)
        return record

    async def delete_notion_connection(self, user_id: str = "local") -> bool:
        from google.cloud.firestore_v1.base_query import FieldFilter

        client = self._get_client()
        ref = client.collection("notion_connections").document(user_id)
        snap = await ref.get()
        existed = snap.exists
        if existed:
            await ref.delete()

        docs = [
            doc
            async for doc in client.collection("chats")
            .where(filter=FieldFilter("user_id", "==", user_id))
            .stream()
        ]
        for i in range(0, len(docs), 400):
            batch = client.batch()
            for doc in docs[i : i + 400]:
                batch.update(
                    doc.reference,
                    {"notion_page_id": "", "notion_page_title": "", "notion_page_url": ""},
                )
            await batch.commit()
        return existed

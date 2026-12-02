from pathlib import Path
from fastapi.testclient import TestClient

from app.main import app
from app.database import db


def test_chat_and_memory_crud(tmp_path: Path):
    db.db_path = tmp_path / "test_sona.db"

    with TestClient(app) as client:
        # Health & meta
        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_meta = client.get("/api/meta")
        assert r_meta.status_code == 200
        meta = r_meta.json()
        assert len(meta["voices"]) == 6
        assert len(meta["models"]) >= 2

        # Create custom role chat
        r_create = client.post(
            "/api/chats",
            json={
                "role_name": "Product Strategist",
                "role_qualities": "Sharp startup advisor who challenges weak assumptions.",
                "role_tone": "Direct, concise, warm",
                "extra_rules": "Always ask one probing follow-up question.",
                "voice": "daniel",
                "model": "openai/gpt-oss-120b",
                "icon_key": "compass",
            },
        )
        assert r_create.status_code == 201
        chat = r_create.json()["chat"]
        chat_id = chat["id"]
        assert chat["role_name"] == "Product Strategist"
        assert chat["voice"] == "daniel"

        # Update chat role
        r_patch = client.patch(
            f"/api/chats/{chat_id}",
            json={"role_tone": "Calm and Socratic", "voice": "hannah"},
        )
        assert r_patch.status_code == 200
        assert r_patch.json()["chat"]["voice"] == "hannah"

        # Add, update, list, delete memories
        r_mem = client.post(
            f"/api/chats/{chat_id}/memories",
            json={"category": "goal", "fact": "User is building a voice AI product called Sona."},
        )
        assert r_mem.status_code == 201
        mem_id = r_mem.json()["memory"]["id"]

        r_mem_patch = client.patch(
            f"/api/memories/{mem_id}",
            json={"fact": "User is building Sona in Apple Liquid Glass style."},
        )
        assert r_mem_patch.status_code == 200
        assert "Liquid Glass" in r_mem_patch.json()["memory"]["fact"]

        r_get = client.get(f"/api/chats/{chat_id}")
        assert r_get.status_code == 200
        assert len(r_get.json()["memories"]) == 1

        r_del_mem = client.delete(f"/api/memories/{mem_id}")
        assert r_del_mem.status_code == 200

        r_del_chat = client.delete(f"/api/chats/{chat_id}")
        assert r_del_chat.status_code == 200
        assert client.get(f"/api/chats/{chat_id}").status_code == 404

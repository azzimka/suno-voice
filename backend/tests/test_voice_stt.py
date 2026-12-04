import asyncio
import io
import struct
import wave
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from fastapi.testclient import TestClient

from app.database import db
from app.main import app


def wav_with_level(level: int) -> bytes:
    audio = io.BytesIO()
    with wave.open(audio, "wb") as wav:
        wav.setparams((1, 2, 16_000, 0, "NONE", "not compressed"))
        wav.writeframes(struct.pack("<h", level) * 8000)
    return audio.getvalue()


def test_live_and_final_stt_use_large_v3_and_keep_short_speech(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "db_path", tmp_path / "voice.db")
    create_transcription = AsyncMock(side_effect=[
        SimpleNamespace(text="Thank you."),
        RuntimeError("Preview unavailable"),
        SimpleNamespace(text="Bye."),
    ])
    groq = SimpleNamespace(
        audio=SimpleNamespace(transcriptions=SimpleNamespace(create=create_transcription)),
    )
    monkeypatch.setattr("app.services.stt.get_groq_client", lambda: groq)

    async def hold_reply(*args, input_source):
        assert input_source == "voice"
        await asyncio.Future()
        yield ""

    monkeypatch.setattr("app.routes.voice_ws.stream_llm_reply", hold_reply)

    with TestClient(app) as client:
        result = client.post("/api/chats", json={"role_name": "Test", "role_qualities": "Test"})
        assert result.status_code == 201
        chat_id = result.json()["chat"]["id"]

        def preview(audio: bytes):
            return client.post("/api/transcribe-live", files={"file": ("live.wav", audio, "audio/wav")})

        silence = wav_with_level(0)
        speech = wav_with_level(1200)
        assert preview(silence).json() == {"text": ""}
        create_transcription.assert_not_awaited()
        assert preview(speech).json() == {"text": "Thank you."}
        assert preview(speech).status_code == 502

        with client.websocket_connect(f"/ws/chat/{chat_id}") as ws:
            assert ws.receive_json()["type"] == "ready"
            turn_id = str(uuid4())
            ws.send_bytes(b"SONA" + turn_id.encode("ascii") + speech)
            ws.send_json({"type": "interrupt", "turn_id": str(uuid4())})
            assert ws.receive_json() == {"type": "state", "status": "transcribing", "turn_id": turn_id}
            accepted = ws.receive_json()
            assert accepted["type"] == "user_transcript_final"
            assert accepted["turn_id"] == turn_id
            assert accepted["message"]["content"] == "Bye."
            assert ws.receive_json() == {"type": "state", "status": "thinking", "turn_id": turn_id}

            ws.send_json({"type": "interrupt", "turn_id": turn_id})
            silent_turn = str(uuid4())
            ws.send_bytes(b"SONA" + silent_turn.encode("ascii") + silence)
            assert ws.receive_json() == {"type": "state", "status": "transcribing", "turn_id": silent_turn}
            assert ws.receive_json() == {"type": "state", "status": "idle", "turn_id": silent_turn}

            ws.send_json({"type": "interrupt"})
            assert ws.receive_json() == {"type": "state", "status": "idle"}

        assert [m["content"] for m in client.get(f"/api/chats/{chat_id}").json()["messages"]] == ["Bye."]

    assert create_transcription.await_count == 3
    for call in create_transcription.await_args_list:
        assert call.kwargs["model"] == "whisper-large-v3"
        assert call.kwargs["language"] == "en"
        assert call.kwargs["file"] == ("speech.wav", speech)


def test_llm_gets_current_input_source_after_switching_between_voice_and_text(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "db_path", tmp_path / "input-source.db")
    question = "Can you hear me?"

    async def empty_reply():
        for chunk in ():
            yield chunk

    create_completion = AsyncMock(side_effect=lambda **kwargs: empty_reply())
    monkeypatch.setattr(
        "app.services.llm.get_groq_client",
        lambda: SimpleNamespace(chat=SimpleNamespace(
            completions=SimpleNamespace(create=create_completion),
        )),
    )
    monkeypatch.setattr(
        "app.routes.voice_ws.transcribe_audio", AsyncMock(return_value=question),
    )

    with TestClient(app) as client:
        result = client.post("/api/chats", json={"role_name": "Test", "role_qualities": "Test"})
        chat_id = result.json()["chat"]["id"]

        with client.websocket_connect(f"/ws/chat/{chat_id}") as ws:
            assert ws.receive_json()["type"] == "ready"
            for source in ("voice", "text", "voice"):
                turn_id = str(uuid4())
                if source == "voice":
                    ws.send_bytes(b"SONA" + turn_id.encode("ascii") + wav_with_level(1200))
                    assert ws.receive_json()["status"] == "transcribing"
                else:
                    ws.send_json({"type": "text_input", "text": question, "turn_id": turn_id})

                assert ws.receive_json()["type"] == "user_transcript_final"
                assert ws.receive_json()["status"] == "thinking"
                assert ws.receive_json() == {"type": "state", "status": "idle", "turn_id": turn_id}

    assert create_completion.await_count == 3
    for call, source in zip(create_completion.await_args_list, ("voice", "text", "voice"), strict=True):
        messages = call.kwargs["messages"]
        system = messages[0]["content"]
        assert ('The user spoke this turn through the microphone.' in system) == (source == "voice")
        assert ('This turn came through text input.' in system) == (source == "text")
        assert messages[-1] == {"role": "user", "content": question}


def test_stt_filters_quiet_distant_audio_and_whisper_hallucinations():
    from app.services.stt import extract_clean_transcript, has_audible_samples

    # Faint distant room noise below near-field PCM floor is rejected before Whisper
    assert has_audible_samples(wav_with_level(120)) is False
    assert has_audible_samples(wav_with_level(1200)) is True

    # High no_speech_prob hallucination (e.g. rustling / silence) is dropped
    hallucinated = SimpleNamespace(
        text="Thank you.",
        segments=[{"text": "Thank you.", "no_speech_prob": 0.84, "avg_logprob": -0.6, "compression_ratio": 1.0}],
    )
    assert extract_clean_transcript(hallucinated) == ""

    # Distant muffled voice with very low avg_logprob is dropped
    muffled = SimpleNamespace(
        text="something unclear",
        segments=[{"text": "something unclear", "no_speech_prob": 0.2, "avg_logprob": -1.35, "compression_ratio": 1.1}],
    )
    assert extract_clean_transcript(muffled) == ""

    # Pure YouTube/subtitle artifact is dropped
    subtitle_artifact = SimpleNamespace(
        text="Thanks for watching! Subtitles by Amara.org",
        segments=[{"text": "Thanks for watching! Subtitles by Amara.org", "no_speech_prob": 0.05, "avg_logprob": -0.2, "compression_ratio": 1.0}],
    )
    assert extract_clean_transcript(subtitle_artifact) == ""

    # Clear near-field spoken turn is preserved intact
    clear_speech = SimpleNamespace(
        text="Wait, why do you think that?",
        segments=[{"text": "Wait, why do you think that?", "no_speech_prob": 0.03, "avg_logprob": -0.18, "compression_ratio": 1.15}],
    )
    assert extract_clean_transcript(clear_speech) == "Wait, why do you think that?"


def test_deepgram_live_session_preserves_committed_words_and_flushes_utterances():
    from app.services.deepgram_stt import DeepgramLiveSession, build_deepgram_listen_url

    url = build_deepgram_listen_url(["Elon Musk!", "AI", "Elon Musk"])
    assert "model=nova-3" in url
    assert "interim_results=true" in url
    assert "keyterm=Elon+Musk" in url

    deltas: list[tuple[str, str]] = []
    finals: list[str] = []

    async def on_delta(committed: str, interim: str) -> None:
        deltas.append((committed, interim))

    async def on_final(text: str) -> None:
        finals.append(text)

    async def exercise() -> None:
        session = DeepgramLiveSession(on_transcript=on_delta, on_utterance_final=on_final)

        await session.handle_event({
            "type": "Results",
            "is_final": False,
            "speech_final": False,
            "channel": {"alternatives": [{"transcript": "Hey"}]},
        })
        await session.handle_event({
            "type": "Results",
            "is_final": True,
            "speech_final": False,
            "channel": {"alternatives": [{"transcript": "Hey Elon,"}]},
        })
        await session.handle_event({
            "type": "Results",
            "is_final": False,
            "speech_final": False,
            "channel": {"alternatives": [{"transcript": "how are"}]},
        })
        await session.handle_event({
            "type": "Results",
            "is_final": True,
            "speech_final": True,
            "channel": {"alternatives": [{"transcript": "how are you?"}]},
        })
        # Redundant UtteranceEnd after speech_final must not re-emit duplicate turn
        await session.handle_event({"type": "UtteranceEnd"})

        # Second turn flushed via UtteranceEnd
        await session.handle_event({
            "type": "Results",
            "is_final": True,
            "speech_final": False,
            "channel": {"alternatives": [{"transcript": "Tell me more"}]},
        })
        await session.handle_event({"type": "UtteranceEnd"})

        # Third turn committed without speech_final, then flushed via empty from_finalize ack
        await session.handle_event({
            "type": "Results",
            "is_final": True,
            "speech_final": False,
            "channel": {"alternatives": [{"transcript": "I have a lot of tasks."}]},
        })
        await session.handle_event({
            "type": "Results",
            "is_final": True,
            "speech_final": False,
            "from_finalize": True,
            "channel": {"alternatives": [{"transcript": ""}]},
        })

    asyncio.run(exercise())

    assert deltas == [
        ("", "Hey"),
        ("Hey Elon,", ""),
        ("Hey Elon,", "how are"),
        ("Hey Elon, how are you?", ""),
        ("Tell me more", ""),
        ("I have a lot of tasks.", ""),
    ]
    assert finals == ["Hey Elon, how are you?", "Tell me more", "I have a lot of tasks."]

from app.services.chunker import SpeechChunker, sanitize_for_speech, split_long_piece


def test_sanitize_removes_markdown():
    raw = "## Hello **world**!\n- Use `foo()` now.\n```py\nx=1\n```\nGreat."
    cleaned = sanitize_for_speech(raw)
    assert "**" not in cleaned
    assert "`" not in cleaned
    assert "#" not in cleaned
    assert "x=1" not in cleaned
    assert "Hello world!" in cleaned
    assert "Great." in cleaned


def test_split_long_piece_respects_180_limit():
    long_text = (
        "This is a very long spoken sentence without any early period, "
        "designed to test whether our streaming speech chunker splits clauses cleanly, "
        "respecting the strict 180 character limit required by Groq Orpheus without ever losing a single word."
    )
    parts = split_long_piece(long_text, max_chars=180)
    assert len(parts) >= 2
    assert all(0 < len(p) <= 180 for p in parts)
    assert "Groq Orpheus" in " ".join(parts)


def test_streaming_chunker_emits_fast_first_chunk_and_flushes_all():
    chunker = SpeechChunker(max_chars=180)
    tokens = [
        "That ", "makes ", "complete ", "sense. ",
        "Let's ", "focus ", "on ", "your ", "first ", "milestone ",
        "and ", "keep ", "the ", "scope ", "razor ", "sharp! ",
        "What ", "is ", "the ", "one ", "thing ", "blocking ", "you?"
    ]
    emitted: list[str] = []
    for tok in tokens:
        emitted.extend(chunker.feed(tok))
    emitted.extend(chunker.flush())

    assert len(emitted) >= 2
    assert all(0 < len(c) <= 180 for c in emitted)
    joined = " ".join(emitted)
    assert "That makes complete sense." in joined
    assert "blocking you?" in joined

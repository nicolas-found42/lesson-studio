"""Exercise the narration contract without requiring network access."""
import hashlib
import io
import json
import socket
import wave
from types import SimpleNamespace

import pytest

from render import model, voice


def test_download_is_verified_before_publish_and_cached(tmp_path, monkeypatch):
    monkeypatch.setenv("KOKORO_MODEL_DIR", str(tmp_path))
    monkeypatch.setattr(model, "DIGESTS", {"test": hashlib.sha256(b"correct").hexdigest()})
    responses = iter([b"invalid", b"correct"])
    monkeypatch.setattr(model, "urlopen", lambda url, timeout: io.BytesIO(next(responses)))
    with pytest.raises(RuntimeError, match="checksum"):
        model.prepare()
    assert not list(tmp_path.iterdir())
    model.prepare()
    assert (model.prepare() / "test").read_bytes() == b"correct"
    (tmp_path / "test").write_bytes(b"corrupt")
    with pytest.raises(RuntimeError, match="checksum"):
        model.prepare()


def test_word_timings_follow_written_numbers_across_pauses():
    parts = ["a", "bc de", "", "f"]
    marks = [SimpleNamespace(phoneme=c, start=i, end=i + 0.5) for i, c in enumerate("a bc def")]
    assert voice.word_times(["Pay", "$12", "—", "now."], parts, marks) == [
        {"w": "Pay", "t": 0, "d": 0.5},
        {"w": "$12", "t": 2, "d": 4.5},
        {"w": "now.", "t": 7, "d": 0.5},
    ]
    with pytest.raises(voice.NarrationError):
        voice.word_times(["Pay"], ["a"], [])


def test_rerender_only_reuses_complete_matching_recordings(tmp_path, monkeypatch):
    calls = []

    def record(text, name, speed, path):
        calls.append(text)
        path.write_bytes(b"pcm")
        return [{"w": text, "t": 0, "d": 1}]

    monkeypatch.setattr(voice, "record", record)
    paths = [str(tmp_path / f"{i}.wav") for i in range(2)]
    first = voice.speak_all(["one", "two"], "af_heart", 0.9, paths)
    assert voice.speak_all(["one", "two"], "af_heart", 0.9, paths) == first
    voice.speak_all(["one", "three"], "af_heart", 0.9, paths)
    assert calls == ["one", "two", "three"]
    voice.speak_all(["one", "three"], "bf_emma", 0.9, paths)
    voice.speak_all(["one", "three"], "bf_emma", 0.99, paths)
    assert len(calls) == 7
    (tmp_path / "0.wav").write_bytes(b"x")
    meta = tmp_path / "1.wav.json"
    meta.write_text(json.dumps({**json.loads(meta.read_text()), "engine": "old"}))
    voice.speak_all(["one", "three"], "bf_emma", 0.99, paths)
    assert len(calls) == 9


@pytest.mark.skipif(not (model.directory() / model.MODEL).exists(), reason="run python -m render.model first")
def test_offline_voice_covers_expanded_words_and_batch_joins(tmp_path, monkeypatch):
    def offline(*args):
        pytest.fail("local speech attempted a network connection")

    monkeypatch.setattr(socket.socket, "connect", offline)
    text = "Don't repeat the API fee of $34.50 on April 3rd. " * 12
    path = tmp_path / "voice.wav"
    words = voice.record(text, "af_heart", 0.9, path)
    assert [w["w"] for w in words] == text.split()
    with wave.open(str(path)) as wav:
        assert wav.getframerate() == 24000
        duration = wav.getnframes() / wav.getframerate()
    assert all(0 <= w["t"] < w["t"] + w["d"] <= duration for w in words)
    assert all(a["t"] + a["d"] <= b["t"] + 1e-6 for a, b in zip(words, words[1:]))


def test_slide_voice_override_rerecords_only_that_slide(tmp_path, monkeypatch):
    seen = []

    def record(text, name, speed, path):
        seen.append((text, name))
        path.write_bytes(b"wave")
        return [{"w": text, "t": 0, "d": 1}]

    monkeypatch.setattr(voice, "record", record)
    paths = [str(tmp_path / f"{n}.wav") for n in range(2)]
    voice.speak_all(["one", "two"], "af_heart", 0.9, paths)
    voice.speak_all(["one", "two"], ["af_heart", "bf_emma"], 0.9, paths)
    assert seen == [("one", "af_heart"), ("two", "af_heart"), ("two", "bf_emma")]

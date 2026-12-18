"""A person's own recording of a slide: validation, clean-up, word timings and how it joins the video."""
import os
import subprocess

import numpy as np
import pytest

from render import own_voice as ov
from render import voice as v


def tone_wav(path, parts, rate=16000):
    """A WAV of (seconds, loud) pieces: loud ones are a tone, quiet ones silence."""
    import wave

    chunks = []
    for secs, loud in parts:
        n = int(rate * secs)
        chunks.append((np.sin(np.arange(n) * 0.3) * 9000).astype(np.int16) if loud else np.zeros(n, dtype=np.int16))
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(np.concatenate(chunks).tobytes())


GOOD = "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/abcd1234abcd.webm"


def test_a_slide_without_a_recording_has_no_path():
    assert ov.recording_path({"narration": "x"}, 1) is None
    assert ov.recording_path({"recording": {"src": ""}}, 1) is None


def test_a_valid_address_gives_its_storage_path():
    assert ov.recording_path({"recording": {"src": ov.PREFIX + GOOD}}, 1) == GOOD


@pytest.mark.parametrize("src", ["https://evil.example/a.webm", ov.PREFIX + "../../x.webm", ov.PREFIX + "a/b/c.exe"])
def test_an_address_that_is_not_ours_is_refused_with_a_message_naming_the_slide(src):
    with pytest.raises(ov.VoiceError, match="slide 3"):
        ov.recording_path({"recording": {"src": src}}, 3)


def test_clean_up_trims_the_silence_at_both_ends_and_makes_a_wav(tmp_path):
    src = tmp_path / "in.wav"
    tone_wav(str(src), [(1.5, False), (2.0, True), (1.5, False)])
    out = str(tmp_path / "out.wav")
    ov.clean_up_recording(src.read_bytes(), "wav", out)
    length = len(ov._pcm(out)) / ov.RATE
    assert 1.9 < length < 2.6  # about the 2 s of sound, not the 5 s file


def test_a_file_that_is_not_audio_gives_a_clear_message(tmp_path):
    with pytest.raises(ov.VoiceError, match="couldn't be read"):
        ov.clean_up_recording(b"this is not audio at all" * 100, "webm", str(tmp_path / "o.wav"))


def test_pauses_between_sentences_set_the_sentence_times():
    x = np.concatenate([np.sin(np.arange(2 * 16000) * 0.3), np.zeros(8000), np.sin(np.arange(3 * 16000) * 0.3)]) * 0.3
    got = ov.sentence_lengths(x, ["Aaaa aaaa.", "Bbbb bbbb bbbb."])
    assert got is not None and abs(got[0] - 2.25) < 0.1 and abs(sum(got) - 5.5) < 0.02


def test_unclear_pauses_give_no_answer_so_the_whole_recording_is_spread_by_letters():
    x = np.sin(np.arange(5 * 16000) * 0.3) * 0.3
    assert ov.sentence_lengths(x, ["One.", "Two."]) is None


def test_words_share_each_sentence_by_letters():
    w = ov.word_timings(["Aa bbb.", "Cc."], [2.0, 1.0])
    assert [x["w"] for x in w] == ["Aa", "bbb", "Cc"]
    assert w[0]["t"] == 0 and w[2]["t"] == 2.0 and w[1]["t"] > w[0]["t"]


def test_prepare_cleans_each_recorded_slide_and_leaves_the_others_to_the_ai_voice(tmp_path):
    src = tmp_path / "rec.wav"
    tone_wav(str(src), [(0.5, False), (3.0, True), (0.5, False)])
    paths = [str(tmp_path / f"voice{i}.wav") for i in (1, 2)]
    open(paths[1] + ".json", "w").write("{}")  # an old AI recording's cache must not survive
    sections = [{"narration": "Hello there. Second bit."}, {"narration": "x", "recording": {"src": ov.PREFIX + GOOD.replace(".webm", ".wav")}}]
    sections[0], sections[1] = sections[1], sections[0]
    sections[0]["narration"] = "Hello there. Second bit."
    got = ov.prepare(sections, lambda p: src.read_bytes(), paths)
    assert list(got) == [0] and os.path.getsize(paths[0]) > 0 and [w["w"] for w in got[0]] == ["Hello", "there", "Second", "bit"]
    assert os.path.exists(paths[1] + ".json")  # slide 2 has no recording: untouched


def test_a_recording_that_cannot_be_downloaded_stops_the_video_with_a_clear_message(tmp_path):
    sections = [{"narration": "Hi.", "recording": {"src": ov.PREFIX + GOOD}}]
    with pytest.raises(ov.VoiceError, match="slide 1 couldn't be loaded"):
        ov.prepare(sections, lambda p: None, [str(tmp_path / "v.wav")])


def test_speak_all_skips_slides_that_have_their_own_recording(monkeypatch, tmp_path):
    spoken = []
    def fake_record(text, voice, speed, path):
        spoken.append(text)
        path.write_bytes(b"audio")
        return [{"t": 0, "d": 1, "w": "hi"}]

    monkeypatch.setattr(v, "record", fake_record)
    own = {0: [{"t": 0, "d": 1, "w": "mine"}]}
    timings = v.speak_all(["one", "two"], ["af_heart", "bm_george"], 0.9,
                          [str(tmp_path / "a.wav"), str(tmp_path / "b.wav")], own=own)
    assert spoken == ["two"] and timings[0] == own[0]

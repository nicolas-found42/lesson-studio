from render.config import DEFAULT_VOICE, VOICE_IDS


def test_default_voice_is_local_heart():
    assert DEFAULT_VOICE == "af_heart"
    assert DEFAULT_VOICE in VOICE_IDS

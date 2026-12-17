import pytest

from render.config import FADE, LEAD, OUTRO, PAUSE, PRE
from render.states import Entry, build_states, key_words
from render.timeline import build_timeline, norm, phrases, reveal_times, srt


def words(text: str, start: float = 0.0, per: float = 0.4):
    """Word timings for a sentence: each word `per` seconds long, back to back."""
    out, t = [], start
    for w in text.split():
        out.append({"t": t, "d": per * 0.9, "w": w})
        t += per
    return out


# ---------- key words ----------

def test_key_words_skip_short_and_common_words_and_cap_at_six():
    k = key_words({"title": "Why feedback fails", "body": "Your message gets lost when it is vague and late", "items": ["Speak clearly", "Stay brief"]})
    assert "feedback" in k and "fails" in k
    assert "your" not in k and "when" not in k and "and" not in k  # common or too short
    assert len(k) <= 6


def test_key_words_cope_with_missing_fields():
    assert key_words({}) == []
    assert key_words({"title": None, "body": None, "items": None}) == []


# ---------- states ----------

CARDS = [{"title": "Vague", "body": "Too vague to act on"}, {"title": "Late", "body": "Feedback arrives too late"}, {"title": "Long", "body": "Ten points means none stick"}]


def test_cover_and_bullets_are_one_picture_each_and_an_outro_follows():
    sections = [{"design": "cover", "heading": "T"}, {"design": "bullets", "heading": "Recap", "points": ["a"]}]
    states, entries, outro = build_states(sections, "My lesson")
    assert [len(e.states) for e in entries] == [1, 1]
    assert all(s.reveal is None for s in states[:2])
    assert outro == 2 and states[outro].content["heading"] == "Thanks for watching"
    assert states[outro].content["subtitle"] == "My lesson"
    assert states[outro].page == 3


def test_a_card_slide_gets_one_picture_per_card_plus_an_empty_start():
    states, entries, _ = build_states([{"design": "cover", "heading": "T"}, {"design": "cards", "heading": "H", "cards": CARDS}], "T")
    e = entries[1]
    assert [states[i].reveal for i in e.states] == [0, 1, 2, 3]
    assert e.reveals[0] == {"start": True}
    assert e.reveals[1]["card"] == 0 and "vague" in e.reveals[1]["words"]
    assert all(states[i].show_note is False for i in e.states)  # cards design has no tip


def test_a_checklist_with_a_tip_gets_a_final_tip_picture_and_hides_the_tip_until_then():
    sec = {"design": "checklists", "heading": "H", "cards": CARDS[:2], "note": "Say it face to face"}
    states, entries, _ = build_states([{"design": "cover", "heading": "T"}, sec], "T")
    e = entries[1]
    assert [states[i].reveal for i in e.states] == [0, 1, 2, 2]
    assert [states[i].show_note for i in e.states] == [False, False, False, True]
    assert e.reveals[-1].get("note") is True


def test_a_checklist_without_a_tip_has_no_tip_picture():
    sec = {"design": "checklists", "heading": "H", "cards": CARDS[:2], "note": "  "}
    states, entries, _ = build_states([{"design": "cover", "heading": "T"}, sec], "T")
    assert len(entries[1].states) == 3


def test_a_card_design_on_the_first_slide_or_with_no_cards_is_a_single_picture():
    states, entries, _ = build_states([{"design": "cards", "heading": "H", "cards": CARDS}, {"design": "cards", "heading": "H", "cards": []}], "T")
    assert [len(e.states) for e in entries] == [1, 1]


def test_request_omits_reveal_when_everything_shows():
    states, _, _ = build_states([{"design": "bullets", "heading": "H", "points": []}], "T")
    assert "reveal" not in states[0].request()
    states2, _, _ = build_states([{"design": "cover", "heading": "T"}, {"design": "cards", "heading": "H", "cards": CARDS}], "T")
    assert states2[1].request()["reveal"] == 0  # zero cards is a real value, not "missing"


# ---------- reveal times ----------

def test_a_card_appears_just_before_the_voice_says_its_word():
    w = words("so feedback often feels vague and then it arrives late")
    reveals = [{"start": True}, {"card": 0, "words": ["vague"]}, {"card": 1, "words": ["late"]}]
    t = reveal_times(reveals, w, voice_start=10.0, voice_len=4.0)
    assert t[0] == 0.0
    vague_at = next(x["t"] for x in w if x["w"] == "vague")
    assert t[1] == pytest.approx(10.0 + vague_at - 0.15)
    assert t[2] > t[1]


def test_cards_are_never_closer_than_half_a_second():
    w = words("vague late long")  # three key words 0.4 s apart
    reveals = [{"start": True}, {"card": 0, "words": ["vague"]}, {"card": 1, "words": ["late"]}, {"card": 2, "words": ["long"]}]
    t = reveal_times(reveals, w, 0.0, 1.2)
    assert t[2] - t[1] >= 0.5 - 1e-9 and t[3] - t[2] >= 0.5 - 1e-9


def test_if_the_voice_never_says_a_key_word_the_card_still_appears():
    t = reveal_times([{"start": True}, {"card": 0, "words": ["zebra"]}], words("nothing matches here at all"), 5.0, 2.0)
    assert t[1] >= 5.0 and t[1] <= 5.0 + 2.0


def test_norm_ignores_case_and_punctuation():
    assert norm("Vague,") == norm("vague") == "vague"


# ---------- captions ----------

def test_phrases_break_at_punctuation_and_at_seven_words():
    w = words("One two three, four five six seven eight nine ten.")
    p = phrases(w)
    assert [" ".join(x["w"] for x in ch) for ch in p][0] == "One two three,"
    assert all(len(ch) <= 7 for ch in p)
    assert sum(len(ch) for ch in p) == len(w)


def test_phrases_break_at_a_long_pause():
    w = words("hello there") + words("again", start=3.0)
    assert [len(c) for c in phrases(w)] == [2, 1]


# ---------- the whole timeline ----------

def two_slide_timeline():
    entries = [Entry(0, [0], [{"start": True}]), Entry(1, [1, 2], [{"start": True}, {"card": 0, "words": ["vague"]}])]
    timings = [words("hello and welcome to this lesson"), words("feedback is often vague and late")]
    return build_timeline(entries, [3.0, 4.0], timings)


def test_slides_follow_each_other_with_the_fixed_lead_in_and_pause():
    tl = two_slide_timeline()
    a, b = tl.slides
    assert a.start == 0 and a.voice_start == pytest.approx(PRE) and a.end == pytest.approx(PRE + 3.0 + PAUSE)
    assert b.start == pytest.approx(a.end) and b.voice_start == pytest.approx(a.end + LEAD)
    assert b.end == pytest.approx(b.voice_start + 4.0 + PAUSE)
    assert a.camera_end == pytest.approx(a.end + FADE)
    assert tl.outro_start == pytest.approx(b.end) and tl.total == pytest.approx(b.end + OUTRO)


def test_the_camera_drifts_in_alternating_directions():
    tl = two_slide_timeline()
    assert [s.camera_dir for s in tl.slides] == [-1, 1]


def test_a_slides_first_picture_starts_with_the_slide_and_later_ones_follow_the_voice():
    tl = two_slide_timeline()
    b = tl.slides[1]
    assert b.state_times[0] == b.start
    assert b.voice_start <= b.state_times[1] <= b.end


def test_total_length_matches_the_apps_formula():
    # The app predicts: PRE + LEAD*(n-1) + PAUSE*n + OUTRO + total voice time (web/lib/timing.ts overhead()).
    tl = two_slide_timeline()
    expected = PRE + LEAD * 1 + PAUSE * 2 + OUTRO + (3.0 + 4.0)
    assert tl.total == pytest.approx(expected)


def test_captions_never_overlap_and_follow_the_voice():
    tl = two_slide_timeline()
    for a, b in zip(tl.captions, tl.captions[1:]):
        assert a.end <= b.start + 1e-9
    assert tl.captions[0].start == pytest.approx(PRE + tl.captions[0].words[0]["t"])


def test_srt_numbers_the_captions_and_formats_times():
    out = srt(two_slide_timeline().captions)
    assert out.startswith("1\n00:00:01,")
    assert " --> " in out and "\n\n" in out


def test_a_theme_travels_with_every_picture_request():
    from render.states import State

    plain = State(content={"design": "cards"}, reveal=1, show_note=True, page=2)
    assert "theme" not in plain.request()
    themed = State(content={"design": "cards"}, reveal=1, show_note=True, page=2, theme={"name": "Acme"})
    assert themed.request()["theme"] == {"name": "Acme"}


def test_short_slide_finishes_reveals_and_transition_before_next_voice():
    entry = Entry(0, [0, 1, 2, 3], [{"start": True}] + [{"words": ["late"]}] * 3)
    timings = [{"t": 0.15, "d": 0.1, "w": "late"}]
    tl = build_timeline([entry, entry], [0.25, 0.25], [timings, timings])
    a, b = tl.slides
    assert a.camera_end <= b.voice_start
    assert a.state_times == sorted(set(a.state_times))
    assert a.state_times[-1] <= a.voice_start + 0.25
    assert tl.captions[0].end <= b.start

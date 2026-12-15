"""The worker and the web app each know some numbers and names. If they drift apart, the app's length meter lies or a
slide design is drawn but never revealed. These tests read the app's TypeScript and compare."""
import re
from pathlib import Path

from render import config
from render.states import CARD_DESIGNS, NOTE_DESIGNS

WEB = Path(__file__).resolve().parents[2] / "web" / "lib"


def ts_number(source: str, name: str) -> float:
    m = re.search(rf"export const {name}\s*=\s*([0-9.]+)", source)
    assert m, f"{name} not found in timing.ts"
    return float(m.group(1))


def test_timing_constants_match_the_apps_length_meter():
    ts = (WEB / "timing.ts").read_text(encoding="utf-8")
    for name in ("PRE", "LEAD", "PAUSE", "OUTRO"):
        assert getattr(config, name) == ts_number(ts, name), f"{name} differs between worker and web/lib/timing.ts"


def test_speaking_rates_match_the_app():
    ts = (WEB / "timing.ts").read_text(encoding="utf-8")
    for speed, rate in config.SPEED_RATES.items():
        assert re.search(rf'id:\s*"{speed}".*?ttsRate:\s*{re.escape(str(rate))}\b', ts), f"{speed} rate differs from timing.ts"


def test_card_designs_match_the_apps_designs():
    ts = (WEB / "designs.ts").read_text(encoding="utf-8")
    block = ts[ts.index("export const DESIGNS"): ts.index("export const DESIGN_IDS")]
    app_designs = set(re.findall(r'^\s{2}"?([a-z-]+)"?:\s*\{\s*$', block, re.M))
    assert app_designs == CARD_DESIGNS, f"designs differ: app={app_designs} worker={CARD_DESIGNS}"
    # Cut the block into one chunk per design, then note which chunks mention a tip (noteMaxWords).
    chunks = re.split(r'\n  (?="?[a-z-]+"?: \{)', block)
    with_note = set()
    for chunk in chunks:
        m = re.match(r'"?([a-z-]+)"?: \{', chunk)
        if m and "noteMaxWords" in chunk:
            with_note.add(m.group(1))
    assert with_note == NOTE_DESIGNS, f"designs with a tip differ: app={with_note} worker={NOTE_DESIGNS}"


def test_local_voices_and_previews_match_the_worker():
    source = (WEB / "voices.ts").read_text(encoding="utf-8")
    ids = re.findall(r'id: "([a-z_]+)"', source)
    assert ids[0] == config.DEFAULT_VOICE
    assert set(ids) == config.VOICE_IDS
    for name in ids:
        assert (WEB.parent / "public" / "voices" / f"{name}.mp3").stat().st_size > 0

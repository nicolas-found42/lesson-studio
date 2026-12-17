"""Numbers that shape the video. Ported from the old pipeline (scripts/render_v2.py).

PRE, LEAD, PAUSE and OUTRO must match web/lib/timing.ts: the app's length meter uses the same values to predict how long
the video will be. tests/test_parity.py fails if the two drift apart.
"""
import os

W, H, FPS = 1920, 1080, 30

PRE = 1.2      # seconds on the first slide before the voice starts
LEAD = 0.35    # seconds into each later slide before its voice starts
PAUSE = 0.4    # seconds after each slide's voice
OUTRO = 3.2    # closing card

FADE = 0.30     # slide-to-slide crossfade
REVEAL = 0.35  # a card fading in
ZOOM = 0.035   # slow camera push-in over a slide

INK = (17, 17, 17)
CAPTION_HILITE = (255, 96, 96)

# At 0.9, Heart reads the reference lesson at about 159 words per minute.
SPEED_RATES = {"slower": 0.81, "normal": 0.9, "faster": 0.99}
DEFAULT_VOICE = "af_heart"
VOICE_IDS = {"af_heart", "am_michael", "af_bella", "am_fenrir", "af_sarah", "am_puck", "bf_emma", "bm_george"}

MUSIC_VOLUME = 0.08
CRF = 21  # video quality: lower is sharper and bigger. 21 keeps small text crisp at a modest file size.

# Slides are photographed at twice the video size, then cropped and scaled down, so the slow camera push stays sharp.
SHOT_SCALE = 2


def caption_font_path() -> str:
    """The font for captions. CAPTION_FONT overrides; otherwise a bold font that ships with the system."""
    candidates = [
        os.environ.get("CAPTION_FONT", ""),
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    raise RuntimeError("No caption font found. Set CAPTION_FONT to the path of a .ttf font file.")

"""Numbers that shape the video. Ported from the old pipeline (scripts/render_v2.py).

PRE, LEAD, PAUSE and OUTRO must match web/lib/timing.ts: the app's length meter uses the same values to predict how long
the video will be. tests/test_parity.py fails if the two drift apart.
"""
import os

W, H, FPS = 1920, 1080, 30

PRE = 1.2      # seconds on the first slide before the voice starts
LEAD = 0.35    # seconds into each later slide before its voice starts
PAUSE = 0.7    # seconds after each slide's voice
OUTRO = 3.2    # closing card

FADE = 0.6     # slide-to-slide crossfade
REVEAL = 0.35  # a card fading in
ZOOM = 0.035   # slow camera push-in over a slide

INK = (17, 17, 17)
CAPTION_HILITE = (255, 96, 96)

# Speaking pace -> how edge-tts is asked to speak. Matches SPEEDS in web/lib/timing.ts.
SPEED_RATES = {"slower": "-10%", "normal": "+0%", "faster": "+10%"}
DEFAULT_VOICE = "en-US-JennyNeural"
# If a voice fails anywhere in the video, the whole video is redone with the next one (a video never mixes voices).
VOICE_FALLBACKS = ["en-US-BrianNeural", "en-US-JennyNeural", "en-US-GuyNeural"]

MUSIC_VOLUME = 0.16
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

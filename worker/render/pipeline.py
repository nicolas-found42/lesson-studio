"""The whole job: a lesson plan in, a finished MP4 out. Reports what it is doing as it goes."""
from __future__ import annotations

import json
import os
import shutil
import time
from collections.abc import Callable

from . import own_voice
from .config import DEFAULT_VOICE, LEAD, OUTRO, PAUSE, PRE, SPEED_RATES, VOICE_IDS
from .shots import take_shots
from .states import build_states
from .timeline import build_timeline, srt
from .video import draw_video, mix_audio
from .voice import duration, speak_all

Progress = Callable[[str, float, str], None]

# The share of the whole job each stage takes, roughly, so one overall bar moves smoothly. Measured, not guessed:
# drawing frames is by far the longest part.
STAGE_WEIGHTS = {"shots": 0.08, "voice": 0.12, "video": 0.72, "audio": 0.08}


def overall(stage: str, fraction: float) -> float:
    """Progress through the whole job, 0 to 1, from progress within one stage."""
    done = 0.0
    for name, weight in STAGE_WEIGHTS.items():
        if name == stage:
            return done + weight * max(0.0, min(1.0, fraction))
        done += weight
    return 1.0


def validate(plan: dict) -> None:
    sections = plan.get("sections")
    if not isinstance(sections, list) or len(sections) < 2:
        raise ValueError("A lesson needs at least two slides.")
    for i, s in enumerate(sections, 1):
        if not (s.get("narration") or "").strip():
            raise ValueError(f"Slide {i} has no voiceover.")


def clean_up(out_dir: str) -> None:
    """Delete the working files once the video is finished, keeping the video, captions and timeline.

    Why: the 4K pictures, the two audio mixes and the picture-only video add up to ~100 MB per lesson, which would fill the
    disk (and get synced, if the folder is in OneDrive). The recorded voice files are kept: they're small, and re-rendering
    after a small edit reuses them instead of re-recording every slide. Set KEEP_WORK=1 to keep everything for debugging."""
    if os.environ.get("KEEP_WORK") == "1":
        return
    shutil.rmtree(os.path.join(out_dir, "shots"), ignore_errors=True)
    for name in ("voices.wav", "music.wav", "video_only.mp4"):
        try:
            os.remove(os.path.join(out_dir, name))
        except FileNotFoundError:
            pass


def narration_tempo(durations: list[float], target: float | None, speed: str) -> float:
    """Fit a modest overrun without cutting words or changing an explicit slow/fast voice."""
    if speed != "normal" or not target:
        return 1.0
    fixed = PRE + LEAD * (len(durations) - 1) + PAUSE * len(durations) + OUTRO
    speech = sum(durations)
    if target <= fixed or speech + fixed <= target * 1.05:
        return 1.0
    return min(1.08, speech / (target - fixed))


def make_video(
    plan: dict,
    out_dir: str,
    app_url: str,
    token: str,
    voice: str | None = None,
    speed: str | None = None,
    captions: bool | None = None,
    on_progress: Progress | None = None,
    fetch_voice: own_voice.Fetch | None = None,
) -> dict:
    """Builds `lesson.mp4` in out_dir and returns {mp4, seconds, bytes, voice, captions, took}."""
    validate(plan)
    started = time.time()
    settings = plan.get("settings") or {}
    voice = voice or settings.get("voice")
    if voice not in VOICE_IDS:
        voice = DEFAULT_VOICE
    speed = speed or settings.get("speed") or "normal"
    captions_on = settings.get("captions", True) if captions is None else captions
    if speed not in SPEED_RATES:
        raise ValueError(f"Unknown speaking pace: {speed}")
    os.makedirs(out_dir, exist_ok=True)

    def report(stage: str, fraction: float, message: str) -> None:
        if on_progress:
            on_progress(stage, overall(stage, fraction), message)

    sections = plan["sections"]
    states, entries, outro_state = build_states(sections, plan.get("title", ""))
    if plan.get("theme"):  # draw every picture, the closing card included, in the lesson's template
        for state in states:
            state.theme = plan["theme"]

    # How long each stage took, returned with the result: when a video is slow, this says where the time went.
    marks = {"start": time.time()}

    def mark(name: str) -> None:
        marks[name] = time.time()

    # 1. photograph every slide picture
    shots = take_shots(states, app_url, token, os.path.join(out_dir, "shots"), on_progress=report)
    mark("shots")

    # 2. record the voice, one file per slide
    recordings = [os.path.join(out_dir, f"voice{i}.wav") for i in range(1, len(sections) + 1)]
    voices = [s["speaker"] if s.get("speaker") in VOICE_IDS else voice for s in sections]
    music = settings.get("music", True)
    own = own_voice.prepare(sections, fetch_voice, recordings)
    for index in own:
        voices[index] = "Your own voice"
    if own:
        voice = "Your own voice" if len(own) == len(sections) else "Recorded and generated voices"
    timings = speak_all(
        [s["narration"] for s in sections], voices, SPEED_RATES[speed], recordings,
        own=own,
        on_slide=lambda n, total: report("voice", n / total, f"Recording the voice: slide {n + 1} of {total}"),
    )
    report("voice", 1.0, "Voice recorded")
    mark("voice")

    # 3. work out when everything happens
    durations = [duration(p) for p in recordings]
    tempo = 1.0 if own else narration_tempo(durations, settings.get("durationSec"), speed)
    if tempo != 1:
        durations = [d / tempo for d in durations]
        timings = [[{**word, "t": word["t"] / tempo, "d": word["d"] / tempo} for word in slide] for slide in timings]
    tl = build_timeline(entries, durations, timings)

    # 4. draw the frames (several parts of the video at once)
    video_only = os.path.join(out_dir, "video_only.mp4")
    parts = draw_video(shots, [e.states for e in entries], outro_state, tl, video_only, captions_on, on_progress=report)
    mark("video")

    # 5. add the sound
    report("audio", 0.0, "Mixing the voice and music")
    out = os.path.join(out_dir, "lesson.mp4")
    mix_audio(video_only, recordings, tl.voice_starts, tl.total, out_dir, out, tempo, music)
    report("audio", 1.0, "Finished")
    mark("audio")

    with open(os.path.join(out_dir, "captions.srt"), "w", encoding="utf-8") as f:
        f.write(srt(tl.captions))
    with open(os.path.join(out_dir, "timeline.json"), "w", encoding="utf-8") as f:
        json.dump({"voice": voice, "total": tl.total, "voiceStarts": tl.voice_starts, "tempo": tempo}, f)

    chapters = [{"start": round(slide.start, 3), "voice": speaker}
                for slide, speaker in zip(tl.slides, voices, strict=True)]
    clean_up(out_dir)

    return {
        "mp4": out, "seconds": round(duration(out), 1), "bytes": os.path.getsize(out),
        "voice": voice, "captions": captions_on, "took": round(time.time() - started, 1), "parts": parts, "tempo": tempo,
        "chapters": chapters, "music": music, "speed": speed, "target": settings.get("durationSec"),
        "stages": {
            "photographing": round(marks["shots"] - marks["start"], 1),
            "voice": round(marks["voice"] - marks["shots"], 1),
            "drawing": round(marks["video"] - marks["voice"], 1),
            "sound": round(marks["audio"] - marks["video"], 1),
        },
    }

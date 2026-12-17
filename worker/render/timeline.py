"""When everything happens in the video: each slide's start and end, when each card appears, and the captions.

Pure arithmetic over the voice's word timings, so it can be tested without any audio. Ported from render_v2.py.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from .config import FADE, LEAD, OUTRO, PAUSE, PRE
from .states import Entry


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def reveal_times(reveals: list[dict], words: list[dict], voice_start: float, voice_len: float) -> list[float]:
    """When each picture appears: when the voice first says one of its key words, in order, never too close together."""
    times: list[float] = []
    cursor = 0.0
    match_from = 0
    n = len(reveals)
    for k, r in enumerate(reveals):
        if r.get("start"):
            times.append(0.0)
            continue
        keys = {norm(w) for w in r.get("words", []) if norm(w)}
        match = next((i for i in range(match_from, len(words))
                      if words[i]["t"] >= cursor and norm(words[i]["w"]) in keys), None)
        if match is not None:
            match_from = match + 1
            hit = words[match]["t"]
        else:  # the voice never said any of them: spread evenly through the slide instead
            hit = voice_len * k / max(1, n)
        hit = max(hit - 0.15, cursor + 0.5 if times else 0)
        cursor = hit
        times.append(voice_start + hit)
    return times


def phrases(words: list[dict], max_words: int = 7) -> list[list[dict]]:
    """Short caption lines: break at punctuation, long gaps, or every few words."""
    out: list[list[dict]] = []
    cur: list[dict] = []
    for i, w in enumerate(words):
        cur.append(w)
        nxt = words[i + 1] if i + 1 < len(words) else None
        gap = (nxt["t"] - (w["t"] + w["d"])) if nxt else 1
        if len(cur) >= max_words or re.search(r"[.!?,:;]$", w["w"]) or gap > 0.35 or nxt is None:
            out.append(cur)
            cur = []
    return out


@dataclass
class SlideTiming:
    start: float            # the slide begins
    voice_start: float      # its voice begins
    end: float              # the voice and the pause after it have finished
    camera_end: float       # the slow camera push runs a little past the end, through the crossfade
    state_times: list[float]  # when each of its pictures appears
    camera_dir: int         # -1 or 1: which way the camera drifts, alternating slide to slide


@dataclass
class Caption:
    words: list[dict]
    start: float
    end: float
    base: float             # the slide's voice start; word times are relative to it


@dataclass
class Timeline:
    slides: list[SlideTiming]
    voice_starts: list[float]
    outro_start: float
    total: float
    captions: list[Caption]


def build_timeline(entries: list[Entry], durations: list[float], timings: list[list[dict]]) -> Timeline:
    """`durations[i]` is slide i's voice length in seconds; `timings[i]` its word timings (t, d, w)."""
    slides: list[SlideTiming] = []
    voice_starts: list[float] = []
    captions: list[Caption] = []
    t = 0.0
    for i, entry in enumerate(entries):
        a = durations[i]
        lead = PRE if i == 0 else LEAD
        start, vstart = t, t + lead
        end = vstart + a + PAUSE
        # Late keywords or short narration can otherwise leave cards hidden at the cut.
        reveals = reveal_times(entry.reveals, timings[i], vstart, a)[1:]
        spacing = min(0.5, a / max(1, len(reveals)))
        times = [start] + [min(hit, vstart + a - (len(reveals) - j - 1) * spacing)
                           for j, hit in enumerate(reveals)]
        slides.append(SlideTiming(start, vstart, end, end + FADE, times, 1 if i % 2 else -1))
        voice_starts.append(vstart)
        for ch in phrases(timings[i]):
            captions.append(Caption(ch, vstart + ch[0]["t"], min(end, vstart + ch[-1]["t"] + ch[-1]["d"] + 0.25), vstart))
        t = end
    # a caption never runs into the next one
    for a, b in zip(captions, captions[1:]):
        a.end = min(a.end, b.start)
    return Timeline(slides, voice_starts, t, t + OUTRO, captions)


def srt(captions: list[Caption]) -> str:
    def ts(x: float) -> str:
        return f"{int(x // 3600):02}:{int(x % 3600 // 60):02}:{int(x % 60):02},{int(x * 1000 % 1000):03}"

    return "".join(
        f"{n}\n{ts(c.start)} --> {ts(c.end)}\n{' '.join(w['w'] for w in c.words)}\n\n" for n, c in enumerate(captions, 1)
    )

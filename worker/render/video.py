"""Draws the video frame by frame and mixes the sound. Ported from the old pipeline's render_v2.py.

How it works: for every frame (30 a second) we work out which slide picture is showing, crop and scale it a little for
the slow camera push, blend it with the previous picture while a card is fading in or a slide is changing, lay the caption
on top, and hand the finished frame to ffmpeg. Then ffmpeg mixes the voice and the music under it.
"""
from __future__ import annotations

import multiprocessing
import os
import shutil
import subprocess
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor, wait
from dataclasses import dataclass

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

try:
    import lesson_frames
except ImportError:
    lesson_frames = None

from .config import CAPTION_HILITE, CRF, FADE, FPS, H, INK, MUSIC_VOLUME, REVEAL, W, ZOOM, caption_font_path
from .music import write_wav
from .timeline import Caption, Timeline

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
CAPTION_BAND = 126
Progress = Callable[[str, float, str], None]


def ease(x: float) -> float:
    """Smooth start and end (an S-curve) so fades and camera moves don't look mechanical."""
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


class CaptionPainter:
    """Word-by-word captions: white text on a dark pill, the word being spoken in red."""

    def __init__(self) -> None:
        self.font = ImageFont.truetype(caption_font_path(), 44)
        self.cache: dict[tuple[int, int], Image.Image] = {}

    def image(self, chunk: list[dict], current: int) -> Image.Image:
        key = (id(chunk), current)
        if key in self.cache:
            return self.cache[key]
        texts = [w["w"] for w in chunk]
        space = self.font.getlength(" ")
        widths = [self.font.getlength(t) for t in texts]
        text_w = sum(widths) + space * (len(texts) - 1)
        pad_x, pad_y, h = 34, 18, 44 + 2 * 18 + 8
        img = Image.new("RGBA", (int(text_w + 2 * pad_x), h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, img.width - 1, h - 1), radius=18, fill=INK + (215,))
        x = pad_x
        for i, (t, wd) in enumerate(zip(texts, widths)):
            d.text((x, pad_y - 4), t, font=self.font, fill=CAPTION_HILITE if i == current else (255, 255, 255))
            x += wd + space
        if img.width > W - 80:
            img = img.resize((W - 80, round(h * (W - 80) / img.width)), Image.LANCZOS)
        self.cache[key] = img
        return img


class CameraSource:
    """Keep one decoded copy per picture. Dense or nonstandard images use Pillow."""

    def __init__(self, path: str) -> None:
        with Image.open(path) as shot:
            self.width, self.height = shot.size
            image = shot.convert("RGB")
        self.image: Image.Image | None = image
        if lesson_frames and image.size == (3840, 2160) and (W, H, CAPTION_BAND) == (1920, 1080, 126):
            rgb = image.tobytes()
            mask = lesson_frames.flat_tiles(rgb)
            # Photograph-heavy slides offer little work to skip.
            if mask.count(b"\x01") >= len(mask) // 5:
                self.rgb, self.mask = rgb, mask
                self.image = None

    def resize(self, size: tuple[int, int], box: tuple[float, float, float, float]) -> Image.Image:
        if self.image is not None:
            return self.image.resize(size, Image.BICUBIC, box=box, reducing_gap=2.0)
        pixels = lesson_frames.resize(self.rgb, self.mask, size, box)
        return Image.frombytes("RGB", size, pixels)


class Picture:
    """One slide's pictures with the camera move. Images load when first needed and are dropped once the video has moved on."""

    def __init__(self, paths: list[str], times: list[float], start: float, end: float, camera_dir: int) -> None:
        self.paths, self.times, self.start, self.end, self.dir = paths, times, start, end, camera_dir
        self._imgs: dict[int, CameraSource] = {}

    def _img(self, k: int) -> CameraSource:
        if k not in self._imgs:
            self._imgs[k] = CameraSource(self.paths[k])
        return self._imgs[k]

    def release(self) -> None:
        self._imgs.clear()

    def frame(self, t: float, size: tuple[int, int]) -> Image.Image:
        """The slide at time t: its current picture, fading in over the previous one, with the camera move."""
        k = max(i for i, s in enumerate(self.times) if s <= t) if t >= self.times[0] else 0
        base = self._camera(self._img(k), t, size)
        if k > 0 and t - self.times[k] < REVEAL:
            prev = self._camera(self._img(k - 1), t, size)
            base = Image.blend(prev, base, ease((t - self.times[k]) / REVEAL))
        return base

    def _camera(self, img: CameraSource, t: float, size: tuple[int, int]) -> Image.Image:
        p = min(1.0, max(0.0, (t - self.start) / max(0.1, self.end - self.start)))
        z = 1 + ZOOM * ease(p)
        sw, sh = img.width / z, img.height / z
        cx = img.width / 2 + self.dir * (img.width - sw) / 4 * ease(p)
        cy = img.height / 2
        box = (cx - sw / 2, cy - sh / 2, cx + sw / 2, cy + sh / 2)
        return img.resize(size, box)


@dataclass
class Job:
    """One chunk of the video: frames [start, end), drawn and encoded to its own segment file."""

    index: int
    start: int
    end: int
    shot_paths: list[str]
    state_index: list[list[int]]
    outro_state: int
    tl: Timeline
    seg_path: str
    captions_on: bool


def split_ranges(total: int, parts: int) -> list[tuple[int, int]]:
    """Cut `total` frames into `parts` contiguous, nearly equal ranges that together cover every frame exactly once."""
    parts = max(1, min(parts, total))
    base, extra = divmod(total, parts)
    out, at = [], 0
    for i in range(parts):
        n = base + (1 if i < extra else 0)
        out.append((at, at + n))
        at += n
    return out


def default_workers() -> int:
    """Use a bounded worker override, otherwise leave a couple of cores for the encoder and the user's PC."""
    forced = os.environ.get("RENDER_WORKERS", "").strip()
    if forced.isascii() and forced.isdigit() and int(forced) >= 1:
        return min(int(forced), 6)
    return max(1, min(6, (os.cpu_count() or 2) - 2))


# Set in each worker process (see _init_worker): one shared counter per chunk, so the parent can show overall progress.
_COUNTERS = None


def _init_worker(counters) -> None:
    global _COUNTERS
    _COUNTERS = counters


def _pictures(job: Job) -> list[Picture]:
    pics = [
        Picture([job.shot_paths[i] for i in job.state_index[n]], s.state_times, s.start, s.camera_end, s.camera_dir)
        for n, s in enumerate(job.tl.slides)
    ]
    pics.append(Picture([job.shot_paths[job.outro_state]], [job.tl.outro_start], job.tl.outro_start, job.tl.total, 0))
    return pics


def render_frame(t: float, pictures: list[Picture], tl: Timeline, painter: CaptionPainter | None, white: Image.Image) -> Image.Image:
    """Everything that makes up the frame at time t. Depends only on t, so any frame can be drawn on its own."""
    idx = max(i for i, p in enumerate(pictures) if p.start <= t)
    # Keep the slide at a constant scale through pauses so subtitles never cover the lesson.
    size = (W * (H - CAPTION_BAND) // H, H - CAPTION_BAND) if painter else (W, H)
    img = pictures[idx].frame(t, size)
    if idx > 0 and t - pictures[idx].start < FADE:  # crossfade from the previous slide
        img = Image.blend(pictures[idx - 1].frame(t, size), img, ease((t - pictures[idx].start) / FADE))
    if painter:
        canvas = white.copy()
        canvas.paste(img, ((W - img.width) // 2, 0))
        img = canvas
    if t < 0.6:
        img = Image.blend(white, img, ease(t / 0.6))
    if t > tl.total - 0.8:
        img = Image.blend(img, white, ease((t - (tl.total - 0.8)) / 0.8))
    if painter:
        cap = next((c for c in tl.captions if c.start <= t < c.end), None)
        if cap:
            cur = max([j for j, w in enumerate(cap.words) if cap.base + w["t"] <= t] or [0])
            ci = painter.image(cap.words, cur)
            img.paste(ci, ((W - ci.width) // 2, H - ci.height - 20), ci)
    return img


def render_range(job: Job) -> str:
    """Draws one chunk and encodes it to job.seg_path. Runs in a worker process (or in-process when there is just one chunk)."""
    pictures = _pictures(job)
    painter = CaptionPainter() if job.captions_on else None
    white = Image.new("RGB", (W, H), (255, 255, 255))
    enc = subprocess.Popen(
        [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "medium", "-threads", "2", "-crf", str(CRF), "-pix_fmt", "yuv420p", job.seg_path],
        stdin=subprocess.PIPE,
    )
    last_idx = -1
    try:
        for n, f in enumerate(range(job.start, job.end)):
            t = f / FPS
            idx = max(i for i, p in enumerate(pictures) if p.start <= t)
            if idx != last_idx:  # moved on: free the pictures we won't need again (keeps memory flat)
                for old in pictures[: max(0, idx - 1)]:
                    old.release()
                last_idx = idx
            enc.stdin.write(render_frame(t, pictures, job.tl, painter, white).tobytes())  # type: ignore[union-attr]
            if _COUNTERS is not None and n % 5 == 0:
                _COUNTERS[job.index] = n + 1
    finally:
        if enc.stdin:
            enc.stdin.close()
        code = enc.wait()
    if code != 0:
        raise RuntimeError(f"ffmpeg failed while drawing part {job.index + 1} of the video (exit {code})")
    if _COUNTERS is not None:
        _COUNTERS[job.index] = job.end - job.start
    return job.seg_path


def join_segments(segments: list[str], out_path: str) -> None:
    """Joins the encoded chunks end to end without re-encoding them (lossless, and nearly instant).

    Each chunk starts on a keyframe, so they can be joined cleanly; and they were encoded with identical settings, which
    the join requires."""
    listing = out_path + ".parts.txt"
    with open(listing, "w", encoding="utf-8") as f:
        for s in segments:
            # Absolute paths: ffmpeg reads each entry relative to the list file's own folder, so a relative path gets doubled.
            f.write("file '" + os.path.abspath(s).replace("\\", "/").replace("'", "'\\''") + "'\n")
    try:
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing,
                        "-c", "copy", "-movflags", "+faststart", out_path], check=True)
    finally:
        os.remove(listing)


def draw_video(
    shot_paths: list[str],
    state_index: list[list[int]],
    outro_state: int,
    tl: Timeline,
    out_path: str,
    captions_on: bool,
    on_progress: Progress | None = None,
    workers: int | None = None,
) -> int:
    """Writes the picture-only video (no sound yet) to out_path. Returns how many chunks were drawn at once."""
    frames = int(tl.total * FPS)
    parts = workers if workers is not None else default_workers()
    parts = max(1, min(parts, frames // FPS))  # no point in chunks shorter than a second
    ranges = split_ranges(frames, parts)
    seg_dir = out_path + ".parts"
    os.makedirs(seg_dir, exist_ok=True)
    jobs = [
        Job(i, a, b, shot_paths, state_index, outro_state, tl, os.path.join(seg_dir, f"part{i}.mp4"), captions_on)
        for i, (a, b) in enumerate(ranges)
    ]
    try:
        if len(jobs) == 1:
            render_range(jobs[0])
        else:
            ctx = multiprocessing.get_context("spawn")  # Windows has no fork; each worker starts fresh and loads only what it needs
            counters = ctx.Array("i", len(jobs), lock=False)
            with ProcessPoolExecutor(max_workers=len(jobs), mp_context=ctx, initializer=_init_worker, initargs=(counters,)) as pool:
                futures = [pool.submit(render_range, j) for j in jobs]
                while not all(f.done() for f in futures):
                    wait(futures, timeout=0.5)
                    if on_progress:
                        done = sum(counters)
                        on_progress("video", done / frames, f"Drawing the video: {int(done / FPS)} of {int(tl.total)} seconds ({len(jobs)} parts at once)")
                    if any(f.done() and f.exception() for f in futures):
                        for f in futures:
                            f.cancel()
                        break
                for f in futures:
                    f.result()  # re-raises the first failure, with its real message
        if on_progress:
            on_progress("video", 1.0, "Joining the parts of the video")
        join_segments([j.seg_path for j in jobs], out_path)
    finally:
        shutil.rmtree(seg_dir, ignore_errors=True)
    return len(jobs)


def mix_audio(video_only: str, recordings: list[str], voice_starts: list[float], total: float, out_dir: str, out_path: str, tempo: float = 1.0, music_on: bool = True) -> None:
    """Each slide's voice at its start time, the music underneath (quieter while someone speaks), joined onto the video."""
    voices = os.path.join(out_dir, "voices.wav")
    inputs: list[str] = []
    chains: list[str] = []
    adjust = f"atempo={tempo}," if tempo != 1 else ""
    for i, (recording, vs) in enumerate(zip(recordings, voice_starts)):
        inputs += ["-i", recording]
        ms = int(vs * 1000)
        chains.append(f"[{i}:a]{adjust}adelay={ms}|{ms}[v{i}]")
    mix = "".join(f"[v{i}]" for i in range(len(recordings)))
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", *inputs, "-filter_complex",
         ";".join(chains) + f";{mix}amix=inputs={len(recordings)}:normalize=0,apad=whole_dur={total:.2f}[a]",
         "-map", "[a]", "-ac", "2", "-ar", "48000", voices],
        check=True,
    )
    if not music_on:
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", video_only, "-i", voices, "-map", "0:v", "-map", "1:a",
             "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out_path],
            check=True,
        )
        return
    music = os.path.join(out_dir, "music.wav")
    write_wav(total, music)
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", video_only, "-i", voices, "-i", music, "-filter_complex",
         f"[2:a]volume={MUSIC_VOLUME}[m];[1:a]asplit[v][sc];[m][sc]sidechaincompress=threshold=0.03:ratio=4:attack=30:release=500[md];"
         "[v][md]amix=inputs=2:duration=first:normalize=0[a]",
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out_path],
        check=True,
    )

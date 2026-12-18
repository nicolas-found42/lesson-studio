"""Make videos for the local Studio queue."""
from __future__ import annotations

import argparse
import os
import sys
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from uuid import UUID

from .images import inline_images
from .pipeline import make_video
from .voice import NarrationError
from .store import StoreError, SQLiteStore

POLL_SECONDS = 1
STALE_JOB_SECONDS = 20 * 60
REPORT_EVERY = 2.0  # seconds between progress updates, so the database isn't hammered 30 times a second


# ---------- settings ----------

# ---------- errors ----------

def friendly_error(e: Exception) -> str:
    """A message the user can act on. The full technical detail is printed in the worker window, never shown in the app."""
    text = str(e)
    low = text.lower()
    if isinstance(e, ValueError):
        return text  # our own checks, already written for people ("Slide 2 has no voiceover.")
    if "slide page answered" in low or "connect call failed" in low or "net::err_connection" in low:
        return "The video maker couldn't reach the app to draw the slides. Check the app is running, and that APP_URL matches."
    if isinstance(e, NarrationError):
        return "Local narration failed. Check the voice model installation and the slide text."
    if "fonts didn't load" in low:
        return "The slide fonts didn't load, so the video would look wrong. Try again."
    if "executable doesn't exist" in low or "chrome" in low and "launch" in low:
        return "The video maker couldn't start Chrome. Make sure Google Chrome is installed."
    if isinstance(e, StoreError):
        return "Could not update the Studio database. Check disk space and write permissions."
    return "Something went wrong while making the video. The video maker's window has the details."


# ---------- one job ----------

class Reporter:
    """Passes the renderer's progress to the job and the activity log, at most every couple of seconds."""

    def __init__(self, store, job_id: str, event_id: str | None, clock: Callable[[], float] = time.monotonic):
        self.store, self.job_id, self.event_id, self.clock = store, job_id, event_id, clock
        self.last_time = -1e9
        self.last_message = ""

    def __call__(self, stage: str, fraction: float, message: str) -> None:
        now = self.clock()
        if message == self.last_message or now - self.last_time < REPORT_EVERY and fraction < 1:
            return
        self.last_time, self.last_message = now, message
        try:
            self.store.update_job(self.job_id, progress=round(max(0.0, min(1.0, fraction)), 3), message=message)
            self.store.update_event(self.event_id, "working", message)
        except StoreError as e:  # a missed progress update must never stop the video being made
            print(f"  (couldn't report progress: {e})")


def process_job(
    store, job: dict, *, app_url: str, token: str, work_root: str,
    render: Callable[..., dict] = make_video, log: Callable[[str], None] = print,
) -> bool:
    """Makes one video. Returns True if it finished. Never raises: a failure is recorded on the job and the log."""
    job_id, lesson_id, owner_id = job["id"], job["lesson_id"], job["owner_id"]
    event_id: str | None = None

    def fail(message: str) -> bool:
        for call in (lambda: store.update_job(job_id, state="error", message=message), lambda: store.update_event(event_id, "error", message)):
            try:
                call()
            except StoreError as e:
                log(f"  (couldn't record the failure: {e})")
        return False

    try:
        lesson = store.get_lesson(lesson_id)
        if not lesson or lesson.get("owner_id") != owner_id:
            return fail("That lesson no longer exists.")
        plan = lesson.get("plan") or {}
        if lesson.get("stage") not in ("video", "review", "published") or not plan.get("sections"):
            return fail("This lesson isn't ready for a video (it needs approved slides).")

        log(f"Rendering job {job_id} ({len(plan['sections'])} slides)")
        try:
            event_id = store.start_event(lesson_id, "video", "Making the video")
        except StoreError:
            log("Could not start an activity entry")
        reporter = Reporter(store, job_id, event_id)
        work_dir = os.path.join(work_root, lesson_id)  # per lesson, so recorded voices are reused if the lesson is re-made

        # The slide template the lesson uses, if any. If it can't be read, the video still gets made in the built-in look.
        theme = None
        template_id = (lesson.get("settings") or {}).get("templateId")
        if template_id:
            try:
                template = store.get_template(template_id)
                if template and template.get("owner_id") == owner_id:
                    theme = template.get("theme")
            except StoreError as e:
                log(f"  (couldn't read the slide template, using the built-in look: {e})")

        video_plan = {"title": plan.get("title") or lesson.get("title") or "", "sections": plan["sections"], "settings": lesson.get("settings") or {}}
        if theme:
            video_plan["theme"] = theme
        video_plan = inline_images(video_plan, store.download_slide_image, folder=f"{owner_id}/{lesson_id}/")
        result = render(
            video_plan, work_dir, app_url, token, on_progress=reporter,
            fetch_voice=lambda path: store.download_slide_voice(owner_id, lesson_id, path),
        )

        store.update_job(job_id, progress=0.98, message="Saving the video")
        summary = f"Video ready: {result['seconds']} s, {result['bytes'] / 1e6:.1f} MB, voice {result['voice']}, made in {result['took']} s"
        store.finish_video(job, result, lesson.get("plan_rev"), summary)
        try:
            store.update_event(event_id, "done", summary)
        except StoreError:
            log("Video saved but the activity log could not be updated")
        log(f"  {summary}")
        for leftover in ("lesson.mp4", "captions.srt"):  # the video is in storage now; keep only the small voice recordings
            try:
                os.remove(os.path.join(work_dir, leftover))
            except OSError:
                pass
        return True
    except Exception as e:  # noqa: BLE001 - one bad job must not stop the worker
        log("  FAILED:\n" + "".join("    " + ln for ln in traceback.format_exception(e)))
        return fail(friendly_error(e))


# ---------- the loop ----------

def run_forever(store, *, app_url: str, token: str, work_root: str, poll: float = POLL_SECONDS,
                sleep: Callable[[float], None] = time.sleep, stop: Callable[[], bool] = lambda: False,
                log: Callable[[str], None] = print, render: Callable[..., dict] = make_video) -> None:
    try:
        stale = store.fail_stale_jobs(STALE_JOB_SECONDS)
        if stale:
            log(f"Marked {stale} interrupted job(s) from an earlier run as failed.")
    except StoreError as e:
        log(f"Couldn't check for interrupted jobs: {e}")

    delay = poll
    while not stop():
        try:
            job = store.claim_next_job()
            delay = poll
        except StoreError as e:
            delay = min(delay * 2, 60)
            log(f"Database unavailable ({e}). Trying again in {delay:.0f} s.")
            sleep(delay)
            continue
        if job:
            process_job(store, job, app_url=app_url, token=token, work_root=work_root, render=render, log=log)
        else:
            sleep(poll)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true", help="Claim one job and exit")
    args = parser.parse_args(argv)
    token = os.getenv("RENDER_TOKEN")
    if not token:
        print("Set RENDER_TOKEN to the same secret as the web app.")
        return 2
    app_url = os.getenv("APP_URL", "http://127.0.0.1:3000")
    root = Path(os.getenv("STUDIO_DATA_DIR") or Path.home() / ".lesson-studio/data").resolve()
    store = SQLiteStore(root)
    work_root = os.getenv("WORK_DIR") or str(root / "work")
    if args.once:
        target = os.getenv("VIDEO_JOB_ID")
        job = store.claim_next_job(str(UUID(target)) if target else None)
        if not job:
            print("No matching job waiting.")
            return 0
        ok = process_job(store, job, app_url=app_url, token=token, work_root=work_root)
        return 0 if ok else 1

    print("Waiting for videos to make. Leave this window open. Press Ctrl+C to stop.\n")
    try:
        run_forever(store, app_url=app_url, token=token, work_root=work_root)
    except KeyboardInterrupt:
        print("\nStopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

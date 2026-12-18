import os

import pytest

from render import worker
from render.store import StoreError
from render.worker import Reporter, friendly_error, process_job, run_forever


class FakeStore:
    """Records what the worker does to the database, in order, and lets a test make any step fail."""

    def __init__(self, lesson=None, fail_on=None, jobs=None):
        self.calls: list[tuple] = []
        self.lesson = lesson
        self.fail_on = fail_on or set()
        self.jobs = list(jobs or [])
        self.stale = 0

    def _do(self, name, *args):
        self.calls.append((name, *args))
        if name in self.fail_on:
            raise StoreError(f"{name} failed")

    def get_lesson(self, lesson_id):
        self._do("get_lesson", lesson_id)
        return self.lesson

    def download_slide_image(self, path):
        self._do("download_slide_image", path)
        return b"image"

    def get_template(self, template_id):
        self._do("get_template", template_id)
        return getattr(self, "template", None)

    def start_event(self, lesson_id, step, label):
        self._do("start_event", step, label)
        return "E1"

    def update_event(self, event_id, state, message):
        self._do("update_event", state, message)

    def update_job(self, job_id, **fields):
        self._do("update_job", fields.get("state"), fields.get("message"), fields.get("progress"))

    def finish_video(self, job, result, plan_rev, summary):
        self._do("finish_video", job, result["seconds"], summary)
        self.plan_revs = [plan_rev]

    def fail_stale_jobs(self, older_than_sec):
        self._do("fail_stale_jobs", older_than_sec)
        return self.stale

    def claim_next_job(self):
        self._do("claim_next_job")
        return self.jobs.pop(0) if self.jobs else None

    def names(self):
        return [c[0] for c in self.calls]


JOB = {"id": "J1", "lesson_id": "L1", "owner_id": "U1"}
LESSON = {"id": "L1", "owner_id": "U1", "title": "My lesson", "stage": "video", "plan": {"title": "T", "sections": [{"narration": "a"}, {"narration": "b"}]}, "settings": {"voice": "v"}}


def fake_render(plan, out_dir, app_url, token, on_progress=None, **_):
    os.makedirs(out_dir, exist_ok=True)
    open(os.path.join(out_dir, "lesson.mp4"), "wb").write(b"x")
    if on_progress:
        on_progress("video", 0.5, "Drawing the video")
    return {"mp4": os.path.join(out_dir, "lesson.mp4"), "seconds": 95.6, "bytes": 10_400_000, "voice": "af_heart", "captions": True, "took": 120}


def run(store, render=fake_render, tmp="."):
    logs: list[str] = []
    ok = process_job(store, JOB, app_url="http://app", token="t", work_root=str(tmp), render=render, log=logs.append)
    return ok, logs


# ---------- friendly errors ----------

@pytest.mark.parametrize("error,expected", [
    (ValueError("Slide 2 has no voiceover."), "Slide 2 has no voiceover."),
    (RuntimeError("The app's slide page answered 404. Is the app running"), "couldn't reach the app"),
    (worker.NarrationError("Local narration failed: x"), "Local narration failed"),
    (RuntimeError("The slide fonts didn't load (montserrat)."), "fonts didn't load"),
    (StoreError("disk full"), "Studio database"),
    (RuntimeError("something odd and technical: /usr/lib/x.so"), "Something went wrong"),
])
def test_friendly_errors_name_the_problem_and_never_leak_technical_detail(error, expected):
    msg = friendly_error(error)
    assert expected.lower() in msg.lower()
    if not isinstance(error, ValueError):
        assert "/usr/lib" not in msg and "Traceback" not in msg


# ---------- progress reporting ----------

def test_progress_is_reported_at_most_every_couple_of_seconds_and_never_for_a_repeated_message():
    store = FakeStore()
    now = [0.0]
    r = Reporter(store, "J1", "E1", clock=lambda: now[0])
    r("video", 0.1, "Drawing 1")
    now[0] = 0.5
    r("video", 0.2, "Drawing 2")        # too soon
    now[0] = 2.5
    r("video", 0.3, "Drawing 3")        # ok
    r("video", 0.3, "Drawing 3")        # same message
    assert [c for c in store.calls if c[0] == "update_job"] == [("update_job", None, "Drawing 1", 0.1), ("update_job", None, "Drawing 3", 0.3)]


def test_a_failed_progress_update_never_stops_the_video():
    r = Reporter(FakeStore(fail_on={"update_job"}), "J1", "E1")
    r("video", 0.5, "Drawing")  # must not raise


# ---------- one job ----------

def test_a_successful_job_stores_the_video_before_moving_the_lesson_on_and_ends_done(tmp_path):
    store = FakeStore(LESSON)
    ok, _ = run(store, tmp=tmp_path)
    assert ok is True
    saved = next(call for call in store.calls if call[0] == "finish_video")
    assert saved[1:3] == (JOB, 95.6)
    assert "95.6 s" in saved[3]
    assert [c for c in store.calls if c[0] == "update_event"][-1][1] == "done"
    assert not os.path.exists(tmp_path / "L1" / "lesson.mp4")  # the big file is removed once it is in storage


def test_the_renderer_gets_the_lessons_plan_and_settings_and_a_folder_for_that_lesson(tmp_path):
    seen = {}

    def spy(plan, out_dir, app_url, token, on_progress=None, **_):
        seen.update(plan=plan, out_dir=out_dir, app_url=app_url, token=token)
        return fake_render(plan, out_dir, app_url, token)

    run(FakeStore(LESSON), render=spy, tmp=tmp_path)
    assert seen["plan"] == {"title": "T", "sections": LESSON["plan"]["sections"], "settings": {"voice": "v"}}
    assert seen["out_dir"] == os.path.join(str(tmp_path), "L1") and seen["app_url"] == "http://app" and seen["token"] == "t"


def test_the_renderer_is_given_a_way_to_fetch_a_persons_own_slide_recordings(tmp_path):
    seen = {}

    def spy(plan, out_dir, app_url, token, on_progress=None, fetch_voice=None, **_):
        seen["fetch"] = fetch_voice
        return fake_render(plan, out_dir, app_url, token)

    store = FakeStore(LESSON)
    store.download_slide_voice = lambda owner, lesson, path: f"{owner}/{lesson}/{path}".encode()
    run(store, render=spy, tmp=tmp_path)
    assert seen["fetch"]("f.webm") == b"U1/L1/f.webm"


def test_a_failed_render_marks_the_job_failed_with_a_readable_message_and_does_not_move_the_lesson(tmp_path):
    def broken(*a, **k):
        raise worker.NarrationError("Local narration failed: boom")

    store = FakeStore(LESSON)
    ok, logs = run(store, render=broken, tmp=tmp_path)
    assert ok is False
    assert "finish_video" not in store.names()
    last_job = [c for c in store.calls if c[0] == "update_job"][-1]
    assert last_job[1] == "error" and "Local narration" in last_job[2]
    assert [c for c in store.calls if c[0] == "update_event"][-1][1] == "error"
    assert any("boom" in line for line in logs)  # the technical detail goes to the worker window


def test_a_failed_save_marks_the_job_as_failed(tmp_path):
    store = FakeStore(LESSON, fail_on={"finish_video"})
    ok, _ = run(store, tmp=tmp_path)
    assert ok is False
    assert ("update_event", "error") in [call[:2] for call in store.calls]


def test_a_lesson_that_moved_on_or_vanished_is_not_rendered(tmp_path):
    rendered = []
    spy = lambda *a, **k: rendered.append(1)  # noqa: E731
    for lesson, text in ((None, "no longer exists"), ({**LESSON, "stage": "slides"}, "isn't ready for a video"), ({**LESSON, "plan": None}, "isn't ready for a video")):
        store = FakeStore(lesson)
        ok, _ = run(store, render=spy, tmp=tmp_path)
        assert ok is False and not rendered
        assert text in [c for c in store.calls if c[0] == "update_job"][-1][2]


def test_even_a_broken_database_during_failure_reporting_does_not_crash_the_worker(tmp_path):
    def broken(*a, **k):
        raise ValueError("Slide 1 has no voiceover.")

    ok, _ = run(FakeStore(LESSON, fail_on={"update_job", "update_event"}), render=broken, tmp=tmp_path)
    assert ok is False  # and no exception escaped


# ---------- the loop ----------

def test_the_loop_cleans_up_interrupted_jobs_first_then_processes_queued_ones_and_waits_when_idle(tmp_path):
    store = FakeStore(LESSON, jobs=[JOB])
    store.stale = 2
    sleeps, logs, rounds = [], [], [0]

    def stop():
        rounds[0] += 1
        return rounds[0] > 2

    run_forever(store, app_url="http://app", token="t", work_root=str(tmp_path), poll=3, sleep=sleeps.append, stop=stop, log=logs.append, render=fake_render)
    assert store.names()[0] == "fail_stale_jobs"
    assert any("Marked 2 interrupted" in line for line in logs)
    assert "finish_video" in store.names()  # the first round made the video
    assert sleeps == [3]                           # the second round found nothing and waited


def test_the_loop_backs_off_when_sqlite_is_unavailable_and_recovers(tmp_path):
    class Flaky(FakeStore):
        def __init__(self):
            super().__init__()
            self.n = 0

        def claim_next_job(self):
            self.n += 1
            if self.n <= 2:
                raise StoreError("offline")
            return None

    sleeps, logs, rounds = [], [], [0]

    def stop():
        rounds[0] += 1
        return rounds[0] > 3

    run_forever(Flaky(), app_url="a", token="t", work_root=str(tmp_path), poll=3, sleep=sleeps.append, stop=stop, log=logs.append)
    assert sleeps == [6, 12, 3]  # waits longer after each failure, then returns to normal polling
    assert sum("Database unavailable" in line for line in logs) == 2


def test_main_refuses_to_start_without_a_render_token(monkeypatch, capsys):
    monkeypatch.delenv("RENDER_TOKEN", raising=False)
    assert worker.main([]) == 2
    assert "RENDER_TOKEN" in capsys.readouterr().out


def test_the_lessons_template_reaches_the_video_maker(tmp_path):
    """A lesson with settings.templateId is drawn in that template, not the built-in look."""
    seen = {}

    def spy(plan, out_dir, app_url, token, on_progress=None, **kw):
        seen["plan"] = plan
        return fake_render(plan, out_dir, app_url, token, on_progress=on_progress, **kw)

    store = FakeStore(lesson={**LESSON, "settings": {"voice": "v", "templateId": "T1"}})
    store.template = {"id": "T1", "owner_id": "U1", "theme": {"name": "Acme", "colors": {"primary": "#1A73E8"}}}
    assert process_job(store, JOB, app_url="http://x", token="t", work_root=str(tmp_path), render=spy, log=lambda m: None)
    assert seen["plan"]["theme"]["name"] == "Acme"
    assert "get_template" in store.names()


def test_a_lesson_without_a_template_gets_no_theme(tmp_path):
    seen = {}

    def spy(plan, out_dir, app_url, token, on_progress=None, **kw):
        seen["plan"] = plan
        return fake_render(plan, out_dir, app_url, token, on_progress=on_progress, **kw)

    store = FakeStore(lesson=LESSON)
    assert process_job(store, JOB, app_url="http://x", token="t", work_root=str(tmp_path), render=spy, log=lambda m: None)
    assert "theme" not in seen["plan"]
    assert "get_template" not in store.names()


def test_an_unreadable_template_does_not_stop_the_video(tmp_path):
    """If the template can't be read (say the table is missing), the video is still made, in the built-in look."""
    seen = {}

    def spy(plan, out_dir, app_url, token, on_progress=None, **kw):
        seen["plan"] = plan
        return fake_render(plan, out_dir, app_url, token, on_progress=on_progress, **kw)

    logs = []
    store = FakeStore(lesson={**LESSON, "settings": {"templateId": "T1"}}, fail_on={"get_template"})
    assert process_job(store, JOB, app_url="http://x", token="t", work_root=str(tmp_path), render=spy, log=logs.append)
    assert "theme" not in seen["plan"]
    assert any("built-in look" in m for m in logs)


def test_the_video_remembers_which_version_of_the_slides_it_came_from(tmp_path):
    store = FakeStore(lesson={**LESSON, "plan_rev": 7})
    assert process_job(store, JOB, app_url="http://x", token="t", work_root=str(tmp_path), render=fake_render, log=lambda m: None)
    assert store.plan_revs == [7]


def test_font_names_match_however_the_browser_spells_them():
    from render.shots import _families

    names = _families(["__Open_Sans_a1b2c3", "openSans", "montserrat", '"Montserrat"'])
    assert any("opensans" in n for n in names)
    assert all("montserrat" in n for n in names if n.startswith("montserrat"))
    assert "opensans" in _families(["openSans"]).pop()  # the development spelling
    assert not any("opensans" in n for n in _families(["jakarta", "Inter"]))


def test_worker_rejects_a_lesson_with_a_different_owner(tmp_path):
    store = FakeStore({**LESSON, "owner_id": "someone-else"})
    ok, _ = run(store, tmp=tmp_path)
    assert not ok
    assert not any(call[0] == "finish_video" for call in store.calls)


def test_missing_activity_log_does_not_undo_a_saved_video(tmp_path):
    store = FakeStore(LESSON, fail_on={"start_event", "update_event"})
    ok, _ = run(store, tmp=tmp_path)
    assert ok


def test_single_worker_claims_only_the_requested_job_and_exits(monkeypatch, tmp_path):
    target = "a6346c9e-2ad1-4bd1-9e0c-4248611500ef"
    monkeypatch.setenv("VIDEO_JOB_ID", target)
    monkeypatch.setenv("RENDER_TOKEN", "a-shared-test-token")
    calls = []
    store = FakeStore()
    monkeypatch.setattr(worker, "SQLiteStore", lambda *args: store)
    monkeypatch.setattr(store, "claim_next_job", lambda job_id: calls.append(job_id) or JOB)
    monkeypatch.setattr(worker, "process_job", lambda db, job, **kwargs: job == JOB)
    assert worker.main(["--once"]) == 0
    assert calls == [target]

import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest

from render.store import SQLiteStore, timestamp


@pytest.fixture
def store(tmp_path):
    store = SQLiteStore(tmp_path)
    with store.db as db:
        db.execute("INSERT INTO accounts(id,email,password_hash,approved) VALUES('u','a@test','hash',1)")
        db.execute("""INSERT INTO lessons VALUES('l','u','{"stage":"video"}','now','now')""")
        db.execute("""INSERT INTO entries(id,owner_id,lesson_id,kind,body,created_at,updated_at)
                      VALUES('job','u','l','job','{"state":"queued"}','now','now')""")
    yield store
    store.db.close()


def test_only_one_worker_claims_the_job(store, tmp_path):
    def claim(_):
        other = SQLiteStore(tmp_path)
        try:
            return other.claim_next_job()
        finally:
            other.db.close()

    assert store.claim_next_job("another") is None
    with ThreadPoolExecutor(4) as pool:
        jobs = [job for job in pool.map(claim, range(4)) if job]
    assert [job["id"] for job in jobs] == ["job"]
    assert store.claim_next_job("job") is None


def test_recording_is_scoped_to_the_job_owner_and_lesson(store):
    with store.db as db:
        db.execute("INSERT INTO recordings VALUES('take','u','l',?)", (b"speech",))
    assert store.download_slide_voice("u", "l", "take") == b"speech"
    assert store.download_slide_voice("other", "l", "take") is None
    assert store.download_slide_voice("u", "other", "take") is None


def test_images_and_activity(store):
    with store.db as db:
        db.execute("INSERT INTO images VALUES('picture','u','l',?)", (b"image",))
    assert store.download_slide_image("picture") == b"image"
    assert store.download_slide_image("absent") is None
    event = store.start_event("l", "video", "Rendering")
    store.update_event(event, "done", "Ready")
    body = store.db.execute("SELECT body FROM entries WHERE id=?", (event,)).fetchone()[0]
    assert json.loads(body)["finished_at"]


def result(tmp_path):
    source = tmp_path / "source.mp4"
    source.write_bytes(b"video")
    return dict(mp4=source, seconds=24, took=9, stages={"voice": 2}, voice="af_heart", captions=True)


@pytest.mark.parametrize("stage,expected", [("video", "review"), ("review", "review"), ("published", "published")])
def test_completed_video_is_available_with_metrics_and_revision(store, tmp_path, stage, expected):
    with store.db as db:
        db.execute("UPDATE lessons SET body=json_set(body,'$.stage',?)", (stage,))
    job = store.claim_next_job()
    store.finish_video(job, result(tmp_path), 7, "Ready")
    assert store.get_lesson("l")["stage"] == expected
    video = store.db.execute("SELECT id,body FROM entries WHERE kind='video'").fetchone()
    body = json.loads(video["body"])
    assert body["plan_rev"] == 7
    assert (store.videos / body["storage_path"]).read_bytes() == b"video"
    job = json.loads(store.db.execute("SELECT body FROM entries WHERE kind='job'").fetchone()[0])
    assert job["state"] == "done"
    assert job["result"]["video_id"] == video["id"]
    assert job["result"]["stages"] == {"voice": 2}


def test_interrupted_job_cannot_overwrite_a_retry(store, tmp_path):
    job = store.claim_next_job()
    assert store.fail_stale_jobs(1200) == 0
    with store.db as db:
        db.execute("UPDATE entries SET updated_at=?", (timestamp(1250),))
    assert store.fail_stale_jobs(1200) == 1
    with pytest.raises(sqlite3.Error):
        store.finish_video(job, result(tmp_path), 1, "Ready")
    assert store.get_lesson("l")["stage"] == "video"
    assert not list(store.videos.iterdir())


def test_render_keeps_actual_chapters_and_audio_settings(store, tmp_path):
    chapters = [{"start": 0, "voice": "af_heart"}, {"start": 5.35, "voice": "bf_emma"}]
    facts = dict(chapters=chapters, music=False, speed="slower", target=30)
    store.finish_video(store.claim_next_job(), {**result(tmp_path), **facts}, 1, "Ready")
    video = json.loads(store.db.execute("SELECT body FROM entries WHERE kind='video'").fetchone()[0])
    assert {key: video[key] for key in facts} == facts

"""SQLite queue shared with the web app. No database lock is held during rendering."""
from __future__ import annotations

import json
import shutil
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

StoreError = sqlite3.Error
SCHEMA = Path(__file__).resolve().parents[2] / "web/lib/sqlite/schema.sql"


def timestamp(seconds_ago: int = 0) -> str:
    moment = datetime.now(timezone.utc) - timedelta(seconds=seconds_ago)
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class SQLiteStore:
    def __init__(self, root: Path):
        self.videos = root / "videos"
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.videos.mkdir(mode=0o700, exist_ok=True)
        self.db = sqlite3.connect(root / "studio.sqlite")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA.read_text(encoding="utf-8"))

    def get_lesson(self, lesson_id: str):
        row = self.db.execute("SELECT body, owner_id FROM lessons WHERE id=?", (lesson_id,)).fetchone()
        return {**json.loads(row["body"]), "owner_id": row["owner_id"]} if row else None

    def get_template(self, template_id: str):
        row = self.db.execute("SELECT body, owner_id FROM templates WHERE id=?", (template_id,)).fetchone()
        return {**json.loads(row["body"]), "owner_id": row["owner_id"]} if row else None

    def download_slide_image(self, path: str):
        row = self.db.execute("SELECT bytes FROM images WHERE path=?", (path,)).fetchone()
        return row["bytes"] if row else None

    def download_slide_voice(self, owner_id: str, lesson_id: str, path: str):
        row = self.db.execute(
            "SELECT bytes FROM recordings WHERE owner_id=? AND lesson_id=? AND path=?",
            (owner_id, lesson_id, path),
        ).fetchone()
        return row["bytes"] if row else None

    def claim_next_job(self, job_id: str | None = None):
        with self.db:
            row = self.db.execute("""
                UPDATE entries SET body=json_set(body,'$.state','working','$.message','Starting video'),
                    updated_at=?
                WHERE id=(SELECT id FROM entries WHERE kind='job' AND state='queued'
                    AND (? IS NULL OR id=?) ORDER BY created_at, rowid LIMIT 1)
                RETURNING id, owner_id, lesson_id, created_at, updated_at
            """, (timestamp(), job_id, job_id)).fetchone()
            return dict(row) if row else None

    def fail_stale_jobs(self, seconds: int) -> int:
        with self.db:
            return self.db.execute("""
                UPDATE entries SET body=json_set(body,'$.state','error','$.message','Render interrupted. Try again.'),
                    updated_at=? WHERE kind='job' AND state='working' AND updated_at<?
            """, (timestamp(), timestamp(seconds))).rowcount

    def update_job(self, job_id: str, **patch):
        with self.db:
            self.db.execute("""
                UPDATE entries SET body=json_patch(body,?),updated_at=?
                WHERE id=? AND kind='job' AND state='working'
            """, (json.dumps(patch), timestamp(), job_id))

    def start_event(self, lesson_id: str, step: str, label: str):
        key, now = str(uuid4()), timestamp()
        data = {"step": step, "label": label, "state": "working", "message": None, "finished_at": None}
        with self.db:
            self.db.execute("""
                INSERT INTO entries(id,owner_id,lesson_id,kind,body,created_at,updated_at)
                SELECT ?,owner_id,id,'event',?,?,? FROM lessons WHERE id=?
            """, (key, json.dumps(data), now, now, lesson_id))
        return key

    def update_event(self, event_id: str | None, state: str, message: str):
        now = timestamp()
        with self.db:
            self.db.execute("""
                UPDATE entries SET body=json_set(body,'$.state',?,'$.message',?,'$.finished_at',?),updated_at=?
                WHERE id=? AND kind='event'
            """, (state, message, None if state == "working" else now, now, event_id))

    def finish_video(self, job: dict, result: dict, revision: int, summary: str):
        key = str(uuid4())
        path = self.videos / f"{key}.mp4"
        video = dict(storage_path=path.name, plan_rev=revision, seconds=result["seconds"],
                     voice=result["voice"], captions=bool(result["captions"]),
                     chapters=result.get("chapters"), music=result.get("music"),
                     speed=result.get("speed"), target=result.get("target"))
        metrics = dict(video_id=key, seconds=result["seconds"], took=result["took"], stages=result["stages"])
        done = dict(state="done", progress=1, message=summary, result=metrics)
        try:
            # The private file only becomes visible through the video row after commit.
            shutil.copyfile(result["mp4"], path)
            now = timestamp()
            with self.db:
                changed = self.db.execute("""
                    UPDATE entries SET body=?, updated_at=? WHERE kind='job' AND state='working'
                    AND id=? AND lesson_id=? AND owner_id=?
                """, (json.dumps(done), now, job["id"], job["lesson_id"], job["owner_id"]))
                if not changed.rowcount:
                    raise StoreError("Job is no longer active")
                self.db.execute("""
                    INSERT INTO entries(id,owner_id,lesson_id,kind,body,created_at,updated_at)
                    VALUES(?,?,?,'video',?,?,?)
                """, (key, job["owner_id"], job["lesson_id"], json.dumps(video), now, now))
                self.db.execute("""
                    UPDATE lessons SET body=json_set(body,'$.stage','review'), updated_at=?
                    WHERE id=? AND json_extract(body,'$.stage')='video'
                """, (now, job["lesson_id"]))
        except Exception:
            path.unlink(missing_ok=True)
            raise

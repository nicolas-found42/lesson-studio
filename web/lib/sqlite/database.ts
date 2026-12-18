import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, isAbsolute } from "node:path";
import type { LessonRow } from "@/lib/lesson-view";
import type { CommentRow } from "@/lib/slides-types";
import type { Activity, VideoJob } from "@/lib/lesson-steps";
import type { Plan, Section } from "@/lib/ai/prompts";
import type { VideoSummary } from "@/lib/video-data";
import type { Theme } from "@/lib/theme";
import { activeProfile } from "@/lib/config";
import { isUuid } from "@/lib/ids";
import { JOB_SILENT_SEC, QUEUE_PATIENCE_SEC } from "@/lib/lesson-steps";
import { videoRequestMessage } from "@/lib/video-errors";

function dataDir() {
  const dir = process.env.STUDIO_DATA_DIR || join(homedir(), ".lesson-studio", "data");
  if (!isAbsolute(dir)) throw Error("STUDIO_DATA_DIR must be an absolute path.");
  return dir;
}
export function videoPath(name: string) {
  if (!name.endsWith(".mp4") || !isUuid(name.slice(0, -4))) throw Error("Invalid media name");
  return join(dataDir(), "videos", name);
}

export function openDatabase(file: string) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(readFileSync(join(process.cwd(), "lib/sqlite/schema.sql"), "utf8"));
  return db;
}

let connection: DatabaseSync;
export function database() {
  if (process.env.NODE_ENV === "production" && !process.env.STUDIO_DATA_DIR) {
    throw Error("Set a persistent STUDIO_DATA_DIR or start with npm run studio.");
  }
  return (connection ??= openDatabase(join(dataDir(), "studio.sqlite")));
}

export function transaction<T>(db: DatabaseSync, action: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = action();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

type LessonPatch = Partial<Pick<LessonRow, "title" | "stage" | "plan" | "idea" | "settings" | "final_video_id">>;
type HistoryEntry = { label: string; sections: Section[]; comment?: string; dismiss?: boolean };
export const KEEP_VERSIONS = 20;

type Entry = {
  comment: CommentRow;
  version: { snapshot: { label: string; sections: Section[] } };
  event: Activity;
  job: VideoJob;
  video: VideoSummary & { storage_path: string };
};
type Template = { name: string; theme: Theme; source: "pptx" | "form"; is_default: boolean };
type Meta = { id: string; owner_id: string; created_at: string; updated_at: string };
type Stored = Record<string, SQLInputValue>;
function unpack<T>(row: Stored): T & Meta {
  const { body, ...meta } = row;
  return { ...JSON.parse(String(body)), ...meta };
}

// Each request gets the authenticated owner's view. The worker opens its own connection.
export class Studio {
  constructor(
    private readonly db: DatabaseSync,
    readonly owner: string,
  ) {}

  lesson(id: string) {
    const row = this.db.prepare("SELECT * FROM lessons WHERE owner_id=? AND id=?").get(this.owner, id);
    return row ? unpack<LessonRow>(row) : null;
  }

  lessons() {
    return this.db
      .prepare("SELECT * FROM lessons WHERE owner_id=? ORDER BY updated_at DESC")
      .all(this.owner)
      .map(unpack<LessonRow>);
  }

  addLesson(body: Pick<LessonRow, "title" | "stage" | "idea"> & Partial<Pick<LessonRow, "settings">>) {
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    this.db
      .prepare("INSERT INTO lessons VALUES(?,?,?,?,?)")
      .run(
        id,
        this.owner,
        JSON.stringify({ settings: null, slides: null, design: null, plan: null, plan_rev: 0, final_video_id: null, ...body }),
        now,
        now,
      );
    return this.lesson(id)!;
  }

  updateLesson(id: string, patch: LessonPatch, expectedRevision?: number) {
    return this.writeLesson(id, patch, expectedRevision) !== null;
  }

  // Return the exact revision we committed, even if a second tab immediately edits again.
  savePlan(id: string, patch: LessonPatch & { plan: Plan }, expected: number, history?: HistoryEntry) {
    if (!Number.isSafeInteger(expected) || expected < 0) return null;
    try {
      return this.writeLesson(id, patch, expected, history);
    } catch {
      return null; // transaction rolled back, including any version and comment changes
    }
  }

  private writeLesson(id: string, patch: LessonPatch, expected?: number, history?: HistoryEntry) {
    return transaction(this.db, () => {
      const row = this.db.prepare("SELECT body FROM lessons WHERE owner_id=? AND id=?").get(this.owner, id);
      if (!row) return null;
      const current: LessonRow = JSON.parse(String(row.body));
      let revision = current.plan_rev ?? 0;
      if (expected !== undefined && revision !== expected) return null;
      if ((patch.plan || patch.settings) && this.busy(id)) return null;
      if (patch.final_video_id && !this.entry("video", id, patch.final_video_id)) return null;
      if (patch.plan && JSON.stringify(current.plan) !== JSON.stringify(patch.plan)) revision++;
      if (history) {
        if (history.comment) {
          if (this.entry("comment", id, history.comment)?.status !== "open") return null;
          this.change("comment", id, history.comment, { status: "applied" });
        }
        this.add("version", id, { snapshot: { label: history.label, sections: history.sections } });
        this.trimHistory(id, KEEP_VERSIONS);
        if (history.dismiss) this.dismissComments(id);
      }
      this.db.prepare("UPDATE lessons SET body=?, updated_at=? WHERE owner_id=? AND id=?")
        .run(JSON.stringify({ ...current, ...patch, plan_rev: revision }), new Date().toISOString(), this.owner, id);
      return revision;
    });
  }

  // Only the unchanged brief that launched a provider request may receive its answer.
  saveIdeas(source: LessonRow, next: LessonRow["idea"]) {
    return this.db.prepare(`UPDATE lessons SET body=json_set(body,'$.idea',json(?)), updated_at=?
      WHERE owner_id=? AND id=? AND json_extract(body,'$.stage')='idea'
      AND json_extract(body,'$.idea') IS json_extract(?,'$')`)
      .run(JSON.stringify(next), new Date().toISOString(), this.owner, source.id, JSON.stringify(source.idea)).changes > 0;
  }

  private approvedId(row: LessonRow) {
    if (row.final_video_id === undefined && row.stage === "published") {
      return this.entries("video", row.id, 1)[0]?.id ?? null;
    }
    return row.final_video_id ?? null;
  }

  private reviewId(video: string) {
    return this.db.prepare("SELECT review_id FROM draft_reviews WHERE video_id=?").get(video)?.review_id ?? "";
  }

  // Check the form snapshot under the same write lock as the approval trigger.
  selectVideo(lesson: string, video: string | null, previous: string | null, review: string) {
    return transaction(this.db, () => {
      const row = this.lesson(lesson);
      if (!row || this.approvedId(row) !== previous) return false;
      if (video !== null && (!this.entry("video", lesson, video) || this.reviewId(video) !== review)) return false;
      this.db.prepare(`UPDATE lessons SET body=json_set(body,'$.final_video_id',?,'$.stage',?), updated_at=?
        WHERE owner_id=? AND id=?`)
        .run(video, video === null ? row.stage : "published", new Date().toISOString(), this.owner, lesson);
      return true;
    });
  }

  clearApproval(lesson: string, video: string) {
    return this.selectVideo(lesson, null, video, "");
  }

  templates() {
    return this.db
      .prepare("SELECT * FROM templates WHERE owner_id=? ORDER BY created_at DESC")
      .all(this.owner)
      .map(unpack<Template>);
  }

  template(id: string) {
    const row = this.db.prepare("SELECT * FROM templates WHERE owner_id=? AND id=?").get(this.owner, id);
    return row ? unpack<Template>(row) : null;
  }

  saveTemplate(id: string, name: string, theme: Theme, source: Template["source"]) {
    const now = new Date().toISOString();
    if (id) {
      const existing = this.template(id);
      if (!existing) return null;
      this.db
        .prepare("UPDATE templates SET body=?, updated_at=? WHERE owner_id=? AND id=?")
        .run(JSON.stringify({ name, theme, source: existing.source, is_default: existing.is_default }), now, this.owner, id);
      return id;
    }
    const key = crypto.randomUUID();
    this.db
      .prepare("INSERT INTO templates VALUES(?,?,?,?,?)")
      .run(key, this.owner, JSON.stringify({ name, theme, source, is_default: false }), now, now);
    return key;
  }

  deleteTemplate(id: string) {
    return this.db.prepare("DELETE FROM templates WHERE owner_id=? AND id=?").run(this.owner, id).changes;
  }

  defaultTemplate(id: string) {
    return transaction(this.db, () => {
      if (id !== "builtin" && !this.template(id)) return false;
      this.db
        .prepare(
          "UPDATE templates SET body=json_set(body,'$.is_default',json('false')) WHERE owner_id=? AND json_extract(body,'$.is_default')=1",
        )
        .run(this.owner);
      this.db
        .prepare("UPDATE templates SET body=json_set(body,'$.is_default',json('true')) WHERE owner_id=? AND id=?")
        .run(this.owner, id);
      return true;
    });
  }

  saveRecording(lesson: string, path: string, bytes: Uint8Array) {
    this.db.prepare("INSERT INTO recordings VALUES(?,?,?,?)").run(path, this.owner, lesson, bytes);
  }

  recording(lesson: string, path: string) {
    const row = this.db.prepare("SELECT bytes FROM recordings WHERE owner_id=? AND lesson_id=? AND path=?")
      .get(this.owner, lesson, path);
    return row?.bytes instanceof Uint8Array ? row.bytes : null;
  }

  saveImage(lesson: string, name: string, bytes: Uint8Array) {
    this.db.prepare("INSERT INTO images VALUES(?,?,?,?)").run(name, this.owner, lesson, bytes);
  }

  image(path: string) {
    const bytes = this.db.prepare("SELECT bytes FROM images WHERE owner_id=? AND path=?").get(this.owner, path)?.bytes;
    return bytes instanceof Uint8Array ? Buffer.from(bytes) : null;
  }

  entry<K extends keyof Entry>(kind: K, lesson: string, id: string) {
    const row = this.db
      .prepare("SELECT * FROM entries WHERE owner_id=? AND lesson_id=? AND kind=? AND id=?")
      .get(this.owner, lesson, kind, id);
    return row ? unpack<Entry[K]>(row) : null;
  }

  entries<K extends keyof Entry>(kind: K, lesson: string, limit: number, before?: Pick<Activity, "created_at" | "id">) {
    return this.db
      .prepare(
        `SELECT * FROM entries WHERE owner_id=? AND lesson_id=? AND kind=?
      AND (created_at,id)<(?,?) ORDER BY created_at DESC,id DESC LIMIT ?`,
      )
      .all(this.owner, lesson, kind, before?.created_at ?? "9999", before?.id ?? "", limit)
      .map(unpack<Entry[K]>);
  }

  add<K extends "event" | "comment" | "version" | "job">(kind: K, lesson: string, data: Omit<Entry[K], keyof Meta>) {
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    this.db
      .prepare("INSERT INTO entries(id,owner_id,lesson_id,kind,body,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run(id, this.owner, lesson, kind, JSON.stringify(data), now, now);
    return id;
  }

  change<K extends "event" | "comment">(kind: K, lesson: string, id: string, patch: Partial<Entry[K]>) {
    return this.db
      .prepare("UPDATE entries SET body=json_patch(body,?), updated_at=? WHERE owner_id=? AND lesson_id=? AND kind=? AND id=?")
      .run(JSON.stringify(patch), new Date().toISOString(), this.owner, lesson, kind, id).changes;
  }

  dismissComments(lesson: string) {
    this.db
      .prepare(
        "UPDATE entries SET body=json_set(body,'$.status','dismissed') WHERE owner_id=? AND lesson_id=? AND kind='comment' AND json_extract(body,'$.status')='open'",
      )
      .run(this.owner, lesson);
  }

  dropComment(lesson: string, id: string) {
    this.db.prepare("DELETE FROM entries WHERE owner_id=? AND lesson_id=? AND kind='comment' AND id=?").run(this.owner, lesson, id);
  }

  trimHistory(lesson: string, limit: number) {
    this.db
      .prepare(
        `DELETE FROM entries WHERE id IN (SELECT id FROM entries WHERE owner_id=? AND lesson_id=? AND kind='version'
      ORDER BY created_at DESC,id DESC LIMIT -1 OFFSET ?)`,
      )
      .run(this.owner, lesson, limit);
  }

  count(kind: "job" | "video", since: number) {
    const row = this.db
      .prepare(
        `SELECT count(*) AS n FROM entries WHERE owner_id=? AND kind=? AND created_at>=?
      AND (kind='video' OR state IN ('queued','working','done'))`,
      )
      .get(this.owner, kind, new Date(since).toISOString());
    return Number(row?.n);
  }

  private expireJobs() {
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE entries SET body=json_set(body,'$.state','error','$.message','Video interrupted. Try again.'),updated_at=?
      WHERE owner_id=? AND kind='job' AND ((state='queued' AND created_at<?) OR (state='working' AND updated_at<?))`,
      )
      .run(
        new Date(now).toISOString(),
        this.owner,
        new Date(now - QUEUE_PATIENCE_SEC * 1000).toISOString(),
        new Date(now - JOB_SILENT_SEC * 1000).toISOString(),
      );
  }

  busy(lesson: string) {
    this.expireJobs();
    return !!this.db
      .prepare("SELECT 1 FROM entries WHERE owner_id=? AND lesson_id=? AND kind='job' AND state IN ('queued','working')")
      .get(this.owner, lesson);
  }

  queue(lesson: string, day: number, revision?: number) {
    return transaction(this.db, () => {
      const account = this.db.prepare("SELECT approved, suspended, daily_render_limit FROM accounts WHERE id=?").get(this.owner);
      const row = this.lesson(lesson);
      if (!account || !activeProfile({ approved: !!account.approved, suspended: !!account.suspended }))
        return videoRequestMessage({ message: "suspended" });
      if (!row) return videoRequestMessage({ message: "not_found" });
      if (revision !== undefined && revision !== (row.plan_rev ?? 0)) return "The script changed. Refresh before rendering.";
      if (!row.plan?.sections.length || !["video", "review", "published"].includes(row.stage))
        return videoRequestMessage({ message: "not_ready" });
      if (this.busy(lesson)) return videoRequestMessage({ message: "already_running" });
      if (this.count("job", day) >= Number(account.daily_render_limit))
        return videoRequestMessage({ message: `daily_limit:${account.daily_render_limit}` });
      this.add("job", lesson, { state: "queued", message: "Waiting for the video maker", progress: 0 });
      return null;
    });
  }

  deleteVideo(lesson: string, id: string, review = "") {
    const removed = transaction(this.db, () => {
      const item = this.entry("video", lesson, id);
      const row = this.lesson(lesson);
      if (!item || !row || this.approvedId(row) === id || this.reviewId(id) !== review) return null;
      this.db.prepare("DELETE FROM entries WHERE owner_id=? AND id=? AND kind='video'").run(this.owner, id);
      return item.storage_path;
    });
    if (!removed) return false;
    try {
      unlinkSync(videoPath(removed));
    } catch {
      console.error("Could not remove unlisted video", id);
    }
    return true;
  }
}

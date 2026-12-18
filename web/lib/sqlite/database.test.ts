import { expect, it, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Studio, openDatabase, videoPath } from "./database";
import { register, passwordHash, authenticate, newSession, sessionProfile, revoke } from "./auth";
import { DEFAULT_THEME } from "@/lib/theme";
import { saveVersion, fetchVersions } from "@/lib/slides-data";
import { fetchLatestVideo, fetchVideoJob } from "@/lib/video-data";
import { fetchActivity, logDone, startActivity } from "@/lib/events";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function setup(file = ":memory:") {
  const db = openDatabase(file);
  const author = new Studio(db, register(db, "first@test.test", "first", { google: "first" })!);
  const other = new Studio(db, register(db, "second@test.test", "second", { google: "second" })!);
  const { id } = author.addLesson({ title: "Lesson", stage: "idea", idea: null });
  return { db, author, other, id };
}
const plan = {
  title: "Plan",
  objective: "Learn",
  sections: [
    { design: "cover" as const, heading: "Start", points: [], narration: "Hi" },
    { design: "bullets" as const, heading: "Finish", points: [], narration: "Bye" },
  ],
};

it("persists private lessons, preferences and screenshots across restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const path = join(dir, "studio.sqlite");
    const { db, author, other, id } = setup(path);
    const key = author.saveTemplate("", "My look", DEFAULT_THEME, "form")!;
    author.defaultTemplate(key);
    author.saveImage(id, "path", Buffer.from("photo"));
    expect(other.lesson(id)).toBeNull();
    expect(other.updateLesson(id, { title: "Changed" })).toBe(false);
    expect(other.defaultTemplate(key)).toBe(false);
    expect(other.deleteTemplate(key)).toBe(0);
    expect(other.image("path")).toBeNull();
    expect(() => other.saveImage(id, "second", Buffer.from("invalid"))).toThrow();
    db.close();
    const reopened = openDatabase(path);
    const store = new Studio(reopened, author.owner);
    expect(store.lessons()[0].title).toBe("Lesson");
    expect(store.template(key)?.is_default).toBe(true);
    expect(store.image("path")?.toString()).toBe("photo");
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("limits a recording to its author and lesson and removes it with the lesson", () => {
  const { db, author, other, id } = setup();
  const second = author.addLesson({ title: "Second", stage: "idea", idea: null });
  author.saveRecording(id, "take", Buffer.from("audio"));
  expect(other.recording(id, "take")).toBeNull();
  expect(author.recording(second.id, "take")).toBeNull();
  expect(() => other.saveRecording(id, "bad", Buffer.from("bad"))).toThrow();
  expect(Buffer.from(author.recording(id, "take")!).toString()).toBe("audio");
  db.prepare("DELETE FROM lessons WHERE id=?").run(id);
  expect(author.recording(id, "take")).toBeNull();
  db.close();
});

it("checks passwords and session lifetime, without linking an existing email to a new identity", async () => {
  vi.stubEnv("REQUIRE_APPROVAL", "true");
  const { db } = setup();
  const id = register(db, "test@example.test", "Ada", { password: await passwordHash("a long password") })!;
  expect(register(db, "TEST@example.test", "Ada", { google: "other" })).toBeNull();
  expect(await authenticate(db, "test@example.test", "a long password")).toBe(id);
  expect(await authenticate(db, "test@example.test", "wrong")).toBeNull();
  const token = newSession(db, id);
  expect(sessionProfile(db, token)).toMatchObject({ id, approved: false });
  expect(db.prepare("SELECT digest FROM sessions").get()?.digest).not.toBe(token);
  revoke(db, token);
  expect(sessionProfile(db, token)).toBeNull();
  const next = newSession(db, id);
  db.exec("UPDATE sessions SET expires=0");
  expect(sessionProfile(db, next)).toBeNull();
  db.close();
});

it("locks edits during a render, allows a retry after interruption and counts successful requests", async () => {
  const { db, id, author, other } = setup();
  expect(other.queue(id, 0)).toContain("wasn't found");
  expect(author.queue(id, 0)).toContain("Video step");
  expect(await fetchVideoJob(author, id)).toBeNull();
  author.updateLesson(id, { plan, stage: "video" });
  author.updateLesson(id, { plan });
  expect(author.lesson(id)?.plan_rev).toBe(1);
  db.exec("UPDATE accounts SET daily_render_limit=1");
  expect(author.queue(id, 0)).toBeNull();
  expect(author.queue(id, 0)).toContain("already");
  expect(author.updateLesson(id, { settings: { captions: false } })).toBe(false);
  expect((await fetchVideoJob(author, id))?.state).toBe("queued");
  db.exec("UPDATE entries SET created_at='2000'");
  expect(author.queue(id, 0)).toBeNull();
  db.exec("UPDATE entries SET body=json_set(body,'$.state','working'),updated_at='2000' WHERE state='queued'");
  expect(author.queue(id, 0)).toBeNull();
  db.exec("UPDATE entries SET body=json_set(body,'$.state','done') WHERE state='queued'");
  expect(author.queue(id, 0)).toContain("limit of 1");
  expect(author.count("job", Date.now() + 1000)).toBe(0);
  db.close();
});

it("keeps approved media private and blocks deleting it", async () => {
  const { db, id, author, other } = setup();
  expect(await fetchLatestVideo(author, id, "My lesson")).toBeNull();
  const key = crypto.randomUUID();
  db.prepare("INSERT INTO entries (id,owner_id,lesson_id,kind,body,created_at,updated_at) VALUES(?,?,?,'video',?,'2026','2026')").run(
    key,
    author.owner,
    id,
    JSON.stringify({ storage_path: key + ".mp4", plan_rev: 2, seconds: 32 }),
  );
  expect(await fetchLatestVideo(author, id, "My lesson")).toMatchObject({
    url: "/api/video/" + id + "/" + key,
    downloadUrl: "/api/video/" + id + "/" + key + "?download=my-lesson.mp4",
    seconds: 32,
  });
  expect(await fetchLatestVideo(other, id, "My lesson")).toBeNull();
  expect(author.updateLesson(id, { final_video_id: "absent" })).toBe(false);
  expect(author.updateLesson(id, { final_video_id: key })).toBe(true);
  expect(author.deleteVideo(id, key)).toBe(false);
  expect(() => videoPath("../file.mp4")).toThrow();
  db.close();
});

it("paginates activity, handles failures and limits version history per lesson", async () => {
  const { db, id, author, other } = setup();
  const a = await startActivity(author, id, "idea", "Ideas");
  expect((await fetchActivity(author, id)).rows[0].state).toBe("working");
  await a.done("three");
  const b = await startActivity(author, id, "outline", "Draft");
  await b.fail("failed");
  await logDone(author, id, "idea", "Approval");
  const first = await fetchActivity(author, id, 2);
  expect(first.more).toBe(true);
  const last = await fetchActivity(author, id, 2, first.rows[1]);
  expect(last.more).toBe(false);
  expect([...first.rows, ...last.rows].map((r) => r.state).sort()).toEqual(["done", "done", "error"]);
  expect((await fetchActivity(other, id)).rows).toHaveLength(0);
  for (let i = 0; i < 22; i++) await saveVersion(author, id, String(i), plan.sections);
  expect(author.entries("version", id, 40)).toHaveLength(20);
  expect(await fetchVersions(other, id)).toEqual([]);
  db.close();
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await fetchActivity(author, id)).available).toBe(false);
  await (await startActivity(author, id, "idea", "Ideas")).done();
});

it("rejects a narration save based on a superseded revision", () => {
  const { author, id } = setup();
  author.updateLesson(id, { plan, stage: "review" });
  expect(author.updateLesson(id, { plan: { ...plan, title: "Second" } }, 1)).toBe(true);
  expect(author.updateLesson(id, { plan }, 1)).toBe(false);
  expect(author.lesson(id)?.plan?.title).toBe("Second");
});

it("rejects stale and foreign approval removal and keeps the new cut protected", () => {
  const { db, author, other, id } = setup();
  for (const key of ["first", "second"]) {
    db.prepare("INSERT INTO entries VALUES(?,?,?,'video','{}','now','now')").run(key, author.owner, id);
    expect(author.updateLesson(id, { stage: "published", final_video_id: key })).toBe(true);
  }
  expect(author.clearApproval(id, "first")).toBe(false);
  expect(other.clearApproval(id, "second")).toBe(false);
  expect(author.lesson(id)?.final_video_id).toBe("second");
  expect(author.deleteVideo(id, "second")).toBe(false);
  expect(author.clearApproval(id, "second")).toBe(true);
  expect(author.lesson(id)?.final_video_id).toBeNull();
  db.close();
});

it("discards provider responses after brief changes or approval", () => {
  const { db, author, id } = setup();
  const original = author.lesson(id)!;
  const idea = { prompt: "Revised" };
  author.updateLesson(id, { idea });
  expect(author.saveIdeas(original, { prompt: "Old" })).toBe(false);
  expect(author.saveIdeas(author.lesson(id)!, { ...idea, round: 2 })).toBe(true);
  const pending = author.lesson(id)!;
  author.updateLesson(id, { stage: "outline" });
  expect(author.saveIdeas(pending, { prompt: "Delayed" })).toBe(false);
  expect(author.lesson(id)?.idea?.prompt).toBe("Revised");
  db.close();
});

it("advances acknowledged saves and refuses stale approval, render and history requests", () => {
  const { db, author, id } = setup();
  const first = author.savePlan(id, { plan, stage: "video" }, 0)!;
  expect(first).toBe(1);
  expect(author.savePlan(id, { plan }, first)).toBe(1);
  const next = { ...plan, title: "Newer" };
  expect(author.savePlan(id, { plan: next }, first)).toBe(2);
  expect(author.savePlan(id, { plan, stage: "published" }, first, { label: "Old", sections: plan.sections })).toBeNull();
  expect(author.queue(id, 0, first)).toContain("changed");
  expect(author.entries("version", id, 5)).toHaveLength(0);
  expect(author.lesson(id)).toMatchObject({ stage: "video", plan: next });
  expect(author.queue(id, 0, 2)).toBeNull();
  db.close();
});

it("rolls back suggestion, history and plan on a failed version insert", () => {
  const { db, author, id } = setup();
  author.updateLesson(id, { plan });
  const comment = author.add("comment", id, { body: "Change", slide_index: 0, status: "open", range: null, patch: plan.sections[0] });
  const history = { label: "Before", sections: plan.sections, comment };
  const change = () => author.savePlan(id, { plan: { ...plan, title: "Changed" } }, 1, history);
  db.exec("CREATE TRIGGER fail_version BEFORE INSERT ON entries WHEN NEW.kind='version' BEGIN SELECT RAISE(ABORT,'test'); END");
  expect(change()).toBeNull();
  expect(author.lesson(id)?.plan).toEqual(plan);
  expect(author.entry("comment", id, comment)?.status).toBe("open");
  db.exec("DROP TRIGGER fail_version");
  expect(change()).toBe(2);
  expect(author.entries("version", id, 5)).toHaveLength(1);
  expect(author.entry("comment", id, comment)?.status).toBe("applied");
  db.close();
});

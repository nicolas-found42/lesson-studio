import { expect, it, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Studio, openDatabase } from "./database";
import { register, passwordHash, authenticate, newSession, sessionProfile, revoke } from "./auth";
import { DEFAULT_THEME } from "@/lib/theme";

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

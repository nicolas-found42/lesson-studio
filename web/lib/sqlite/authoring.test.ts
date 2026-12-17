import { expect, it, vi } from "vitest";
import { Studio, openDatabase } from "./database";
import { register } from "./auth";
import { savePlan, approveOutline } from "@/app/(app)/lessons/actions";
import { saveSlides, approveSlides, resolveChange, restoreVersion } from "@/app/(app)/lessons/slide-actions";
import { makeVideo, saveNarration } from "@/app/(app)/lessons/video-actions";

let author: Studio;
vi.mock("./server", () => ({ authorStore: async () => author }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function setup() {
  const db = openDatabase(":memory:");
  author = new Studio(db, register(db, "author@example.test", "Author", { google: "test" })!);
  const { id } = author.addLesson({ title: "Recap", stage: "video", idea: null });
  const sections = ["Start", "Finish"].map(heading => ({ heading, design: "bullets" as const, points: [], narration: heading }));
  const plan = { title: "Recap", objective: "Share", sections, rev: 1, approved: true };
  author.updateLesson(id, { plan });
  const fd = new FormData();
  fd.set("lessonId", id);
  fd.set("draft", JSON.stringify(plan));
  fd.set("sections", JSON.stringify(sections));
  fd.set("revision", "1");
  return { db, id, plan, sections, fd };
}

it("refuses stale browser saves, approvals, restores and renders after successive autosaves", async () => {
  const { db, id, plan, sections, fd } = setup();
  const version = author.add("version", id, { snapshot: { label: "Original", sections } });
  const edit = await savePlan(id, { ...plan, title: "Second" }, 1);
  expect(edit.revision).toBe(2);
  const next = [{ ...sections[0], narration: "New words" }, sections[1]];
  expect(await saveSlides(id, next, edit.revision!)).toEqual({ revision: 3 });
  expect((await savePlan(id, plan, 1)).error).toBeTruthy();
  expect((await saveSlides(id, sections, 1)).error).toBeTruthy();
  expect((await approveOutline(null, fd))?.error).toBeTruthy();
  expect((await approveSlides(null, fd))?.error).toBeTruthy();
  expect((await restoreVersion(id, version, 1)).error).toBeTruthy();
  expect((await saveNarration(id, 1, sections)).error).toBeTruthy();
  expect((await makeVideo(null, fd))?.error).toContain("changed");
  expect(author.lesson(id)?.plan?.sections[0].narration).toBe("New words");
  expect(author.entries("version", id, 10)).toHaveLength(1);
  expect(author.entries("job", id, 10)).toHaveLength(0);
  db.close();
});

it("refuses a suggestion for replaced text, permits dismissal and commits a current edit once", async () => {
  const { db, id, sections } = setup();
  const suggest = (heading: string) => author.add("comment", id, {
    slide_index: 0, original: { ...sections[0], heading }, patch: { ...sections[0], narration: "Revised" },
    body: "Edit", range: null, status: "open",
  });
  const stale = suggest("Old");
  expect((await resolveChange(id, stale, true, 1)).error).toContain("different text");
  expect((await resolveChange(id, stale, false, 1)).error).toBeUndefined();
  const current = suggest("Start");
  expect((await resolveChange(id, current, true, 1)).revision).toBe(2);
  expect((await resolveChange(id, current, true, 2)).error).toBeTruthy();
  expect(author.entries("version", id, 10)).toHaveLength(1);
  expect(author.lesson(id)?.plan?.sections[0].narration).toBe("Revised");
  db.close();
});

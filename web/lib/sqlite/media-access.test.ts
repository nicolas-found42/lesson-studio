import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { Studio, openDatabase } from "./database";
import { register } from "./auth";
import { Reviews } from "./reviews";
import { GET as handout } from "@/app/api/handout/[id]/route";
import { GET as movie } from "@/app/api/video/[lesson]/[id]/route";

let actor: Studio;
const db = openDatabase(":memory:");
vi.mock("./server", () => ({ apiStore: async () => actor }));
vi.mock("./database", async importOriginal => ({
  ...await importOriginal<typeof import("./database")>(), database: () => db,
}));
afterEach(() => { vi.unstubAllEnvs(); });

it("checks range access per render and exports only the owner's matching approved revision", async () => {
  const dir = mkdtempSync(join(tmpdir(), "review-media-"));
  try {
    vi.stubEnv("STUDIO_DATA_DIR", dir);
    vi.stubEnv("REQUIRE_APPROVAL", "false");
    const owner = new Studio(db, register(db, "a@example.test", "A", { google: "a" })!);
    const guest = new Studio(db, register(db, "b@example.test", "B", { google: "b" })!);
    const { id } = owner.addLesson({ title: "Notes", stage: "review", idea: null });
    const plan = { title: "Notes", objective: "Check", sections: [{ design: "cover" as const, heading: "Recap", points: [], narration: "Check the due date." }] };
    owner.updateLesson(id, { plan });
    const video = crypto.randomUUID();
    const file = video + ".mp4";
    mkdirSync(join(dir, "videos"));
    writeFileSync(join(dir, "videos", file), "0123456789");
    db.prepare("INSERT INTO entries VALUES(?,?,?,'video',?,'now','now')")
      .run(video, owner.owner, id, JSON.stringify({ storage_path: file, seconds: 10, plan_rev: 1 }));
    const bundle = () => handout(new Request("http://localhost/?video=" + video), { params: Promise.resolve({ id }) });
    const range = (lesson = id) => movie(new Request("http://localhost/", { headers: { range: "bytes=2-4" } }),
      { params: Promise.resolve({ lesson, id: video }) });
    actor = guest;
    const reviews = new Reviews(db, owner.owner);
    expect((await range()).status).toBe(404);
    expect(reviews.invite(video, "b@example.test")).toBe(true);
    expect((await range("other")).status).toBe(404);
    const response = await range();
    expect(response.status).toBe(206);
    expect(await response.text()).toBe("234");
    expect((await bundle()).status).toBe(404);
    reviews.close(video, reviews.access(video)!.review);
    expect((await range()).status).toBe(404);
    actor = owner;
    expect((await bundle()).status).toBe(409);
    owner.updateLesson(id, { final_video_id: video });
    const zip = await JSZip.loadAsync(await (await bundle()).arrayBuffer());
    expect(await zip.file("guide.txt")!.async("string")).toContain("Check the due date.");
    expect(await zip.file("lesson.mp4")!.async("string")).toBe("0123456789");
    expect(JSON.parse(await zip.file("manifest.json")!.async("string")).sha256)
      .toBe(createHash("sha256").update("0123456789").digest("hex"));
    owner.updateLesson(id, { plan: { ...plan, title: "Next" } });
    expect((await bundle()).status).toBe(409);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    db.close();
  }
});

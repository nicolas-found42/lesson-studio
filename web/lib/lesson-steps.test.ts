import { describe, expect, it } from "vitest";
import { advanceStage, canDeleteVideo, canEditStep, describeLesson, fmtAge, hasReached, isStale, JOB_SILENT_SEC, nextStep, openableStep, QUEUE_PATIENCE_SEC, runningActivity, STALE_AFTER_SEC, type Activity, type VideoJob } from "@/lib/lesson-steps";

const NOW = Date.parse("2026-11-25T12:00:00Z");
const ago = (sec: number) => new Date(NOW - sec * 1000).toISOString();
const act = (p: Partial<Activity>): Activity => ({
  id: "a", step: "outline", label: "Writing the outline and script", state: "done", message: null, created_at: ago(60), finished_at: ago(50), ...p,
});
const base = { stage: "outline" as const, hasProposals: true, hasPlan: false, activities: [] as Activity[], nowMs: NOW };

describe("fmtAge", () => {
  it("uses seconds, then minutes, with correct plurals", () => {
    expect(fmtAge(1)).toBe("1 second");
    expect(fmtAge(12)).toBe("12 seconds");
    expect(fmtAge(60)).toBe("1 minute");
    expect(fmtAge(185)).toBe("3 minutes");
  });
});

describe("runningActivity", () => {
  it("finds the newest working step and flags one that has run too long", () => {
    const fresh = runningActivity([act({ state: "working", created_at: ago(10) })], NOW)!;
    expect(fresh.stalled).toBe(false);
    expect(fresh.ageSec).toBeCloseTo(10, 5);
    expect(runningActivity([act({ state: "working", created_at: ago(STALE_AFTER_SEC + 5) })], NOW)!.stalled).toBe(true);
    expect(runningActivity([act({ state: "done" })], NOW)).toBeNull();
  });
});

describe("what is happening now", () => {
  it("says a step is working, and for how long", () => {
    const r = describeLesson({ ...base, activities: [act({ state: "working", created_at: ago(12) })] });
    expect(r.running).toBe(true);
    expect(r.now.kind).toBe("working");
    expect(r.now.title).toBe("Writing the outline and script…");
    expect(r.now.detail).toContain("Started 12 seconds ago");
    expect(r.steps.find((s) => s.key === "outline")!.status).toBe("Working…");
  });

  it("says a step was interrupted when it never reported back", () => {
    const r = describeLesson({ ...base, activities: [act({ state: "working", created_at: ago(600) })] });
    expect(r.running).toBe(false);
    expect(r.now.kind).toBe("stalled");
    expect(r.steps.find((s) => s.key === "outline")!.status).toBe("Interrupted");
  });

  it("shows the last failure on this step, and clears it after a later success", () => {
    const failed = describeLesson({ ...base, activities: [act({ state: "error", message: "The AI is busy right now." })] });
    expect(failed.now.kind).toBe("error");
    expect(failed.now.detail).toContain("The AI is busy right now.");
    const retried = describeLesson({ ...base, activities: [act({ state: "error", created_at: ago(120) }), act({ id: "b", state: "done", created_at: ago(30) })] });
    expect(retried.now.kind).toBe("your-turn");
  });

  it("ignores a failure from a different step", () => {
    const r = describeLesson({ ...base, activities: [act({ step: "idea", state: "error" })] });
    expect(r.now.kind).toBe("your-turn");
  });

  it("tells the user what to do on each built step, and that nothing is running", () => {
    expect(describeLesson({ ...base, stage: "idea", hasProposals: false }).now.title).toBe("Get ideas");
    expect(describeLesson({ ...base, stage: "idea" }).now.title).toBe("Pick an idea");
    expect(describeLesson(base).now.title).toBe("Set the length");
    expect(describeLesson({ ...base, hasPlan: true }).now.title).toBe("Check the script");
    const slides = describeLesson({ ...base, stage: "slides", hasPlan: true }).now;
    expect(slides.title).toBe("Check the slides");
    expect(slides.detail).toMatch(/approve/i);
  });

  it("is honest about a step that is not built: not 'current', not 'in progress' (future steps use this)", () => {
    const built = ["idea", "outline", "slides"] as const;
    const r = describeLesson({ ...base, stage: "video", hasPlan: true, built });
    expect(r.now.kind).toBe("blocked");
    expect(r.now.title).toBe("Video isn't available yet");
    expect(r.now.detail).toContain("nothing is running");
    expect(r.steps.find((s) => s.key === "video")!.status).toBe("Not available yet");
    expect(r.steps.find((s) => s.key === "review")!.status).toBe("Not built yet");
    expect(r.running).toBe(false);
  });

  it("the video, review and published steps are built now", () => {
    expect(describeLesson({ ...base, stage: "video", hasPlan: true }).now.title).toBe("Make the video");
    expect(describeLesson({ ...base, stage: "review", hasPlan: true }).now.title).toBe("Watch the video");
  });
});

const job = (p: Partial<VideoJob>): VideoJob => ({ state: "queued", message: null, progress: 0, created_at: ago(5), updated_at: null, ...p });
const video = { ...base, stage: "video" as const, hasPlan: true };

describe("the video job", () => {
  it("a fresh queued job says it is queued, without alarm", () => {
    const r = describeLesson({ ...video, job: job({ created_at: ago(5) }) });
    expect(r.now).toMatchObject({ kind: "working", title: "Video queued…" });
    expect(r.running).toBe(true);
  });

  it("a job nobody picks up offers a retry", () => {
    const r = describeLesson({ ...video, job: job({ created_at: ago(QUEUE_PATIENCE_SEC + 40) }) });
    expect(r.now.kind).toBe("stalled");
    expect(r.now.detail).toContain("try again");
    expect(r.running).toBe(false);
  });

  it("a working job shows its message and progress", () => {
    const r = describeLesson({ ...video, job: job({ state: "working", message: "Drawing the video: 12 of 95 seconds", progress: 0.37, created_at: ago(60), updated_at: ago(2) }) });
    expect(r.now).toMatchObject({ kind: "working", title: "Making the video…", detail: "Drawing the video: 12 of 95 seconds", progress: 0.37 });
    expect(r.steps.find((s) => s.key === "video")!.status).toBe("Working…");
  });

  it("a working job that has gone silent is called interrupted, with the way to restart", () => {
    const r = describeLesson({ ...video, job: job({ state: "working", created_at: ago(900), updated_at: ago(JOB_SILENT_SEC + 30) }) });
    expect(r.now.kind).toBe("stalled");
    expect(r.running).toBe(false);
  });

  it("silence is measured from the last progress, not from when the job began (a long render is fine)", () => {
    const r = describeLesson({ ...video, job: job({ state: "working", created_at: ago(1800), updated_at: ago(3) }) });
    expect(r.now.kind).toBe("working");
  });

  it("a failed job shows why, and where to retry", () => {
    const r = describeLesson({ ...video, job: job({ state: "error", message: "Local narration failed." }) });
    expect(r.now.kind).toBe("error");
    expect(r.now.detail).toContain("Local narration failed.");
    expect(r.now.detail).toContain("Video step");
    expect(r.steps.find((s) => s.key === "video")!.status).toBe("Needs a retry");
  });

  it("a finished job adds nothing: the lesson has moved on, or it is your turn again", () => {
    expect(describeLesson({ ...video, job: job({ state: "done" }) }).now.kind).toBe("your-turn");
  });

  it("a job only matters on the video step", () => {
    expect(describeLesson({ ...base, stage: "slides", hasPlan: true, job: job({ state: "working" }) }).now.title).toBe("Check the slides");
  });
});

describe("published", () => {
  it("is finished: every step done and a calm message", () => {
    const r = describeLesson({ ...base, stage: "published", hasPlan: true });
    expect(r.now).toMatchObject({ kind: "done", title: "Published" });
    expect(r.steps.every((s) => s.state === "done" && s.status === "Done")).toBe(true);
    expect(r.running).toBe(false);
  });
});

describe("step list", () => {
  it("marks earlier steps done, the current one, and later ones up next", () => {
    const r = describeLesson({ ...base, stage: "slides", hasPlan: true });
    expect(r.steps.map((s) => s.state)).toEqual(["done", "done", "now", "todo", "todo", "todo"]);
    expect(r.steps.map((s) => s.status)).toEqual(["Done", "Done", "Your turn", "Up next", "Up next", "Up next"]);
  });

  it("a built step that comes later is 'Up next'", () => {
    const r = describeLesson({ ...base, stage: "idea" });
    expect(r.steps.map((s) => s.status).slice(0, 3)).toEqual(["Your turn", "Up next", "Up next"]);
  });
});

import { agoLabel, tookLabel } from "@/lib/lesson-steps";

describe("agoLabel and tookLabel", () => {
  it("describes how long ago in plain words", () => {
    expect(agoLabel(ago(3), NOW)).toBe("just now");
    expect(agoLabel(ago(45), NOW)).toBe("45 seconds ago");
    expect(agoLabel(ago(300), NOW)).toBe("5 minutes ago");
    expect(agoLabel(ago(3 * 3600), NOW)).toBe("3 hours ago");
    expect(agoLabel(ago(3600), NOW)).toBe("1 hour ago");
  });
  it("says how long a finished step took, and nothing for one still running", () => {
    expect(tookLabel({ created_at: ago(60), finished_at: ago(48) })).toBe("12 seconds");
    expect(tookLabel({ created_at: ago(60), finished_at: null })).toBe("");
    expect(tookLabel({ created_at: ago(60), finished_at: ago(59.8) })).toBe("");
  });
});

describe("moving around a lesson", () => {
  it("hasReached: a lesson has reached its stage and every step before it", () => {
    expect(hasReached("review", "slides")).toBe(true);
    expect(hasReached("review", "review")).toBe(true);
    expect(hasReached("review", "published")).toBe(false);
    expect(hasReached("idea", "outline")).toBe(false);
  });

  it("advanceStage never moves a lesson backwards", () => {
    expect(advanceStage("review", "video")).toBe("review");
    expect(advanceStage("slides", "video")).toBe("video");
    expect(advanceStage("video", "video")).toBe("video");
    expect(advanceStage("published", "slides")).toBe("published");
  });

  it("nextStep walks the steps and stops at the end", () => {
    expect(nextStep("idea")).toBe("outline");
    expect(nextStep("review")).toBe("published");
    expect(nextStep("published")).toBeNull();
  });

  it("openableStep opens any reached step, and nothing else", () => {
    expect(openableStep("slides", "review")).toBe("slides");
    expect(openableStep(["outline", "x"], "review")).toBe("outline");
    expect(openableStep("review", "review")).toBeNull();   // the current step is simply the page
    expect(openableStep("published", "review")).toBeNull(); // not reached
    expect(openableStep("nonsense", "review")).toBeNull();
    expect(openableStep(undefined, "review")).toBeNull();
  });

  it("canEditStep allows editing earlier steps after later work exists", () => {
    expect(canEditStep("review", "slides", false)).toEqual({ ok: true });
    expect(canEditStep("published", "outline", false)).toEqual({ ok: true });
    expect(canEditStep("video", "video", false)).toEqual({ ok: true });
  });

  it("canEditStep keeps the approved idea fixed, with a reason", () => {
    const r = canEditStep("outline", "idea", false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/approved idea is fixed/);
    expect(canEditStep("idea", "idea", false)).toEqual({ ok: true });
  });

  it("canEditStep locks steps the lesson hasn't reached", () => {
    const r = canEditStep("outline", "slides", false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Slides isn't open yet/);
  });

  it("canEditStep blocks changes while a video is being made, but not choosing a video", () => {
    expect(canEditStep("video", "slides", true).ok).toBe(false);
    expect(canEditStep("video", "video", true).ok).toBe(false);
    expect(canEditStep("review", "review", true)).toEqual({ ok: true });
  });

  it("isStale compares revisions and never guesses", () => {
    expect(isStale(2, 5)).toBe(true);
    expect(isStale(5, 5)).toBe(false);
    expect(isStale(null, 5)).toBe(false);
    expect(isStale(2, undefined)).toBe(false);
  });

  it("the approved video can't be deleted", () => {
    expect(canDeleteVideo("a", "a").ok).toBe(false);
    expect(canDeleteVideo("a", "b")).toEqual({ ok: true });
    expect(canDeleteVideo("a", null)).toEqual({ ok: true });
  });

  it("describeLesson marks every reached step as reachable and the rest as locked", () => {
    const d = describeLesson({ stage: "slides", hasProposals: true, hasPlan: true, activities: [], nowMs: 0 });
    expect(d.steps.map((s) => s.reachable)).toEqual([true, true, true, false, false, false]);
    const done = describeLesson({ stage: "published", hasProposals: true, hasPlan: true, activities: [], nowMs: 0 });
    expect(done.steps.every((s) => s.reachable)).toBe(true);
  });
});

describe("a published lesson with no approved video", () => {
  it("asks the person to choose one instead of saying it is finished", () => {
    const d = describeLesson({ stage: "published", hasProposals: true, hasPlan: true, activities: [], nowMs: 0, approved: false });
    expect(d.now.title).toMatch(/choose a video/i);
    expect(d.steps.find((s) => s.key === "published")?.state).not.toBe("done");
    expect(d.steps.every((s) => s.reachable)).toBe(true);
  });
  it("is finished when a video is approved, or when that isn't known (older database)", () => {
    expect(describeLesson({ stage: "published", hasProposals: true, hasPlan: true, activities: [], nowMs: 0, approved: true }).now.kind).toBe("done");
    expect(describeLesson({ stage: "published", hasProposals: true, hasPlan: true, activities: [], nowMs: 0 }).now.kind).toBe("done");
  });
});

it("a completed render supersedes a stale video failure", () => {
  const activities = [act({ state: "error", step: "video", message: "No update" })];
  expect(describeLesson({ ...video, activities, job: job({ state: "done" }) }).now.kind).toBe("your-turn");
});

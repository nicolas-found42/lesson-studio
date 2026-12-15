import { afterEach, expect, it, vi } from "vitest";
import { describeLesson } from "./lesson-steps";
import { postImage } from "./post-image";

afterEach(() => vi.unstubAllGlobals());

it("keeps polling a queued render, then offers a retry without PC instructions", () => {
  const status = (seconds: number, state: "queued" | "working") => describeLesson({
    stage: "video", hasPlan: true, hasProposals: true, activities: [], nowMs: seconds * 1000,
    job: { state, message: null, progress: null, created_at: new Date(0).toISOString(), updated_at: null },
  });
  expect(status(60, "queued").running).toBe(true);
  expect(status(301, "queued").now.kind).toBe("stalled");
  expect(status(200, "working").running).toBe(true);
  expect(status(1201, "working").now.kind).toBe("stalled");
});

it("returns a retry message if the network drops while uploading", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const response = await postImage(new FormData());
  expect(response.out?.error).toContain("connection");
});

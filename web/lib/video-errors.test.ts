import { describe, expect, it } from "vitest";
import { videoRequestMessage as msg } from "@/lib/video-errors";

describe("videoRequestMessage", () => {
  it("explains the daily limit with the actual number and when it resets", () => {
    expect(msg({ message: "daily_limit:3" })).toBe("You've reached today's limit of 3 videos. It resets at midnight UTC.");
    expect(msg({ message: "daily_limit:1" })).toBe("You've reached today's limit of 1 video. It resets at midnight UTC.");
  });

  it("explains each rule the database enforces", () => {
    expect(msg({ message: "already_running" })).toContain("already being made");
    expect(msg({ message: "not_ready" })).toContain("isn't on the Video step");
    expect(msg({ message: "not_found" })).toContain("wasn't found");
    expect(msg({ message: "suspended" })).toContain("paused");
    expect(msg({ message: "not_signed_in" })).toContain("Sign in");
  });

  it("never shows raw database text for something unexpected", () => {
    const out = msg({ code: "XX000", message: "relation \"jobs\" does not exist at character 14" });
    expect(out).toBe("Couldn't queue the video. Try again in a moment.");
    expect(out).not.toContain("relation");
  });

  it("copes with no message at all", () => {
    expect(msg({})).toBe("Couldn't queue the video. Try again in a moment.");
  });
});

import { describe, expect, it } from "vitest";
import { videoFileName } from "./video-data";

describe("videoFileName", () => {
  it("keeps only safe characters so a title can never break the download", () => {
    expect(videoFileName("Feedback that lands!")).toBe("feedback-that-lands.mp4");
    expect(videoFileName("../../etc/passwd")).toBe("etc-passwd.mp4");
    expect(videoFileName("   ")).toBe("lesson.mp4");
    expect(videoFileName("a".repeat(200)).length).toBeLessThanOrEqual(64);
  });
});

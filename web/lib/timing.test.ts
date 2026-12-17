import { describe, expect, it } from "vitest";
import { fit, fmt, lengths, overhead, slideCount, slideTimecodes, targetWords, tc, words } from "@/lib/timing";

// Expected numbers are worked out by hand from the artifact's formulas (Lesson Studio 2.html).
describe("timing parity with the artifact", () => {
  it("overhead = lead-in + lead per later slide + pause per slide + closing card", () => {
    expect(overhead(6)).toBeCloseTo(1.2 + 0.35 * 5 + 0.4 * 6 + 3.2, 10); // 8.55
    expect(overhead(1)).toBeCloseTo(1.2 + 0 + 0.4 + 3.2, 10);
  });

  it("slide count is about one per 18 s, clamped to 3..8", () => {
    expect(slideCount(60)).toBe(3);
    expect(slideCount(90)).toBe(5);
    expect(slideCount(120)).toBe(7);
    expect(slideCount(180)).toBe(10);
    expect(slideCount(30)).toBe(3);
    expect(slideCount(600)).toBe(10);
  });

  it("target words fill the length after the fixed overhead", () => {
    // 90 s, normal pace (158 wpm), 5 slides: (90 - 7.8) / 60 * 158 = 216.46 -> 216
    expect(targetWords({ durationSec: 90, speed: "normal" })).toBe(216);
    // faster pace gives more words for the same length
    expect(targetWords({ durationSec: 90, speed: "faster" })).toBeGreaterThan(targetWords({ durationSec: 90, speed: "slower" }));
  });

  it("length of a script = words / wpm + overhead", () => {
    const sections = [{ narration: "one two three four five" }, { narration: "six seven eight" }];
    const l = lengths(sections, "normal");
    expect(l.words).toBe(8);
    expect(l.auto).toBeCloseTo((8 / 158) * 60 + overhead(2), 10);
  });

  it("meter verdict: over above +5%, short below -10%", () => {
    expect(fit(106, 100)).toBe("over");
    expect(fit(105, 100)).toBe("ok");
    expect(fit(89, 100)).toBe("short");
    expect(fit(90, 100)).toBe("ok");
  });

  it("counts words and formats times", () => {
    expect(words("  hello   there\nfriend ")).toBe(3);
    expect(words("")).toBe(0);
    expect(words(null)).toBe(0);
    expect(fmt(90)).toBe("1:30");
    expect(fmt(5)).toBe("0:05");
    expect(tc(65)).toBe("01:05");
  });

  it("timecodes run back to back and include the pause", () => {
    const [a, b] = slideTimecodes([{ narration: Array(158).fill("w").join(" ") }, { narration: "x" }], "normal");
    expect(a.start).toBe(0);
    expect(a.end).toBeCloseTo(1.2 + 60 + 0.4, 5); // 158 words at 158 wpm = 60 s
    expect(b.start).toBeCloseTo(a.end, 10);
    expect(b.end + 3.2).toBeCloseTo(159 / 158 * 60 + overhead(2), 10);
  });
});

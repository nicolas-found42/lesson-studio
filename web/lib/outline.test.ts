import { describe, expect, it } from "vitest";
import { normalizeSection, type Plan } from "@/lib/ai/prompts";
import { approvalProblems, cardLimit, changeDesign, meterState, setupSummary, withSection } from "@/lib/outline";
import { targetWords } from "@/lib/timing";

const st = { durationSec: 90, speed: "normal" as const };
const narration = (n: number) => Array(n).fill("word").join(" ");
const sec = (n: number) => [...Array(5)].map(() => ({ narration: narration(n) }));

describe("meterState", () => {
  it("says on target when the words match the goal", () => {
    const goal = targetWords(st, 5);
    const m = meterState(sec(Math.round(goal / 5)), st);
    expect(m.verdict).toBe("ok");
    expect(m.hint).toBe("On target.");
  });

  it("tells you how many words to trim when too long", () => {
    const m = meterState(sec(80), st); // 400 words against a goal of 216
    expect(m.verdict).toBe("over");
    expect(m.hint).toBe(`Too long. Trim about ${400 - m.goalWords} words, or choose a longer length.`);
    expect(m.pct).toBe(100); // the bar never runs past the end
  });

  it("tells you how many words to add when short", () => {
    const m = meterState(sec(10), st); // 50 words
    expect(m.verdict).toBe("short");
    expect(m.hint).toBe(`A bit short. Add about ${m.goalWords - 50} words, or choose a shorter length.`);
    expect(m.pct).toBeLessThan(100);
  });
});

describe("setup summary", () => {
  it("matches the artifact's wording and numbers", () => {
    expect(setupSummary(st)).toBe("That's about 216 words over 5 slides.");
  });
});

describe("designs", () => {
  it("knows how many cards each design holds", () => {
    expect(cardLimit("cards")).toBe(3);
    expect(cardLimit("steps")).toBe(5);
    expect(cardLimit("cover")).toBe(0);
    expect(cardLimit("bullets")).toBe(0);
  });

  it("switching to a card design keeps the points as cards and fills to two", () => {
    const s = normalizeSection({ design: "bullets", heading: "H", points: ["First", "Second", "Third", "Fourth"], narration: "n" });
    const c = changeDesign(s, "cards");
    expect(c.design).toBe("cards");
    expect(c.cards).toHaveLength(3); // trimmed to the design's three
    expect(c.cards?.[0].title).toBe("First");
    const empty = changeDesign(normalizeSection({ design: "bullets", heading: "H", points: [], narration: "n" }), "columns");
    expect(empty.cards).toHaveLength(2);
  });

  it("switching to bullets derives points from cards when there are none", () => {
    const s = normalizeSection({ design: "cards", heading: "H", cards: [{ title: "A", body: "alpha" }, { title: "B", body: "" }], narration: "n" });
    expect(changeDesign(s, "bullets").points).toEqual(["alpha", "B"]);
  });
});

describe("plan edits and approval", () => {
  const plan: Plan = {
    title: "T", objective: "O",
    sections: [normalizeSection({ design: "cover", heading: "One", narration: "a" }), normalizeSection({ design: "bullets", heading: "Two", narration: "b" })],
  };

  it("withSection replaces only that slide and leaves the original alone", () => {
    const next = withSection(plan, 1, { heading: "Changed" });
    expect(next.sections[1].heading).toBe("Changed");
    expect(next.sections[0].heading).toBe("One");
    expect(plan.sections[1].heading).toBe("Two");
  });

  it("approval needs two slides, each with a title and a voiceover", () => {
    expect(approvalProblems(plan)).toEqual([]);
    expect(approvalProblems({ ...plan, sections: [plan.sections[0]] })).toEqual(["Keep at least two slides."]);
    expect(approvalProblems(withSection(plan, 1, { heading: " ", narration: "" }))).toEqual(["Slide 2 needs a title.", "Slide 2 needs a voiceover."]);
  });
});

import { designName, slideSummaryLines } from "@/lib/outline";

describe("designName and slideSummaryLines", () => {
  it("names designs for people", () => {
    expect(designName("cover")).toBe("Cover");
    expect(designName("bullets")).toBe("Plain bullets");
    expect(designName("cards")).toBe("Cards");
    expect(designName("checklists")).toBe("Checklists with a tip");
  });

  it("lists what is on a slide, leaving out empty fields", () => {
    const s = normalizeSection({
      design: "checklists", heading: "H", subtitle: "Two checks", note: "Say it face to face", narration: "n",
      cards: [{ title: "Content", body: "", items: ["One point", "  ", "A fact"] }, { title: "Tone", body: "Be kind", items: [] }],
    });
    expect(slideSummaryLines(s)).toEqual(["Two checks", "Content", "• One point", "• A fact", "Tone: Be kind", "Tip: Say it face to face"]);
  });

  it("does not repeat the cover subtitle as a bullet", () => {
    const cover = normalizeSection({ design: "cover", heading: "T", subtitle: "A short lesson", points: ["A short lesson"], narration: "n" });
    expect(slideSummaryLines(cover)).toEqual(["A short lesson"]);
  });

  it("lists plain bullets, and an empty slide gives no lines", () => {
    expect(slideSummaryLines(normalizeSection({ design: "bullets", heading: "H", points: ["a", "b"], narration: "n" }))).toEqual(["• a", "• b"]);
    expect(slideSummaryLines(normalizeSection({ design: "bullets", heading: "H", points: [], narration: "n" }))).toEqual([]);
  });
});

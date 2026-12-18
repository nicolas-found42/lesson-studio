import { describe, expect, it } from "vitest";
import { forAi, normalizeRevision, normalizeSection } from "./ai/prompts";
import { applyRevision } from "./slides-edit";

const rec = { src: "/api/slide-voice/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/abcd1234abcd.webm", seconds: 12 };
const slide = { design: "bullets", heading: "Hi", points: ["a"], narration: "Hello there.", recording: rec };

describe("a slide's own recording is never lost", () => {
  it("survives saving a slide", () => {
    expect(normalizeSection(slide).recording).toEqual(rec);
  });
  it("is dropped when it doesn't point at our own storage", () => {
    expect(normalizeSection({ ...slide, recording: { src: "https://evil.example/x.webm", seconds: 3 } }).recording).toBeUndefined();
  });
  it("is not shown to the AI", () => {
    expect(JSON.stringify(forAi(normalizeSection(slide)))).not.toContain("slide-voice");
  });
  it("survives an AI rewrite of the slide", () => {
    const original = normalizeSection(slide);
    expect(normalizeRevision({ heading: "New", points: ["b"], narration: "Changed words." }, original)?.recording).toEqual(rec);
    expect(applyRevision(original, normalizeSection({ ...slide, recording: undefined, heading: "New" })).recording).toEqual(rec);
  });
});

import { describe, expect, it } from "vitest";
import { normalizeSection } from "@/lib/ai/prompts";
import { newExtra } from "@/lib/extras";
import type { Section } from "@/lib/ai/prompts";
import { addExtra, applyInline, applyRevision, applyStyle, removeExtra, cleanInlineText, diffSections, moveItem, parseInlineTarget, stylingOf, cropPicture, currentSuggestion, withBackground, withStyling } from "@/lib/slides-edit";

const slide = normalizeSection({
  design: "cards", heading: "Why it fails", subtitle: "Three reasons", narration: "Say it plainly.",
  cards: [{ title: "Vague", body: "Too vague to act on", items: [] }, { title: "Late", body: "Too late to help", items: [] }],
});

describe("diffSections", () => {
  it("is empty when nothing changed", () => {
    expect(diffSections(slide, { ...slide })).toEqual([]);
  });

  it("reports only the fields that changed, in reading order", () => {
    const after = { ...slide, heading: "Why it fails often", narration: "Say it plainly, then stop.", cards: [{ ...slide.cards![0], body: "Too vague" }, slide.cards![1]] };
    const labels = diffSections(slide, after).map((c) => c.label);
    expect(labels).toEqual(["Slide title", "Card 1 text", "Voiceover"]);
  });

  it("shows before and after text", () => {
    const [c] = diffSections(slide, { ...slide, subtitle: "Two reasons" });
    expect(c).toMatchObject({ key: "subtitle", before: "Three reasons", after: "Two reasons" });
  });

  it("notices added and removed cards", () => {
    const added = diffSections(slide, { ...slide, cards: [...slide.cards!, { title: "Long", body: "Too long", items: [] }] });
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ label: "Card 3", before: "(none)" });
    const removed = diffSections(slide, { ...slide, cards: [slide.cards![0]] });
    expect(removed[0]).toMatchObject({ label: "Card 2", after: "(removed)" });
  });

  it("ignores whitespace-only differences", () => {
    expect(diffSections(slide, { ...slide, heading: "  Why it fails " })).toEqual([]);
  });
});

describe("moveItem", () => {
  it("moves an item and does not change the original", () => {
    const a = ["a", "b", "c", "d"];
    expect(moveItem(a, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(a, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(a).toEqual(["a", "b", "c", "d"]);
  });

  it("clamps out-of-range targets and ignores bad sources", () => {
    expect(moveItem(["a", "b", "c"], 0, 99)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, -5)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});

describe("applyRevision", () => {
  it("keeps the original title and voiceover when the AI blanks them", () => {
    const out = applyRevision(slide, { ...slide, heading: " ", narration: "" });
    expect(out.heading).toBe("Why it fails");
    expect(out.narration).toBe("Say it plainly.");
  });

  it("takes the AI's changes otherwise", () => {
    const out = applyRevision(slide, { ...slide, heading: "New title", narration: "New voiceover." });
    expect(out.heading).toBe("New title");
    expect(out.narration).toBe("New voiceover.");
  });
});

// ---------- editing text directly on the slide ----------

describe("parseInlineTarget", () => {
  it("accepts the fields the slide marks as editable", () => {
    expect(parseInlineTarget("heading")).toEqual({ path: "heading" });
    expect(parseInlineTarget("subtitle", "0")).toEqual({ path: "subtitle" });
    expect(parseInlineTarget("points", "2")).toEqual({ path: "points", index: 2 });
    expect(parseInlineTarget("cards.1.title")).toEqual({ path: "cards.1.title", index: undefined });
    expect(parseInlineTarget("cards.0.items", 3)).toEqual({ path: "cards.0.items", index: 3 });
  });
  it("refuses unknown paths and lists with no line number", () => {
    expect(parseInlineTarget(undefined)).toBeNull();
    expect(parseInlineTarget("narration")).toBeNull();
    expect(parseInlineTarget("cards.x.title")).toBeNull();
    expect(parseInlineTarget("cards.0.tag")).toBeNull();
    expect(parseInlineTarget("points")).toBeNull();
    expect(parseInlineTarget("cards.0.items")).toBeNull();
    expect(parseInlineTarget("points", "-1")).toBeNull();
    expect(parseInlineTarget("points", "abc")).toBeNull();
  });
});

describe("cleanInlineText", () => {
  it("replaces browser line breaks and non-breaking spaces", () => {
    expect(cleanInlineText("Feedback that\nlands", false)).toBe("Feedback that lands");
    expect(cleanInlineText("a b", false)).toBe("a b");
  });
  it("keeps a trailing space while typing but tidies when finished", () => {
    expect(cleanInlineText("hello ", false)).toBe("hello ");
    expect(cleanInlineText("  hello   there  ", true)).toBe("hello there");
  });
});

describe("applyInline", () => {
  const sec = normalizeSection({
    design: "checklists", heading: "H", subtitle: "S", note: "Tip", narration: "n", points: ["p1", "p2"],
    cards: [
      { title: "A", body: "a body", items: ["a1", "a2", "a3"] },
      { title: "B", body: "b body", items: ["b1"] },
    ],
  });

  it("edits the heading, subtitle and tip", () => {
    expect(applyInline(sec, { path: "heading" }, "New").heading).toBe("New");
    expect(applyInline(sec, { path: "subtitle" }, "Sub").subtitle).toBe("Sub");
    expect(applyInline(sec, { path: "note" }, "Fresh tip").note).toBe("Fresh tip");
  });

  it("on the cover, the subtitle is also the first bullet", () => {
    const cover = normalizeSection({ design: "cover", heading: "T", subtitle: "old", points: ["old"], narration: "n" });
    const out = applyInline(cover, { path: "subtitle" }, "A new line");
    expect(out.subtitle).toBe("A new line");
    expect(out.points).toEqual(["A new line"]);
    expect(applyInline(sec, { path: "subtitle" }, "x").points).toEqual(["p1", "p2"]); // other designs keep their bullets
  });

  it("edits one card's title, body, or one line of its items, leaving the rest alone", () => {
    const t = applyInline(sec, { path: "cards.1.title" }, "B2");
    expect(t.cards![1].title).toBe("B2");
    expect(t.cards![0]).toEqual(sec.cards![0]);
    expect(applyInline(sec, { path: "cards.0.body" }, "new body").cards![0].body).toBe("new body");
    const i = applyInline(sec, { path: "cards.0.items", index: 1 }, "edited");
    expect(i.cards![0].items).toEqual(["a1", "edited", "a3"]);
    expect(i.cards![1]).toEqual(sec.cards![1]);
  });

  it("edits one bullet", () => {
    expect(applyInline(sec, { path: "points", index: 0 }, "first").points).toEqual(["first", "p2"]);
  });

  it("never changes the original slide", () => {
    const before = JSON.stringify(sec);
    applyInline(sec, { path: "cards.0.items", index: 0 }, "x");
    applyInline(sec, { path: "heading" }, "x");
    expect(JSON.stringify(sec)).toBe(before);
  });

  it("when editing finishes, an emptied bullet or item is removed, not left blank; while typing it is kept", () => {
    expect(applyInline(sec, { path: "cards.0.items", index: 1 }, "", false).cards![0].items).toEqual(["a1", "", "a3"]);
    expect(applyInline(sec, { path: "cards.0.items", index: 1 }, "  ", true).cards![0].items).toEqual(["a1", "a3"]);
    expect(applyInline(sec, { path: "points", index: 0 }, "", true).points).toEqual(["p2"]);
  });

  it("an emptied title is allowed (the person may be rewriting it)", () => {
    expect(applyInline(sec, { path: "heading" }, "", true).heading).toBe("");
  });

  it("ignores targets that don't exist, returning the very same slide", () => {
    expect(applyInline(sec, { path: "cards.5.title" }, "x")).toBe(sec);
    expect(applyInline(sec, { path: "cards.0.items", index: 9 }, "x")).toBe(sec);
    expect(applyInline(sec, { path: "points", index: 9 }, "x")).toBe(sec);
    expect(applyInline(sec, { path: "points" }, "x")).toBe(sec); // a list needs a line number
    expect(applyInline(sec, { path: "bogus" }, "x")).toBe(sec);
    const noCards = normalizeSection({ design: "bullets", heading: "H", points: ["a"], narration: "n" });
    expect(applyInline(noCards, { path: "cards.0.title" }, "x")).toBe(noCards);
  });
});

describe("element styling on a slide", () => {
  it("applyStyle adds a style without touching the original slide", () => {
    const styled = applyStyle(slide, "heading", { color: "#112233" });
    expect(styled.overrides).toEqual({ heading: { color: "#112233" } });
    expect(slide.overrides).toBeUndefined();
    expect(styled.heading).toBe(slide.heading);
  });

  it("applyStyle removes the overrides field entirely when the last style is cleared", () => {
    const styled = applyStyle(slide, "heading", { bold: true });
    const cleared = applyStyle(styled, "heading", null);
    expect("overrides" in cleared).toBe(false);
  });

  it("applyStyle returns the same slide for an unknown element or no real change", () => {
    expect(applyStyle(slide, "nonsense", { bold: true })).toBe(slide);
    expect(applyStyle(slide, "heading", null)).toBe(slide);
  });

  it("withStyling swaps all styling at once (undo and redo), background included", () => {
    const styled = withBackground(applyStyle(slide, "note", { hidden: true }), "#112233");
    expect(stylingOf(styled)).toEqual({ overrides: { note: { hidden: true } }, background: "#112233" });
    const plain = withStyling(styled, { overrides: undefined, background: undefined, extras: undefined });
    expect("overrides" in plain).toBe(false);
    expect("background" in plain).toBe(false);
    expect(withStyling(slide, stylingOf(styled))).toEqual(styled);
  });

  it("withBackground accepts only real colours", () => {
    expect(withBackground(slide, "#abcdef").background).toBe("#ABCDEF");
    expect(withBackground(slide, "red").background).toBeUndefined();
    expect("background" in withBackground(withBackground(slide, "#abcdef"), null)).toBe(false);
  });

  it("background survives normalizeSection", () => {
    expect(normalizeSection({ ...slide, background: "#abcdef" }).background).toBe("#ABCDEF");
    expect(normalizeSection({ ...slide, background: "url(x)" }).background).toBeUndefined();
  });

  it("styling survives normalizeSection (so saving never wipes it) and drops bad entries", () => {
    const kept = normalizeSection({ ...applyStyle(slide, "cards.0.icon", { icon: "rocket" }), overrides: { "cards.0.icon": { icon: "rocket" }, evil: { dx: 1 }, heading: { color: "red" } } });
    expect(kept.overrides).toEqual({ "cards.0.icon": { icon: "rocket" } });
  });

  it("an AI revision never overwrites the user's styling", () => {
    const styled = applyStyle(slide, "heading", { color: "#112233" });
    const revised = normalizeSection({ ...slide, heading: "Why plans fail", overrides: { heading: { color: "#FF0000" } } });
    const out = applyRevision(styled, revised);
    expect(out.heading).toBe("Why plans fail");
    expect(out.overrides).toEqual({ heading: { color: "#112233" } });
  });
});

describe("added elements", () => {
  const box = { ...newExtra("text", [], () => 0), text: "Hello" };

  it("addExtra adds one and ignores duplicates and the 13th", () => {
    const one = addExtra(slide, box);
    expect(one.extras).toEqual([box]);
    expect(addExtra(one, box)).toBe(one);
    let full = slide;
    for (let i = 0; i < 12; i++) full = addExtra(full, newExtra("shape", (full.extras ?? []).map((e) => e.id), () => (i + 1) / 20));
    expect(full.extras).toHaveLength(12);
    expect(addExtra(full, newExtra("text", [], () => 0.999))).toBe(full);
  });

  it("applyInline edits a text box and nothing else", () => {
    const one = addExtra(slide, box);
    const edited = applyInline(one, { path: "x.t-0000" }, "Changed");
    expect(edited.extras?.[0].text).toBe("Changed");
    expect(edited.heading).toBe(slide.heading);
  });

  it("removeExtra takes the element and its styling away, and no-ops for unknown names", () => {
    const styled = applyStyle(addExtra(slide, box), "x.t-0000", { bold: true });
    const gone = removeExtra(styled, "x.t-0000");
    expect(gone.extras).toBeUndefined();
    expect(gone.overrides).toBeUndefined();
    expect(removeExtra(styled, "x.t-9999")).toBe(styled);
    expect(removeExtra(styled, "heading")).toBe(styled);
  });

  it("added elements survive normalizeSection and an AI revision", () => {
    const one = addExtra(slide, box);
    expect(normalizeSection({ ...one }).extras).toEqual([box]);
    const revised = normalizeSection({ ...slide, heading: "New heading" });
    expect(applyRevision(one, revised).extras).toEqual([box]);
  });

  it("parseInlineTarget accepts a text box and rejects a shape", () => {
    expect(parseInlineTarget("x.t-0000")).toEqual({ path: "x.t-0000" });
    expect(parseInlineTarget("x.s-0000")).toBeNull();
  });
});

describe("what the AI is shown", () => {
  it("leaves out styling, added elements and background", async () => {
    const { forAi, revisePrompt } = await import("@/lib/ai/prompts");
    const styled = { ...addExtra(applyStyle(slide, "heading", { color: "#112233" }), { ...newExtra("text", [], () => 0), text: "Mine" }), background: "#ABCDEF" };
    const plain = forAi(styled);
    expect("overrides" in plain || "extras" in plain || "background" in plain).toBe(false);
    const prompt = revisePrompt({ section: styled, instruction: "shorter", narrationWords: 40 });
    expect(prompt).not.toContain("#112233");
    expect(prompt).not.toContain("Mine");
    expect(prompt).toContain("Why it fails");
  });
});

describe("cropPicture", () => {
  const pic = { id: "i-ab12", type: "image" as const, x: 100, y: 50, w: 600, h: 300, src: "https://x.test/a.png", alt: "" };
  const text = { id: "t-ab12", type: "text" as const, x: 1, y: 1, w: 100, h: 30, text: "hi" };
  const base = { design: "bullets", heading: "H", points: [], narration: "", extras: [pic, text] } as unknown as Section;
  it("crops one picture and leaves the rest", () => {
    const out = cropPicture(base, "x.i-ab12", { x: 0, y: 0, w: 1, h: 0.5 });
    expect(out.extras![0].crop).toEqual({ x: 0, y: 0, w: 1, h: 0.5 });
    expect(out.extras![0].h).toBe(150);
    expect(out.extras![1]).toBe(text);
  });
  it("ignores something that isn't a picture, or isn't there", () => {
    expect(cropPicture(base, "x.t-ab12", { x: 0, y: 0, w: 0.5, h: 0.5 })).toBe(base);
    expect(cropPicture(base, "x.i-zzzz", { x: 0, y: 0, w: 0.5, h: 0.5 })).toBe(base);
  });
});

it("keeps styling cleared after a pending suggestion was created", () => {
  const old = { ...applyStyle(slide, "heading", { color: "#112233" }), background: "#000000", extras: [newExtra("text", [], () => 0)] };
  const out = applyRevision(slide, old);
  expect(out.overrides).toBeUndefined();
  expect(out.background).toBeUndefined();
  expect(out.extras).toBeUndefined();
});

it("allows current suggestions across style changes but rejects missing or replaced targets", () => {
  const proposal = { id: "test", body: "Try", slide_index: 0, original: slide, patch: slide, status: "open" as const, created_at: "", range: null };
  expect(currentSuggestion(proposal, [slide])).toBe(true);
  expect(currentSuggestion(proposal, [withBackground(slide, "#112233")])).toBe(true);
  expect(currentSuggestion(proposal, [])).toBe(false);
  expect(currentSuggestion(proposal, [{ ...slide, narration: "Changed" }])).toBe(false);
  expect(currentSuggestion({ ...proposal, original: undefined }, [slide])).toBe(false);
});

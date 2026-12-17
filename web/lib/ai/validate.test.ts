import { describe, expect, it } from "vitest";
import { normalizePlan, type Plan } from "@/lib/ai/prompts";
import { DESIGNS } from "@/lib/designs";
import { clampPlan, clampWords, ideaProblems, isPlaceholder, planProblems, repairPrompt, shapeCard } from "@/lib/ai/validate";
import { slideCount, targetWords, words } from "@/lib/timing";

const st = { durationSec: 90, speed: "normal" as const };
const n = slideCount(90); // 5
const budget = Math.round(targetWords(st, n) / n); // 43
const say = (count: number) => Array(count).fill("clear").join(" ") + ".";

/** A lesson that follows every rule. Tests break one thing at a time. */
const good = (): Plan =>
  normalizePlan({
    title: "Stand-ups that work", objective: "Run a short stand-up.",
    sections: [
      { design: "cover", heading: "Stand-ups that work", subtitle: "Ten minutes, every day", narration: say(budget) },
      { design: "cards", heading: "Why they drift", subtitle: "Three causes", narration: say(budget), cards: [
        { title: "No agenda", body: "Without a clear order the meeting wanders." },
        { title: "Long updates", body: "People explain instead of share." },
        { title: "Side talks", body: "Deep dives eat everyone's time." },
      ] },
      { design: "steps", heading: "A better routine", subtitle: "Five steps", narration: say(budget), cards: [{ body: "Start on time." }, { body: "Share one change." }, { body: "Name blockers." }] },
      { design: "checklists", heading: "Before you start", subtitle: "Quick check", narration: say(budget), note: "Park deep dives for later.", cards: [
        { title: "Room", items: ["Timer set", "Notes open"] }, { title: "People", items: ["Everyone here", "Owner named"] },
      ] },
      { design: "bullets", heading: "Recap", points: ["Be brief", "Be specific"], narration: say(budget) },
    ],
  }, "T")!;

describe("planProblems", () => {
  it("finds nothing wrong with a good lesson", () => {
    expect(planProblems(good(), st)).toEqual([]);
  });

  it("catches the wrong number of slides and a missing cover", () => {
    const p = good();
    expect(planProblems({ ...p, sections: p.sections.slice(0, 3) }, st)).toContain("It must have exactly 5 slides, but has 3.");
    p.sections[0] = { ...p.sections[0], design: "bullets" };
    expect(planProblems(p, st)).toContain('Slide 1 must use the "cover" design.');
  });

  it("flags overloaded slides and underexplained steps without prescribing equal lengths", () => {
    const p = good();
    p.sections[1] = { ...p.sections[1], narration: say(budget * 2) };
    p.sections[2] = { ...p.sections[2], narration: say(5) };
    const problems = planProblems(p, st);
    expect(problems.some((x) => x.startsWith(`Slide 2's voiceover is ${budget * 2} words`) && x.includes("Shorten it"))).toBe(true);
    expect(problems.some((x) => x.startsWith("Slide 3's voiceover is 5 words"))).toBe(true);
  });

  it("accepts a voiceover a little off target", () => {
    const p = good();
    p.sections[1] = { ...p.sections[1], narration: say(budget + 8) };
    expect(planProblems(p, st)).toEqual([]);
  });

  it("catches too many cards, long text and too many items", () => {
    const p = good();
    p.sections[1] = { ...p.sections[1], cards: [...p.sections[1].cards!, { title: "Four", body: "x" }] };
    p.sections[3] = { ...p.sections[3], cards: [{ title: "Room", items: ["a", "b", "c", "d", "e", "f"] }, p.sections[3].cards![1]] };
    const problems = planProblems(p, st);
    expect(problems.some((x) => /holds at most 3 cards, but has 4/.test(x))).toBe(true);
    expect(problems.some((x) => /card 1 has 6 items/.test(x))).toBe(true);
  });

  it("catches an over-long heading and a missing heading", () => {
    const p = good();
    p.sections[1] = { ...p.sections[1], heading: "This heading is far too long for the cards design" };
    p.sections[2] = { ...p.sections[2], heading: " " };
    const problems = planProblems(p, st);
    expect(problems.some((x) => x.startsWith("Slide 2's heading is 10 words"))).toBe(true);
    expect(problems).toContain("Slide 3 has no heading.");
  });

  it("catches placeholder text anywhere on the slide", () => {
    const p = good();
    p.sections[1] = { ...p.sections[1], cards: [{ title: "Idea 1", body: "First point" }, p.sections[1].cards![1]] };
    expect(planProblems(p, st).some((x) => x.startsWith("Slide 2 contains placeholder text"))).toBe(true);
  });

  it("never reports more than 12 problems", () => {
    const p = good();
    p.sections = p.sections.map((s) => ({ ...s, heading: "", narration: "" }));
    expect(planProblems(p, st).length).toBeLessThanOrEqual(12);
  });
});

describe("placeholder detector", () => {
  it.each(["Lorem ipsum dolor", "First point", "Idea 3", "Point 2", "New slide", "TBD", "Untitled", "Follow-up statement"])("flags %s", (t) => expect(isPlaceholder(t)).toBe(true));
  it.each(["The first point of contact", "Three ideas for growth", "Step by step", "Slide the lever", "Point 2 of the plan is cost", "", undefined])("leaves %s alone", (t) => expect(isPlaceholder(t)).toBe(false));
});

describe("ideaProblems", () => {
  const idea = { title: "T", hook: "H", objective: "O", audience: "A", angle: "G" };
  it("wants three complete ideas", () => {
    expect(ideaProblems([idea, idea, idea])).toEqual([]);
    expect(ideaProblems([idea])).toEqual(["It must have 3 ideas, but has 1."]);
    expect(ideaProblems([idea, idea, { ...idea, title: "Untitled", hook: "" }])).toEqual(["Idea 3 has no title.", "Idea 3 has no opening line."]);
  });
});

describe("clampWords", () => {
  it("leaves short text alone", () => expect(clampWords("Short and sweet.", 5)).toBe("Short and sweet."));
  it("cuts at a sentence end when one is close", () => {
    expect(clampWords("Keep it short. Then add a lot of extra words that run on and on", 6)).toBe("Keep it short.");
  });
  it("never ends on a dangling word", () => {
    const out = clampWords("Share one change from yesterday and the blockers that stop you", 6);
    expect(out).toBe("Share one change from yesterday…");
    expect(words(out)).toBeLessThanOrEqual(6);
  });
  it("handles missing text", () => expect(clampWords(undefined, 3)).toBe(""));
});

describe("clampPlan", () => {
  it("forces cards, items and text inside the limits", () => {
    const p = good();
    p.sections[1] = {
      ...p.sections[1], heading: "A very long heading that goes on and on forever and ever",
      cards: [1, 2, 3, 4, 5].map((i) => ({ title: "Title " + i, body: Array(60).fill("word").join(" ") })),
    };
    const out = clampPlan(p).sections[1];
    expect(out.cards).toHaveLength(3);
    expect(words(out.heading)).toBeLessThanOrEqual(8);
    expect(words(out.cards![0].body ?? "")).toBeLessThanOrEqual(30);
  });

  it("leaves a good lesson unchanged", () => {
    expect(clampPlan(good())).toEqual(good());
  });
});

describe("shapeCard", () => {
  const steps = DESIGNS.steps.roles, cards = DESIGNS.cards.roles, checklists = DESIGNS.checklists.roles, columns = DESIGNS.columns.roles;

  it("folds a title into the text for a design that only shows text, and drops numbering and hidden items", () => {
    const out = shapeCard({ title: "1. Situation", body: "Pinpoint the exact time and place.", items: ["Hidden detail"] }, steps);
    expect(out).toMatchObject({ title: "", body: "Situation: Pinpoint the exact time and place.", items: [] });
  });

  it("uses the title as the text when a text-only design got no body", () => {
    expect(shapeCard({ title: "Step 2: Describe behaviour" }, steps)).toMatchObject({ title: "", body: "Describe behaviour" });
  });

  it("does not repeat a title the text already starts with", () => {
    expect(shapeCard({ title: "Situation", body: "Situation first, then the rest." }, steps).body).toBe("Situation first, then the rest.");
  });

  it("keeps title and text for the cards design but drops hidden items", () => {
    const out = shapeCard({ title: "Old way", body: "Vague complaints.", items: ["x"] }, cards);
    expect(out).toMatchObject({ title: "Old way", body: "Vague complaints.", items: [] });
  });

  it("keeps title and items for checklists and columns but drops the unused text", () => {
    const out = shapeCard({ title: "Prep", body: "Never shown", items: ["Timer set", "Notes open"] }, checklists);
    expect(out).toMatchObject({ title: "Prep", body: "", items: ["Timer set", "Notes open"] });
    expect(shapeCard({ title: "Main", body: "x", items: ["a"] }, columns).body).toBe("");
  });

  it("is applied when a whole plan is clamped", () => {
    const p = good();
    p.sections[2] = { ...p.sections[2], cards: [{ title: "1. Start", body: "Begin on time.", items: ["hidden"] }, { title: "2. Share", body: "One change." }] };
    const out = clampPlan(p).sections[2].cards!;
    expect(out.map((c) => c.body)).toEqual(["Start: Begin on time.", "Share: One change."]);
    expect(out.every((c) => c.items?.length === 0)).toBe(true);
  });
});

describe("repairPrompt", () => {
  it("quotes the earlier answer and lists each problem", () => {
    const text = repairPrompt("Write it.", { a: 1 }, ["Slide 2 is too long.", "Slide 3 has no heading."]);
    expect(text).toContain("Write it.");
    expect(text).toContain('{"a":1}');
    expect(text).toContain("- Slide 2 is too long.\n- Slide 3 has no heading.");
    expect(text).toContain("only the complete corrected JSON");
  });
});

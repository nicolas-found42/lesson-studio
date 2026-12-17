import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { newTrace, proposeIdeas, reviseSlide, writePlan } from "@/lib/ai/provider";
import { normalizeSection } from "@/lib/ai/prompts";
import { planProblems } from "@/lib/ai/validate";
import { slideCount, targetWords, words } from "@/lib/timing";

const st = { durationSec: 90, speed: "normal" as const };
const n = slideCount(90);
const budget = Math.round(targetWords(st, n) / n);
const say = (count: number) => Array(count).fill("clear").join(" ") + ".";

/** A lesson answer (as the model would send it) that follows every rule. */
const goodAnswer = () => ({
  title: "Stand-ups that work", objective: "Run a short stand-up.",
  sections: [
    { design: "cover", heading: "Stand-ups that work", subtitle: "Ten minutes, every day", points: ["Ten minutes, every day"], narration: say(budget) },
    { design: "cards", heading: "Why they drift", subtitle: "Three causes", narration: say(budget), cards: [
      { title: "No agenda", body: "Without a clear order the meeting wanders." }, { title: "Long updates", body: "People explain instead of share." }, { title: "Side talks", body: "Deep dives eat everyone's time." },
    ] },
    { design: "steps", heading: "A better routine", subtitle: "Five steps", narration: say(budget), cards: [{ body: "Start on time." }, { body: "Share one change." }, { body: "Name blockers." }] },
    { design: "checklists", heading: "Before you start", subtitle: "Quick check", narration: say(budget), note: "Park deep dives for later.", cards: [
      { title: "Room", items: ["Timer set", "Notes open"] }, { title: "People", items: ["Everyone here", "Owner named"] },
    ] },
    { design: "bullets", heading: "Recap", points: ["Be brief", "Be specific"], narration: say(budget) },
  ],
});
const tooFew = () => { const a = goodAnswer(); a.sections = a.sections.slice(0, 3); return a; };

/** A provider that hands out scripted answers in order and remembers every prompt it was sent. */
const scripted = (answers: unknown[]) => {
  const prompts: string[] = [];
  const queue = [...answers];
  const ai: AIProvider = { name: "scripted", async json(req: AIRequest) { prompts.push(req.prompt); return queue.length ? queue.shift() : queue; } };
  return { ai, prompts };
};
const input = { proposal: { title: "Stand-ups that work" }, idea: "run a stand-up", settings: st };

describe("writePlan check-and-repair", () => {
  it("makes a single call when the first answer is already good", async () => {
    const t = scripted([goodAnswer()]);
    const trace = newTrace();
    const plan = await writePlan(t.ai, input, trace);
    expect(plan?.sections).toHaveLength(n);
    expect(trace).toMatchObject({ calls: 1, repaired: false, firstProblems: [], finalProblems: [] });
  });

  it("leaves a short opening and closing alone when the demonstration needs more time", async () => {
    const answer = goodAnswer();
    const counts = [14, 58, 68, 55, 18];
    answer.sections.forEach((s, i) => { s.narration = say(counts[i]); });
    const t = scripted([answer]);
    const trace = newTrace();
    const plan = await writePlan(t.ai, input, trace);
    expect(trace).toMatchObject({ calls: 1, repaired: false, fitted: false, finalProblems: [] });
    expect(plan?.sections.map((s) => words(s.narration))).toEqual(counts);
  });

  it("fits an underlength lesson without asking for padding on every slide", async () => {
    const answer = goodAnswer();
    answer.sections.forEach((s) => { s.narration = say(25); });
    const t = scripted([answer, [14, 58, 68, 55, 18].map(say)]);
    const plan = await writePlan(t.ai, { ...input, sources: "Use the daily meeting to name blockers." });
    expect(t.prompts).toHaveLength(2);
    expect(t.prompts[1]).toContain("<references>\nUse the daily meeting to name blockers.");
    expect(t.prompts[1]).toContain("Never pad the opening");
    expect(t.prompts[1]).toContain("whole voiceover");
    expect(plan?.sections[0].narration).toBe(say(14));
  });

  it("tells the model what was wrong and uses the fixed answer", async () => {
    const t = scripted([tooFew(), goodAnswer()]);
    const trace = newTrace();
    const plan = await writePlan(t.ai, input, trace);
    expect(trace.repaired).toBe(true);
    expect(trace.firstProblems).toContain("It must have exactly 5 slides, but has 3.");
    expect(t.prompts[1]).toContain("- It must have exactly 5 slides, but has 3.");
    expect(t.prompts[1]).toContain("Your previous answer was:");
    expect(plan?.sections).toHaveLength(5);
    expect(trace.finalProblems).toEqual([]);
  });

  it("repairs an answer that wasn't a lesson at all", async () => {
    const t = scripted(["not json shaped", goodAnswer()]);
    const trace = newTrace();
    expect(await writePlan(t.ai, input, trace)).not.toBeNull();
    expect(trace.firstProblems[0]).toMatch(/not the lesson JSON/);
  });

  it("asks only once, keeps the better answer, and never throws when the repair is worse", async () => {
    const worse = { ...tooFew(), sections: tooFew().sections.slice(0, 1) };
    const t = scripted([tooFew(), worse]);
    const trace = newTrace();
    const plan = await writePlan(t.ai, input, trace);
    expect(t.prompts).toHaveLength(2 + (trace.fitted ? 1 : 0));
    expect(plan?.sections).toHaveLength(3); // the first answer was better than the repair
  });

  it("returns null when neither answer is a lesson", async () => {
    expect(await writePlan(scripted(["x", "y"]).ai, input)).toBeNull();
  });

  it("trims what is still over the limits after the repair, so a broken slide never ships", async () => {
    const a = goodAnswer();
    a.sections[1].cards = [1, 2, 3, 4, 5].map((i) => ({ title: `Card ${i} with a long wordy title here`, body: Array(80).fill("word").join(" ") }));
    const plan = (await writePlan(scripted([a, a]).ai, input))!;
    expect(plan.sections[1].cards).toHaveLength(3);
    for (const c of plan.sections[1].cards!) expect(words(c.body ?? "")).toBeLessThanOrEqual(26); // 20 words allowed, +30%
    expect(planProblems(plan, st).filter((p) => /holds at most|text is/.test(p))).toEqual([]);
  });
});

describe("proposeIdeas check-and-repair", () => {
  const idea = (t: string) => ({ title: t, hook: `Hook ${t}`, objective: `Learn ${t}`, audience: "Anyone", angle: "Because." });

  it("is one call for three good ideas", async () => {
    const trace = newTrace();
    const out = await proposeIdeas(scripted([[idea("A"), idea("B"), idea("C")]]).ai, "topic", [], "", trace);
    expect(out).toHaveLength(3);
    expect(trace).toMatchObject({ calls: 1, repaired: false });
  });

  it("asks again when there are too few, and keeps the better set", async () => {
    const t = scripted([[idea("A")], [idea("A"), idea("B"), idea("C")]]);
    const trace = newTrace();
    expect(await proposeIdeas(t.ai, "topic", [], "", trace)).toHaveLength(3);
    expect(trace.repaired).toBe(true);
    expect(t.prompts[1]).toContain("It must have 3 ideas, but has 1.");
  });

  it("drops empty ideas instead of showing blanks", async () => {
    const blank = { title: "", hook: "", objective: "", audience: "", angle: "" };
    const out = await proposeIdeas(scripted([[idea("A"), blank, idea("C")], [idea("A"), blank, idea("C")]]).ai, "topic");
    expect(out.map((i) => i.title)).toEqual(["A", "C"]);
  });
});

describe("reviseSlide retry", () => {
  const slide = normalizeSection({ design: "cards", heading: "Why it fails", narration: "Say it plainly.", cards: [{ title: "A", body: "alpha" }, { title: "B", body: "beta" }] });

  it("retries once when the first answer isn't a slide", async () => {
    const t = scripted(["oops", { ...slide, heading: "Why it fails often" }]);
    const out = await reviseSlide(t.ai, { section: slide, instruction: "tweak", narrationWords: 20 });
    expect(out?.heading).toBe("Why it fails often");
    expect(t.prompts[1]).toContain("ONE JSON object");
  });

  it("gives up cleanly after two bad answers", async () => {
    expect(await reviseSlide(scripted(["oops", "still not"]).ai, { section: slide, instruction: "tweak", narrationWords: 20 })).toBeNull();
  });

  it("trims a revision that blows past the limits", async () => {
    const long = { ...slide, cards: [{ title: "A", body: Array(90).fill("word").join(" ") }, { title: "B", body: "beta" }] };
    const out = await reviseSlide(scripted([long]).ai, { section: slide, instruction: "expand", narrationWords: 20 });
    expect(words(out!.cards![0].body ?? "")).toBeLessThanOrEqual(26);
  });
});

it("retains a usable script when a length rewrite is malformed, less accurate or introduces placeholders", async () => {
  const a = goodAnswer();
  a.sections.forEach(s => { s.narration = say(25); });
  const ok = [14, 58, 68, 55, 18].map(say);
  for (const bad of [[{}, ...ok.slice(1)], ["  ", ...ok.slice(1)], ["TBD", ...ok.slice(1)], ok.map(() => say(18))]) {
    const trace = newTrace();
    const result = await writePlan(scripted([a, bad]).ai, input, trace);
    expect(trace.fitted).toBe(true);
    expect(result?.sections.map(s => s.narration)).toEqual(a.sections.map(s => s.narration));
  }
});

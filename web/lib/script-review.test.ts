import { describe, expect, it } from "vitest";
import { normalizePlan, normalizeSection } from "./ai/prompts";
import { claimNote } from "./ai/verify";
import { checkGrounding } from "./grounding";
import { editedPlan } from "./outline";
import { scriptChecks } from "./script-review";

describe("script review", () => {
  it("puts specific checks in slide order and keeps the author's other notes intact", () => {
    const { notes } = checkGrounding([
      { design: "cover" },
      { design: "cards", heading: "Send the summary", source: "Upload the transcript" },
      { design: "cards" },
      { design: "bullets" },
    ], "Upload the transcript");
    const claim = claimNote({ slide: 1, claim: "Click “Send” now.", why: "The guide doesn’t mention a button." });
    const checks = scriptChecks(["Check the date.", ...notes, claim, "Slide 2 has a custom note."]);
    expect(checks.map((c) => c.slide)).toEqual([1, 2, 3, undefined, undefined]);
    expect(checks[0]).toMatchObject({ detail: "“Click “Send” now.”", reason: "The guide doesn’t mention a button." });
    expect(checks[1].action).toContain("Compare");
    expect(checks[2].action).toContain("add a reference");
    expect(checks.slice(3).map((c) => c.detail)).toEqual(["Check the date.", "Slide 2 has a custom note."]);
  });

  it("handles an empty review and a single claim with no reason", () => {
    expect(scriptChecks([])).toEqual([]);
    const [check] = scriptChecks([claimNote({ slide: 2, claim: "It saves automatically.", why: "" })]);
    expect(check.reason).toBe("Your sources don’t mention this.");
  });

  it("keeps all server checks through autosave and approval, including those beyond the writer limit", () => {
    const assumptions = Array.from({ length: 14 }, (_, i) => `Note ${i + 1}`);
    const slide = normalizeSection({ design: "cover", heading: "First", narration: "Open the draft." });
    const saved = { title: "First", objective: "", sections: [slide], rev: 2, assumptions };
    const draft = normalizePlan({ ...saved, title: "Edited" }, "Title")!;
    expect(draft.assumptions).toHaveLength(10);
    const autosaved = editedPlan(draft, saved);
    expect(autosaved).toMatchObject({ title: "Edited", rev: 2, assumptions, approved: false });
    expect(editedPlan(draft, autosaved, true)).toMatchObject({ assumptions, approved: true });
  });
});

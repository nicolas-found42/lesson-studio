import { it, expect } from "vitest";
import { normalizePlan, normalizeSection } from "./ai/prompts";
import { editNarration } from "./narration-edit";
import { applyRevision } from "./slides-edit";

const first = normalizeSection({ heading: "Start", narration: "Hello", design: "cover" });
const second = normalizeSection({ heading: "End", narration: "Bye", background: "#000000" });
const plan = { title: "Example", objective: "Learn", sections: [first, second], approved: true };

it("changes only the requested narration and keeps the author's voice through a slide rewrite", () => {
  const edits = [first, { ...second, heading: "Ignore this", speaker: "am_puck", narration: "Goodbye." }];
  const next = editNarration(plan, edits)!;
  expect(next.sections[0]).toBe(first);
  expect(next.sections[1]).toEqual({ ...second, speaker: "am_puck", narration: "Goodbye." });
  expect(normalizePlan(next, "")?.sections[1].speaker).toBe("am_puck");
  expect(applyRevision(next.sections[1], first).speaker).toBe("am_puck");
  expect(editNarration(next, [first, second])?.sections[1].speaker).toBeUndefined();
});

it("rejects incomplete, silent or unknown-speaker edits", () => {
  expect(editNarration(plan, [first])).toBeNull();
  expect(editNarration(plan, [first, { narration: "  " }])).toBeNull();
  expect(editNarration(plan, [first, { narration: "Hi", speaker: "invalid" }])).toBeNull();
});

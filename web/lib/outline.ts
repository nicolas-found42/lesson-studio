// Pure helpers for the Outline step (no React, no database), so they can be tested.
import type { Plan, Section } from "@/lib/ai/prompts";
import { DESIGNS, type Card, type DesignKind } from "@/lib/designs";
import { fit, fmt, lengths, slideCount, targetWords, type LessonSettings } from "@/lib/timing";

export type Meter = {
  words: number;
  goalWords: number;
  autoSec: number;
  targetSec: number;
  verdict: "over" | "short" | "ok";
  pct: number; // 0..100, width of the bar
  hint: string;
};

/** What the length meter shows, with the same wording as the artifact. */
export function meterState(sections: { narration: string }[], st: Pick<LessonSettings, "durationSec" | "speed">): Meter {
  const len = lengths(sections, st.speed);
  const goalWords = targetWords(st, sections.length);
  const verdict = fit(len.auto, st.durationSec);
  const hint =
    verdict === "over" ? `Too long. Trim about ${len.words - goalWords} words, or choose a longer length.`
    : verdict === "short" ? `A bit short. Add about ${goalWords - len.words} words, or choose a shorter length.`
    : "On target.";
  return { words: len.words, goalWords, autoSec: len.auto, targetSec: st.durationSec, verdict, pct: Math.min(100, (len.auto / st.durationSec) * 100), hint };
}

/** "That's about 213 words over 5 slides." */
export const setupSummary = (st: Pick<LessonSettings, "durationSec" | "speed">) =>
  `That's about ${targetWords(st)} words over ${slideCount(st.durationSec)} slides.`;

/** The most cards a design can hold; plain bullets and the cover hold none. */
export const cardLimit = (design: Section["design"]) => (design in DESIGNS ? DESIGNS[design as DesignKind].units : 0);

/** Changing a slide's design: keep its content, make sure it has the parts the new design needs. */
export function changeDesign(s: Section, design: Section["design"]): Section {
  if (design === "bullets") {
    const points = s.points.length ? s.points : (s.cards ?? []).map((c) => c.body || c.title || "").filter(Boolean).slice(0, 5);
    return { ...s, design, points };
  }
  if (design === "cover") return { ...s, design };
  const limit = cardLimit(design);
  const cards: Card[] = (s.cards?.length ? s.cards : s.points.map((p) => ({ title: p, body: "", items: [] as string[] }))).slice(0, limit);
  while (cards.length < 2) cards.push({ title: "", body: "", items: [] });
  return { ...s, design, cards };
}

/** Same plan, one section replaced. */
export const withSection = (plan: Plan, i: number, patch: Partial<Section>): Plan => ({
  ...plan,
  sections: plan.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)),
});

// The writer is limited to ten assumptions. Later checks can add more, so
// keep the server's full list when an edit passes through normalizePlan.
export function editedPlan(draft: Plan, saved: Plan | null, approved = saved?.approved ?? false): Plan {
  return { ...draft, assumptions: saved?.assumptions, rev: saved?.rev ?? 1, approved };
}

/** Problems that stop a plan being approved, in plain words. Empty when fine. */
export function approvalProblems(plan: Plan): string[] {
  const out: string[] = [];
  if (plan.sections.length < 2) out.push("Keep at least two slides.");
  plan.sections.forEach((s, i) => {
    if (!s.heading.trim()) out.push(`Slide ${i + 1} needs a title.`);
    if (!s.narration.trim()) out.push(`Slide ${i + 1} needs a voiceover.`);
  });
  return out;
}

export const lengthLabel = (sec: number) => fmt(sec);

/** The design's name for people: "Cover", "Cards", "Plain bullets"... */
export function designName(design: Section["design"]): string {
  if (design === "cover") return "Cover";
  if (design === "bullets") return "Plain bullets";
  return design in DESIGNS ? DESIGNS[design as DesignKind].label : String(design);
}

/**
 * What is written on a slide, as plain lines of text (for read-only views). Empty fields are left out, and the cover's
 * one bullet isn't repeated because it is the same text as its subtitle.
 */
export function slideSummaryLines(s: Section): string[] {
  const out: string[] = [];
  const add = (t: string | undefined, prefix = "") => { const v = t?.trim(); if (v) out.push(prefix + v); };
  add(s.subtitle);
  for (const c of s.cards ?? []) {
    add([c.title, c.body].map((x) => x?.trim()).filter(Boolean).join(": "));
    for (const it of c.items ?? []) add(it, "• ");
  }
  if (s.design !== "cover") for (const p of s.points ?? []) add(p, "• ");
  add(s.note, "Tip: ");
  return out;
}

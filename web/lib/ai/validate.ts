// Quality rules for what the AI writes. Pure functions: they check an answer, trim it to the limits, and write the
// "please fix this" message. They work the same for every provider, so a weaker free model gets the same safety net.
import type { Plan, Proposal, Section } from "@/lib/ai/prompts";
import { DESIGNS, type Card, type DesignKind, type DesignSpec } from "@/lib/designs";
import { MAX_SLIDES, slideCount, targetWords, words, type LessonSettings } from "@/lib/timing";

/**
 * Text a lazy or confused model leaves behind. Short stand-ins only count when they are the WHOLE field
 * ("Idea 1"), so real sentences like "The first point of contact" are never flagged.
 */
const WHOLE_FIELD = /^\s*(?:(?:first|second|third|fourth) (?:point|item)|(?:idea|point|card|step|slide|item) \d|new slide|tbd|untitled)\.?\s*$/i;
const ANYWHERE = /lorem ipsum|follow-up statement|to be written|your text here/i;
export const isPlaceholder = (text: string | undefined) => !!text && (WHOLE_FIELD.test(text) || ANYWHERE.test(text));

const MAX_PROBLEMS = 12;
type Settings = Pick<LessonSettings, "durationSec" | "speed">;

/** Words in a piece of text; empty or missing counts as 0. */
const wc = (t: string | undefined) => words(t ?? "");

// ---------- cutting text to length ----------

const DANGLING = new Set(["and", "or", "but", "the", "a", "an", "to", "of", "in", "on", "for", "with", "so", "that", "as", "your", "their", "is", "are"]);

/** Shortens text to at most `max` words, ending at a sentence end if one is close, never on a dangling word. */
export function clampWords(text: string | undefined, max: number): string {
  const t = (text ?? "").trim();
  const ws = t.split(/\s+/).filter(Boolean);
  if (ws.length <= max) return t;
  let cut = ws.slice(0, max).join(" ");
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentenceEnd > cut.length * 0.5) return cut.slice(0, sentenceEnd + 1);
  const parts = cut.split(" ");
  while (parts.length > 1 && DANGLING.has(parts[parts.length - 1].toLowerCase().replace(/[^a-z]/g, ""))) parts.pop();
  cut = parts.join(" ").replace(/[,;:\-–]+$/, "");
  return /[.!?]$/.test(cut) ? cut : cut + "…";
}

// ---------- checking ----------

const limits = (design: Section["design"]) => (design in DESIGNS ? DESIGNS[design as DesignKind] : null);

/** What is wrong with a written lesson, in words the model can act on. Empty when it is fine. */
export function planProblems(plan: Plan, st: Settings): string[] {
  const out: string[] = [];
  const n = slideCount(st.durationSec);
  const budget = Math.round(targetWords(st, n) / n);
  const add = (s: string) => { if (out.length < MAX_PROBLEMS) out.push(s); };

  if (plan.sections.length !== n) add(`It must have exactly ${n} slides, but has ${plan.sections.length}.`);
  if (plan.sections[0] && plan.sections[0].design !== "cover") add(`Slide 1 must use the "cover" design.`);

  plan.sections.forEach((s, i) => {
    const k = i + 1;
    if (!s.heading.trim()) add(`Slide ${k} has no heading.`);
    const w = wc(s.narration);
    if (!w) add(`Slide ${k} has no voiceover.`);
    else if (w > budget * 1.8) add(`Slide ${k}'s voiceover is ${w} words. Shorten it or move a step to a nearby slide.`);
    else if (i > 0 && i < plan.sections.length - 1 && w < budget * 0.35) add(`Slide ${k}'s voiceover is ${w} words. Explain the step using the supplied details.`);

    const spec = limits(s.design);
    if (spec) {
      if (wc(s.heading) > spec.headingMaxWords + 1) add(`Slide ${k}'s heading is ${wc(s.heading)} words. The limit is ${spec.headingMaxWords}.`);
      if (spec.subtitleMaxWords && wc(s.subtitle) > spec.subtitleMaxWords + 2) add(`Slide ${k}'s subtitle is ${wc(s.subtitle)} words. The limit is ${spec.subtitleMaxWords}.`);
      const cards = s.cards ?? [];
      if (cards.length < 2) add(`Slide ${k} (${s.design}) needs at least 2 cards.`);
      if (cards.length > spec.units) add(`Slide ${k} (${s.design}) holds at most ${spec.units} cards, but has ${cards.length}.`);
      cards.slice(0, spec.units).forEach((c, j) => {
        const r = spec.roles;
        if (r.title && wc(c.title) > r.title.maxWords + 1) add(`Slide ${k} card ${j + 1}'s title is ${wc(c.title)} words. The limit is ${r.title.maxWords}.`);
        if (r.body && wc(c.body) > Math.ceil(r.body.maxWords * 1.3)) add(`Slide ${k} card ${j + 1}'s text is ${wc(c.body)} words. The limit is ${r.body.maxWords}.`);
        if (r.items && (c.items?.length ?? 0) > r.items.count) add(`Slide ${k} card ${j + 1} has ${c.items?.length} items. The limit is ${r.items.count}.`);
        if (r.items && (c.items ?? []).some((it) => wc(it) > Math.ceil(r.items!.maxWords * 1.3))) add(`Slide ${k} card ${j + 1} has an item over ${r.items.maxWords} words.`);
      });
      if (spec.noteMaxWords && wc(s.note) > spec.noteMaxWords + 3) add(`Slide ${k}'s tip is ${wc(s.note)} words. The limit is ${spec.noteMaxWords}.`);
    }

    const fields = [s.heading, s.subtitle, s.note, ...s.points, ...(s.cards ?? []).flatMap((c) => [c.title, c.body, ...(c.items ?? [])]), s.narration];
    if (fields.some(isPlaceholder)) add(`Slide ${k} contains placeholder text. Replace it with real, specific content about the topic.`);
  });
  return out;
}

/** How far a plan is from right: problems found, plus extra weight for the wrong number of slides. Lower is better. */
export function planScore(plan: Plan, st: Settings): number {
  return planProblems(plan, st).length + Math.abs(plan.sections.length - slideCount(st.durationSec)) * 2;
}

export function ideaProblems(ideas: Proposal[]): string[] {
  const out: string[] = [];
  if (ideas.length < 3) out.push(`It must have 3 ideas, but has ${ideas.length}.`);
  ideas.forEach((p, i) => {
    if (!p.title.trim() || p.title === "Untitled") out.push(`Idea ${i + 1} has no title.`);
    if (!p.hook.trim()) out.push(`Idea ${i + 1} has no opening line.`);
    if (!p.objective.trim()) out.push(`Idea ${i + 1} has no objective.`);
  });
  return out;
}

// ---------- fitting a card to what its design actually shows ----------

const stripNumbering = (t: string) => t.replace(/^\s*(?:step\s*)?\d+\s*[.):\-–]\s*/i, "").trim();

/**
 * Models tend to fill every field of every card. A design only shows some of them: numbered steps show one text,
 * checklists show a title and items. So: leading numbers ("1. Situation") are removed, a title the design has no room
 * for is folded into the text ("Situation: Pinpoint the time"), and fields the design never shows are dropped.
 */
export function shapeCard(card: Card, roles: DesignSpec["roles"]): Card {
  let title = stripNumbering(card.title ?? "");
  let body = (card.body ?? "").trim();
  if (!roles.title && title) {
    body = !body ? title : body.toLowerCase().startsWith(title.toLowerCase()) ? body : `${title}: ${body}`;
    title = "";
  }
  return {
    ...card,
    title,
    body: roles.body || !roles.title ? body : "", // a title-only card (checklists, columns) shows no text
    items: roles.items ? card.items ?? [] : [],
    ...(roles.tag ? {} : { tag: undefined }),
  };
}

// ---------- trimming what is still too long ----------

/** Forces a plan inside the design limits. Run after any repair, so a stubborn model can't produce a broken slide. */
export function clampPlan(plan: Plan): Plan {
  return {
    ...plan,
    sections: plan.sections.slice(0, MAX_SLIDES).map((s): Section => {
      const spec = limits(s.design);
      if (!spec) return { ...s, heading: clampWords(s.heading, 8), points: s.points.map((p) => clampWords(p, 12)) };
      const r = spec.roles;
      return {
        ...s,
        // The same allowances planProblems() uses, so trimmed text always passes the check.
        heading: clampWords(s.heading, spec.headingMaxWords + 1),
        subtitle: s.subtitle ? clampWords(s.subtitle, (spec.subtitleMaxWords ?? 10) + 2) : s.subtitle,
        note: s.note ? clampWords(s.note, (spec.noteMaxWords ?? 14) + 3) : s.note,
        cards: (s.cards ?? []).slice(0, spec.units).map((raw) => shapeCard(raw, r)).map((c) => ({
          ...c,
          title: r.title ? clampWords(c.title, r.title.maxWords + 1) : c.title,
          body: r.body ? clampWords(c.body, Math.ceil(r.body.maxWords * 1.3)) : c.body,
          items: r.items ? (c.items ?? []).slice(0, r.items.count).map((it) => clampWords(it, Math.ceil(r.items!.maxWords * 1.3))) : c.items,
        })),
      };
    }),
  };
}

// ---------- the "please fix this" message ----------

export function repairPrompt(original: string, previous: unknown, problems: string[]): string {
  const prev = typeof previous === "string" ? previous : JSON.stringify(previous) ?? "";
  return `${original}

Your previous answer was:
${prev.slice(0, 12000)}

It had these problems:
${problems.map((p) => `- ${p}`).join("\n")}

Fix every problem. Keep everything that was already fine. Reply with only the complete corrected JSON.`;
}

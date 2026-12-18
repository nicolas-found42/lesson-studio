// Pure helpers for the Slides step: showing what an AI change would alter, and safe reordering.
import type { Section } from "@/lib/ai/prompts";
import { setOverride, type ElementStyle, type Overrides } from "@/lib/element-style";
import { MAX_EXTRAS, cropExtra, extraKey, isExtraKey, type Crop, type Extra } from "@/lib/extras";

import type { CommentRow } from "./slides-types";

export function currentSuggestion(comment: CommentRow, sections: Section[]) {
  const target = sections[comment.slide_index];
  return !!(comment.original && target && !diffSections(comment.original, target).length);
}

export type Change = { key: string; label: string; before: string; after: string };

const lines = (a: string[] | undefined) => (a ?? []).join("\n");

/** The fields that differ between a slide and its proposed revision, in reading order. Empty when nothing changed. */
export function diffSections(before: Section, after: Section): Change[] {
  const out: Change[] = [];
  const add = (key: string, label: string, b: string, a: string) => {
    if (b.trim() !== a.trim()) out.push({ key, label, before: b || "(empty)", after: a || "(empty)" });
  };
  add("design", "Slide design", before.design, after.design);
  add("heading", "Slide title", before.heading, after.heading);
  add("subtitle", "Subtitle", before.subtitle ?? "", after.subtitle ?? "");
  add("points", "On the slide", lines(before.points), lines(after.points));

  const n = Math.max(before.cards?.length ?? 0, after.cards?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const b = before.cards?.[i], a = after.cards?.[i];
    if (!b || !a) {
      out.push({ key: `cards.${i}`, label: `Card ${i + 1}`, before: b ? [b.title, b.body, lines(b.items)].filter(Boolean).join(" · ") : "(none)", after: a ? [a.title, a.body, lines(a.items)].filter(Boolean).join(" · ") : "(removed)" });
      continue;
    }
    add(`cards.${i}.title`, `Card ${i + 1} title`, b.title ?? "", a.title ?? "");
    add(`cards.${i}.body`, `Card ${i + 1} text`, b.body ?? "", a.body ?? "");
    add(`cards.${i}.items`, `Card ${i + 1} items`, lines(b.items), lines(a.items));
  }
  add("note", "Tip", before.note ?? "", after.note ?? "");
  add("narration", "Voiceover", before.narration, after.narration);
  return out;
}

/** Move slide `from` to position `to` (both clamped). Returns a new array. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (target === from) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

/**
 * Accept a revision the AI proposed, but never let it break the slide: keep the title and voiceover if the AI
 * left them blank, and keep the original design if the AI named one that doesn't exist.
 */
export function applyRevision(original: Section, revised: Section): Section {
  return {
    ...revised,
    speaker: original.speaker,
    recording: original.recording,
    design: revised.design || original.design,
    heading: revised.heading.trim() ? revised.heading : original.heading,
    narration: revised.narration.trim() ? revised.narration : original.narration,
    // Styling is the user's own work: a suggestion made earlier must never overwrite what they styled since.
    ...stylingOf(original),
  };
}

/** The slide with one element's style changed (see setOverride). Null clears that element's style. */
export function applyStyle(section: Section, key: string, patch: Partial<ElementStyle> | null): Section {
  const overrides = setOverride(section.overrides, key, patch);
  if (overrides === section.overrides) return section;
  const { overrides: _old, ...rest } = section;
  void _old;
  return overrides ? { ...rest, overrides } : rest;
}

// ---------- editing text directly on the slide ----------

/** Which piece of text on the slide was edited. `index` picks the line within a list (bullets, card items). */
export type InlineTarget = { path: string; index?: number };

/**
 * Turns the `data-path` / `data-index` a slide element carries into a target, or null if it isn't a field we know.
 * Paths: heading, subtitle, note, points, cards.K.title, cards.K.body, cards.K.items.
 */
export function parseInlineTarget(path: string | undefined, index?: string | number | null): InlineTarget | null {
  if (!path) return null;
  const n = index === undefined || index === null || index === "" ? undefined : Number(index);
  if (n !== undefined && (!Number.isInteger(n) || n < 0)) return null;
  if (["heading", "subtitle", "note"].includes(path)) return { path };
  if (/^x\.t-[a-z0-9]{4,8}$/.test(path)) return n === undefined ? { path } : null;
  if (path === "points") return n === undefined ? null : { path, index: n };
  const m = path.match(/^cards\.(\d+)\.(title|body|items)$/);
  if (!m) return null;
  if (m[2] === "items" && n === undefined) return null;
  return { path, index: n };
}

/**
 * Text as read from an editable element, made safe to store. Browsers add non-breaking spaces and line breaks
 * (a <br> in the cover title); neither belongs in a title. While the person is still typing we keep their spaces
 * (a trailing space is part of typing the next word); when they finish (`final`) we tidy it.
 */
export function cleanInlineText(raw: string, final: boolean): string {
  const t = raw.replace(/ /g, " ").replace(/\s*[\r\n]+\s*/g, " ");
  return final ? t.replace(/\s{2,}/g, " ").trim() : t;
}

/**
 * The slide with one piece of text replaced. Never throws and never changes anything it doesn't recognise:
 * an unknown path, or a line or card that doesn't exist, returns the slide untouched.
 * When editing finishes (`final`) and a bullet or card item is left empty, that line is removed rather than kept blank.
 */
export function applyInline(section: Section, target: InlineTarget, text: string, final = false): Section {
  const { path, index } = target;
  const setLine = (list: string[] | undefined, i: number | undefined): string[] | null => {
    if (!list || i === undefined || i < 0 || i >= list.length) return null;
    const next = list.slice();
    if (final && text.trim() === "") next.splice(i, 1);
    else next[i] = text;
    return next;
  };

  const x = path.match(/^x\.(t-[a-z0-9]{4,8})$/);
  if (x) return { ...section, extras: (section.extras ?? []).map((e) => (e.id === x[1] ? { ...e, text } : e)) };
  if (path === "heading") return { ...section, heading: text };
  if (path === "note") return { ...section, note: text };
  if (path === "subtitle") {
    // On the cover, the one subtitle line is also the first bullet; keep the two in step.
    return section.design === "cover" ? { ...section, subtitle: text, points: [text] } : { ...section, subtitle: text };
  }
  if (path === "points") {
    const points = setLine(section.points, index);
    return points ? { ...section, points } : section;
  }
  const m = path.match(/^cards\.(\d+)\.(title|body|items)$/);
  if (!m || !section.cards) return section;
  const k = Number(m[1]);
  const card = section.cards[k];
  if (!card) return section;
  let updated = card;
  if (m[2] === "title") updated = { ...card, title: text };
  else if (m[2] === "body") updated = { ...card, body: text };
  else {
    const items = setLine(card.items, index);
    if (!items) return section;
    updated = { ...card, items };
  }
  return { ...section, cards: section.cards.map((c, j) => (j === k ? updated : c)) };
}

/** Everything the user styled on a slide (element styles and background): what undo and redo save and restore. */
export type Styling = { overrides: Overrides | undefined; background: string | undefined; extras: Extra[] | undefined };
export const stylingOf = (section: Section): Styling => ({ overrides: section.overrides, background: section.background, extras: section.extras });

/** The slide with its styling replaced wholesale (used by undo and redo). */
export function withStyling(section: Section, styling: Styling): Section {
  if (section.overrides === styling.overrides && section.background === styling.background && section.extras === styling.extras) return section;
  const { overrides: _o, background: _b, extras: _e, ...rest } = section;
  void _o; void _b; void _e;
  return { ...rest, ...(styling.overrides ? { overrides: styling.overrides } : {}), ...(styling.background ? { background: styling.background } : {}), ...(styling.extras ? { extras: styling.extras } : {}) };
}

/** The slide with a new background colour (a 6-digit hex), or the template's own when null or not a valid colour. */
export function withBackground(section: Section, hex: string | null): Section {
  const valid = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : undefined;
  return withStyling(section, { ...stylingOf(section), background: valid });
}

/** The slide with one more element on it. Ignored once there are already 12. */
export function addExtra(section: Section, extra: Extra): Section {
  const list = section.extras ?? [];
  if (list.length >= MAX_EXTRAS || list.some((e) => e.id === extra.id)) return section;
  return { ...section, extras: [...list, extra] };
}

/** The slide without an added element (and without the styling that belonged to it). Unknown names change nothing. */
export function removeExtra(section: Section, key: string): Section {
  if (!isExtraKey(key) || !section.extras?.some((e) => extraKey(e) === key)) return section;
  const extras = section.extras.filter((e) => extraKey(e) !== key);
  const overrides = setOverride(section.overrides, key, null);
  return withStyling(section, { ...stylingOf(section), extras: extras.length ? extras : undefined, overrides });
}

/** The slide with one picture cropped (or its crop removed when `crop` is undefined). Anything that isn't a picture is left alone. */
export function cropPicture(section: Section, key: string, crop: Crop | undefined): Section {
  const extra = section.extras?.find((e) => extraKey(e) === key);
  if (!extra || extra.type !== "image") return section;
  return { ...section, extras: section.extras!.map((e) => (e === extra ? cropExtra(e, crop) : e)) };
}

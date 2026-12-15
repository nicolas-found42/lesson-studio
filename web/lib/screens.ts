// "Screens first": the author adds the real screenshots of the steps, in order, before the outline is written. The AI reads each
// one (what it shows, what to click), and the lesson is written around them, so nothing on a slide describes a screen the AI
// only imagined. Pure functions, all tested.
import { IMAGE_PATH, imageExtra, newExtra, type Extra } from "@/lib/extras";
import { parseTarget, placeOnTarget, type Box } from "@/lib/placement";
import { slideCount } from "@/lib/timing";

export const MAX_SCREENS = 6;

export type Screen = {
  /** Where the picture is kept (private storage, shown through the app). */
  src: string;
  /** The picture's own size in pixels. */
  w: number;
  h: number;
  /** What the author says is happening here, in their own words. Optional. */
  note?: string;
  /** What the AI read on the screen. */
  shows?: string;
  /** The visible label of the thing to click or use next. */
  click?: string;
  /** Where that thing is, as fractions of the picture. */
  box?: Box;
  /**
   * The author looked at what the AI read (what the screen is, what to click, where) and says it is right, or corrected it.
   * Nothing is written into a lesson from a screen that isn't checked.
   */
  ok?: boolean;
};

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function validBox(value: unknown): value is Box {
  if (!value || typeof value !== "object" || !("x" in value && "y" in value && "w" in value && "h" in value)) return false;
  const { x, y, w, h } = value;
  const fraction = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1;
  return fraction(x) && fraction(y) && fraction(w) && fraction(h) &&
    w > 0.005 && h > 0.005 && x + w <= 1.001 && y + h <= 1.001;
}

/** Anything (saved data, a form field) turned into a safe list: only pictures from our own storage, bounded text, at most six. */
export function normalizeScreens(raw: unknown): Screen[] {
  if (!Array.isArray(raw)) return [];
  const out: Screen[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.src !== "string" || !IMAGE_PATH.test(o.src)) continue;
    const w = typeof o.w === "number" && o.w >= 1 && o.w <= 20000 ? Math.round(o.w) : 0;
    const h = typeof o.h === "number" && o.h >= 1 && o.h <= 20000 ? Math.round(o.h) : 0;
    if (!w || !h) continue;
    const s: Screen = { src: o.src, w, h };
    const note = clean(o.note, 300), shows = clean(o.shows, 240), click = clean(o.click, 100);
    if (note) s.note = note;
    if (shows) s.shows = shows;
    if (click) s.click = click;
    if (validBox(o.box)) s.box = { x: o.box.x, y: o.box.y, w: o.box.w, h: o.box.h };
    if (o.ok === true) s.ok = true;
    out.push(s);
    if (out.length >= MAX_SCREENS) break;
  }
  return out;
}

/** The AI's reading of one screenshot, made safe. Always returns something usable, even when it saw little. */
export function parseScreenReading(raw: unknown): Pick<Screen, "shows" | "click" | "box"> {
  const one = Array.isArray(raw) ? raw[0] : raw; // the AI sometimes wraps its single answer in a list
  const o = one && typeof one === "object" && !Array.isArray(one) ? (one as Record<string, unknown>) : {};
  const shows = clean(o.shows, 240), click = clean(o.click, 100);
  const box = o.box == null ? null : parseTarget({ found: true, box: o.box });
  return { ...(shows ? { shows } : {}), ...(click ? { click } : {}), ...(box && click ? { box } : {}) }; // a box without a label isn't something to point at
}

/** How many screens a lesson of this length can hold: every slide but the opening hook and the closing recap. */
export const maxScreens = (durationSec: number): number => Math.min(MAX_SCREENS, Math.max(0, slideCount(durationSec) - 2));

/** The screens as the plain list the AI is shown. It never sees the pictures here, only what was read from them. */
export function screensBlock(screens: Screen[]): string {
  return screens
    .map((s, i) => {
      const parts = [`Screen ${i + 1}:`, s.shows ? `shows: ${s.shows}` : "shows: (not read)"];
      if (s.click) parts.push(`the thing to click or use: "${s.click}"`);
      if (s.note) parts.push(`the author says: ${s.note}`);
      return parts.join(" ");
    })
    .join("\n");
}

type SectionLike = { screen?: number; caption?: string; design: string; points: string[]; extras?: Extra[] };

const PICTURE_AREA = { top: 130, height: 290 }; // below the slide's title, above the footer
const PICTURE_MAX = { w: 800, h: 270 };
const CAPTION_BOX = { x: 80, y: 430, w: 800, h: 64 };

/**
 * Puts each screen's picture on the slide the AI gave it to, with an arrow on the thing to click. A screen slide keeps only its
 * title and picture (the voiceover says the rest). Returns the sections and the numbers (1-based) of screens no slide used.
 */
export function attachScreens<S extends SectionLike>(sections: S[], screens: Screen[]): { sections: S[]; unused: number[] } {
  const used = new Set<number>();
  const out = sections.map((s, index) => {
    const { screen, caption } = s;
    const rest = { ...s };
    delete rest.screen;
    delete rest.caption;
    const sc = screen ? screens[screen - 1] : undefined;
    if (!screen || !sc || used.has(screen) || index === 0) return rest; // never on the opening slide, or twice
    used.add(screen);
    const taken = (rest.extras ?? []).map((e) => e.id);
    const base = imageExtra(sc.src, sc.w, sc.h, sc.shows || sc.note || "Screenshot", taken);
    const scale = Math.min(PICTURE_MAX.w / sc.w, PICTURE_MAX.h / sc.h);
    const w = Math.max(40, Math.round(sc.w * scale)), h = Math.max(30, Math.round(sc.h * scale));
    const picture: Extra = { ...base, w, h, x: Math.round((960 - w) / 2), y: Math.round(PICTURE_AREA.top + (PICTURE_AREA.height - h) / 2) };
    const arrow = sc.box ? newExtra("mark", [...taken, picture.id], undefined, "rect", "arrow") : null;
    // One sentence under the picture, so the slide teaches on its own: what to do here and why.
    const words = (caption ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    const text: Extra | null = words ? { ...newExtra("text", [...taken, picture.id, ...(arrow ? [arrow.id] : [])]), ...CAPTION_BOX, text: words } : null;
    let next = { ...rest, design: "bullets", points: [] as string[], extras: [...(rest.extras ?? []), picture, ...(arrow ? [arrow] : []), ...(text ? [text] : [])] };
    if (arrow && sc.box) next = placeOnTarget(next, picture.id, arrow.id, sc.box, sc.w / sc.h, false, PICTURE_AREA);
    return next;
  });
  return { sections: out, unused: screens.map((_, i) => i + 1).filter((n) => !used.has(n)) };
}

// ---------- making sure what the AI read is right ----------

/** How many screens the author hasn't checked yet. The lesson can only be written when this is 0. */
export const uncheckedCount = (screens: Screen[]): number => screens.filter((s) => !s.ok).length;

/** A box from two corners dragged on the picture (each a fraction of it, in any order). Null when it is too small to mean anything. */
export function boxFromDrag(a: { x: number; y: number }, b: { x: number; y: number }): Box | null {
  const c = (n: number) => Math.min(1, Math.max(0, n));
  const x0 = Math.min(c(a.x), c(b.x)), x1 = Math.max(c(a.x), c(b.x)), y0 = Math.min(c(a.y), c(b.y)), y1 = Math.max(c(a.y), c(b.y));
  const r = (n: number) => Math.round(n * 1000) / 1000;
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return null;
  return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
}

const THING = "button|menu|tab|link|page|option|field|icon|dialog|popup|section|toggle|checkbox";

/** The names a piece of script gives to things on screen: anything in double quotes, and phrases like "the Add skill button". */
export function namedThings(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/[\u201c"]([^\u201c\u201d"]{2,40})[\u201d"]/g)) out.add(m[1].trim());
  for (const m of text.matchAll(new RegExp(`\\b(?:the|your)\\s+([A-Z][\\w-]*(?:\\s+[\\w-]+){0,3}?)\\s+(?:${THING})\\b`, "gi"))) {
    if (/^[A-Z]/.test(m[1])) out.add(m[1]); // only names that start with a capital: "the Add skill button", not "the big red button"
  }
  return [...out];
}

const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Names the script uses for things on screen that appear nowhere in `known` (the screens' text, the author's notes, the references). */
export function unknownNames(text: string, known: string): string[] {
  const hay = ` ${flat(known)} `;
  return namedThings(text).filter((n) => !hay.includes(` ${flat(n)} `));
}

/** Everything the author gave or confirmed about the screens, as one block of text to look names up in. */
export const screensCorpus = (screens: Screen[]): string => screens.map((s) => [s.shows, s.click, s.note].filter(Boolean).join(" ")).join(" ");

// ---------- putting the steps in the order a person would do them ----------

/** The start of the note that says the AI put the screens in a different order than they were added. The editor looks for it. */
export const REORDER_PREFIX = "I reordered your screenshots";

/** The screens (1-based) in the order the slides use them, each once. Anything out of range or repeated is left out. */
export function screenOrder(sections: { screen?: number }[], count: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const sec of sections) {
    const n = sec.screen;
    if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= count && !seen.has(n)) { seen.add(n); out.push(n); }
  }
  return out;
}

/** Null when the slides use the screens in the order they were added; otherwise a plain sentence saying what changed and why. */
export function reorderNote(order: number[], why?: string): string | null {
  if (order.every((n, i) => n === i + 1)) return null;
  const reason = (why ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
  return `${REORDER_PREFIX}: the slides use them in the order ${order.map((n) => `#${n}`).join(", ")}, instead of the order you added them.${reason ? ` Why: ${reason}` : ""}`;
}

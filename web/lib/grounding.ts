// "Show your source": a lesson that teaches from references (a skill file, notes) must say where each teaching slide's content
// comes from. The writer gives a short word-for-word quote per slide; this checks the quote is really in the references.
// A slide whose quote isn't there is flagged for the author, so a made-up explanation can't pass as the skill's own.

const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** True when the quote appears in the references, ignoring case, punctuation and spacing. Needs at least 3 words to count. */
export function quoteFound(quote: string | undefined, references: string): boolean {
  const q = flat(quote ?? "");
  if (q.split(" ").filter(Boolean).length < 3) return false;
  return ` ${flat(references)} `.includes(` ${q} `);
}

const SMALL = new Set("that this with from have your they them then than when what will would should could into only each also about after before there their which while where these those being".split(" "));
const stem = (w: string) => w.slice(0, 5);

/**
 * True when the slide really says what the quote says: at least half of the quote's meaningful words (4+ letters, same first five
 * letters) appear in the slide's own text. A real quote that has nothing to do with the slide fails this.
 */
export function quoteSupports(quote: string | undefined, slideText: string): boolean {
  const words = [...new Set(flat(quote ?? "").split(" ").filter((w) => w.length >= 4 && !SMALL.has(w)).map(stem))];
  if (!words.length) return false;
  const have = new Set(flat(slideText).split(" ").map(stem));
  return words.filter((w) => have.has(w)).length / words.length >= 0.5;
}

export const missingQuoteNote = (slide: number) => `Slide ${slide} explains something that isn't backed by a line in your references. Check it, or add the source.`;

export const mismatchedQuoteNote = (slide: number) => `Slide ${slide} quotes your references, but the quote isn't what the slide says. Check the slide says what the reference says.`;

type Card = { title?: string; body?: string; items?: string[] };
type Checkable = { design: string; screen?: number; source?: string; heading?: string; subtitle?: string; note?: string; cards?: Card[]; points?: string[]; narration?: string };

const textOf = (s: Checkable) => [s.heading, s.subtitle, s.note, ...(s.points ?? []), s.narration, ...(s.cards ?? []).flatMap((c) => [c.title, c.body, ...(c.items ?? [])])].filter(Boolean).join(" ");

/**
 * Takes the quotes off every slide (they are for checking, not for showing) and says which slides teach something without
 * a quote that is in the references. Slides that are the cover, or are built around a screenshot, aren't checked here.
 * With no references there is nothing to check against: nothing is flagged, and the author is told once.
 */
export function checkGrounding<S extends Checkable>(sections: S[], references: string): { sections: Omit<S, "source">[]; notes: string[] } {
  const stripped = sections.map((s) => { const copy = { ...s }; delete copy.source; return copy as Omit<S, "source">; });
  const notes: string[] = [];
  if (!references.trim()) {
    notes.push("You added no references, so the slides that explain what this is and why can't be checked against anything. Read them closely.");
    return { sections: stripped, notes };
  }
  sections.forEach((s, i) => {
    if (i === 0 || s.design === "cover" || s.screen) return;
    if (i === sections.length - 1) return; // the recap repeats what came before
    if (!quoteFound(s.source, references)) notes.push(missingQuoteNote(i + 1));
    else if (!quoteSupports(s.source, textOf(s))) notes.push(mismatchedQuoteNote(i + 1));
  });
  return { sections: stripped, notes };
}

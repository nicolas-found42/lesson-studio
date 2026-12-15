// The second check. A different AI call reads the finished lesson next to everything the author actually gave (references, confirmed
// screens, their own words) and lists each specific claim the lesson makes that none of it says. The check is a separate request.
import { screensBlock, type Screen } from "@/lib/screens";

export type Claim = { slide: number; claim: string; why: string };
export type VerifySlide = { heading?: string; subtitle?: string; note?: string; caption?: string; points?: string[]; cards?: { title?: string; body?: string; items?: string[] }[]; narration?: string };
export type VerifyInput = { slides: VerifySlide[]; references?: string; screens?: Screen[]; author?: string };

const slideText = (s: VerifySlide, i: number): string => {
  const cards = (s.cards ?? []).map((c) => [c.title, c.body, ...(c.items ?? [])].filter(Boolean).join(" - ")).filter(Boolean);
  return [`Slide ${i + 1}: ${s.heading ?? ""}`, s.subtitle, s.caption && `Caption: ${s.caption}`, ...(s.points ?? []), ...cards, s.note && `Tip: ${s.note}`, s.narration && `Voiceover: ${s.narration}`].filter(Boolean).join("\n");
};

export function verifyPrompt({ slides, references, screens, author }: VerifyInput): string {
  return `You are a strict fact-checker for a how-to lesson about a tool. The lesson may only say what the sources below say. Your job is to find what it says beyond them.

SOURCES (everything the author actually gave; nothing else is known to be true):
<references>
${(references ?? "").trim() || "(none)"}
</references>
<screens>
${screens?.length ? screensBlock(screens) : "(none)"}
</screens>
<author_words>
${(author ?? "").trim() || "(none)"}
</author_words>

THE LESSON:
${slides.map(slideText).join("\n\n")}

List every specific claim in the lesson that NONE of the sources says or clearly implies. Count these: a fact about how the tool works or what a setting, button or mode does; a requirement or prerequisite; an example, number or name; an inaccurate skill description or a module keyword that implies an unsupported capability; a description of what a result contains or means; a step the sources don't show.
Do not list: the order of steps; plain connecting words; the lesson restating a source in other words; encouragement; the hook's opening question.
For each give "slide" (its number), "claim" (the lesson's own words, max 15), and "why" (max 12 words: what is missing from the sources). At most 8, the most important first. If everything is supported, return an empty list.

Reply with only JSON: {"problems": [{"slide": 2, "claim": "...", "why": "..."}]}`;
}

/** The AI's answer, made safe: real slide numbers, short text, at most 8. */
export function parseClaims(raw: unknown, slideCount: number): Claim[] {
  const list = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { problems?: unknown }).problems : raw;
  if (!Array.isArray(list)) throw new Error("Missing fact-check results");
  const out: Claim[] = [];
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const slide = Number(o.slide);
    const claim = typeof o.claim === "string" ? o.claim.replace(/\s+/g, " ").trim().slice(0, 140) : "";
    const why = typeof o.why === "string" ? o.why.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (!Number.isInteger(slide) || slide < 1 || slide > slideCount || !claim) continue;
    out.push({ slide, claim, why });
    if (out.length >= 8) break;
  }
  if (list.length && !out.length) throw new Error("Unreadable fact-check results");
  return out;
}

/** What the author sees for each claim. */
export const claimNote = (c: Claim): string => `Slide ${c.slide} says “${c.claim}”${c.why ? `, but ${c.why.replace(/^[A-Z]/, (m) => m.toLowerCase()).replace(/[.]+$/, "")}` : ", which isn't in your sources"}. Check it is true, or take it out.`;

import { roomForShot } from "@/lib/shots";
import { checkGrounding } from "@/lib/grounding";
import { claimNote } from "@/lib/ai/verify";
import { attachScreens, maxScreens, normalizeScreens, REORDER_PREFIX, reorderNote, screenOrder, screensCorpus, uncheckedCount, unknownNames } from "@/lib/screens";
import type { Screen } from "@/lib/screens";
import type { IdeaState, LessonRow } from "@/lib/lesson-view";
import type { Plan } from "./prompts";
import { checkClaims, getProvider } from "./provider";

export function submittedScreens(value: FormDataEntryValue | null, saved: Screen[] | undefined, row: Pick<LessonRow, "id" | "owner_id">, duration: number): Screen[] | string {
  let raw: unknown = saved ?? [];
  const invalid = "Couldn't read all your screens. Check the pictures and try again.";
  if (value !== null) {
    if (typeof value !== "string") return invalid;
    try { raw = JSON.parse(value); } catch { return invalid; }
  }
  const screens = normalizeScreens(raw);
  if (!Array.isArray(raw) || raw.length !== screens.length) return invalid;
  if (screens.some(s => !s.src.startsWith(`/api/slide-image/${row.owner_id}/${row.id}/`))) return invalid;
  if (uncheckedCount(screens) || screens.some(s => !s.note && !s.shows)) return "Describe and confirm each screenshot before writing.";
  const fits = maxScreens(duration);
  if (screens.length > fits) return `This length fits ${fits} screenshots. Pick a longer length or remove ${screens.length - fits}.`;
  return screens;
}

export async function reviewPlan(draft: Plan, idea: Partial<IdeaState>, screens: Screen[], note: string, keepOrder: boolean): Promise<Plan> {
  const grounded = checkGrounding(draft.sections, idea.sources ?? "");
  const assumptions = [...(draft.assumptions ?? []).filter(a => !a.startsWith(REORDER_PREFIX)), ...grounded.notes];
  const author = [idea.prompt, note].filter(Boolean).join("\n");
  if (screens.length || idea.sources?.trim()) {
    try {
      const claims = await checkClaims(getProvider(), { slides: grounded.sections, references: idea.sources, screens, author });
      assumptions.push(...claims.map(claimNote));
    } catch {
      assumptions.push("I couldn't double-check this script against your sources just now. Read every slide against them before you approve.");
    }
  }

  const known = [screensCorpus(screens), idea.sources, author].join(" ");
  const slides = grounded.sections.map((sec, i) => {
    if (sec.screen || !sec.shot) return sec;
    if (screens.length || i === 0 || i === grounded.sections.length - 1) {
      return { ...sec, shot: undefined };
    }
    const names = unknownNames(`${sec.shot.capture} ${sec.shot.point}`, known);
    if (!names.length) return roomForShot(sec);
    assumptions.push(`Slide ${i + 1} suggests “${names.join("”, “")}”, which I couldn't verify. Check the real screen before pointing to a control.`);
    return roomForShot({ ...sec, shot: { capture: "Show the step as it appears in your app.", point: "" } });
  });
  if (!screens.length) return { ...draft, sections: slides, assumptions };
  const moved = keepOrder ? null : reorderNote(screenOrder(slides, screens.length), draft.orderWhy);
  if (moved) assumptions.unshift(moved);
  slides.forEach((sec, i) => {
    const text = [sec.heading, sec.narration, sec.caption, ...sec.points].join(" ");
    for (const name of unknownNames(text, known)) {
      assumptions.push(`Slide ${i + 1} names “${name}”, which isn't on any of your screens. Check it's real, or change the script.`);
    }
  });
  const { sections } = attachScreens(slides, screens);
  return { ...draft, sections, assumptions, orderWhy: undefined };
}

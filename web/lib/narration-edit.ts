import type { Plan } from "./ai/prompts";
import { VOICES } from "./voices";

export type NarrationEdit = { narration: string; speaker?: string };

export function editNarration(plan: Plan, edits: NarrationEdit[]): Plan | null {
  if (!Array.isArray(edits) || edits.length !== plan.sections.length) return null;
  const sections = [...plan.sections];
  for (const [index, edit] of edits.entries()) {
    if (!edit || typeof edit.narration !== "string" || !edit.narration.trim() || edit.narration.length > 5000) return null;
    if (edit.speaker !== undefined && !VOICES.some(v => v.id === edit.speaker)) return null;
    const current = sections[index];
    if (current.narration === edit.narration && current.speaker === edit.speaker) continue;
    sections[index] = { ...current, narration: edit.narration.trim(), speaker: edit.speaker };
  }
  return { ...plan, sections };
}

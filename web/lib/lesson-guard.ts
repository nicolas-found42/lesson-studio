import type { Studio } from "@/lib/sqlite/database";
import type { LessonRow } from "@/lib/lesson-view";
import { canEditStep, hasReached } from "@/lib/lesson-steps";
import type { StepKey } from "@/lib/data";

/**
 * Null when the person may change this step of the lesson now, otherwise the plain-words reason. The rules are in
 * `canEditStep` (lib/lesson-steps.ts). Jobs can only exist once a lesson has reached the Video step, so earlier steps skip
 * the extra lookup (these checks run on every autosave).
 */
export function whyNotEditable(store: Studio, row: Pick<LessonRow, "id" | "stage">, step: StepKey): string | null {
  const busy = hasReached(row.stage, "video") ? store.busy(row.id) : false;
  const result = canEditStep(row.stage, step, busy);
  return result.ok ? null : result.reason;
}

export const changedScript = "The script changed or could not be saved. Copy your edits and refresh.";

/** A missing form field must never authorize a write to revision zero. */
export function submittedRevision(fd: FormData) {
  const raw = fd.get("revision");
  return typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : -1;
}

"use server";

import { authorStore } from "@/lib/sqlite/server";
import { ACTIVITY_PAGE_SIZE } from "@/lib/lesson-steps";
import { fetchActivity } from "@/lib/events";
import { isUuid } from "@/lib/ids";

/** Keyset pagination keeps older records in order when a new attempt is logged. */
export async function olderLessonActivity(lessonId: string, before: string, id: string) {
  if (!isUuid(lessonId) || !isUuid(id) || !/^[\dT:.+Z-]{10,40}$/.test(before) || !Number.isFinite(Date.parse(before))) {
    throw new Error("Invalid activity cursor.");
  }
  const db = await authorStore();
  const page = await fetchActivity(db, lessonId, ACTIVITY_PAGE_SIZE, { created_at: before, id });
  if (!page.available) throw new Error("Could not load earlier activity.");
  return { rows: page.rows, more: Boolean(page.more) };
}

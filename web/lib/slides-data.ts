import type { Studio } from "@/lib/sqlite/database";
import type { Section } from "@/lib/ai/prompts";
import type { CommentRow, VersionRow } from "@/lib/slides-types";

const KEEP_VERSIONS = 20;

export async function fetchComments(store: Studio, lessonId: string): Promise<CommentRow[]> {
  return store.entries("comment", lessonId, -1);
}

export async function fetchVersions(store: Studio, lessonId: string): Promise<VersionRow[]> {
  return store
    .entries("version", lessonId, KEEP_VERSIONS)
    .map(({ id, created_at, snapshot }) => ({ id, created_at, label: snapshot.label, slides: snapshot.sections.length }));
}

export async function saveVersion(store: Studio, lessonId: string, label: string, sections: Section[]) {
  try {
    store.add("version", lessonId, { snapshot: { label, sections } });
    store.trimHistory(lessonId, KEEP_VERSIONS);
    return true;
  } catch {
    return false;
  }
}

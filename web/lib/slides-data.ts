// Database reads and writes for comments and version history. They take a Supabase client so they work from
// both pages and server actions; row-level security limits everything to the signed-in user's own lessons.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Section } from "@/lib/ai/prompts";
import type { CommentRow, VersionRow } from "@/lib/slides-types";

const KEEP_VERSIONS = 20;

export async function fetchComments(supabase: SupabaseClient, lessonId: string): Promise<CommentRow[]> {
  const { data, error } = await supabase
    .from("slide_comments")
    .select("id, slide_index, body, status, range, patch, created_at")
    .eq("lesson_id", lessonId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) console.error(`[fetchComments] ${error.code} ${error.message}`);
  return (data as CommentRow[] | null) ?? [];
}

export async function fetchVersions(supabase: SupabaseClient, lessonId: string): Promise<VersionRow[]> {
  const { data, error } = await supabase
    .from("lesson_versions")
    .select("id, snapshot, created_at")
    .eq("lesson_id", lessonId)
    .order("created_at", { ascending: false })
    .limit(KEEP_VERSIONS);
  if (error) console.error(`[fetchVersions] ${error.code} ${error.message}`);
  return ((data as { id: string; snapshot: { label?: string; sections?: unknown[] }; created_at: string }[] | null) ?? []).map((v) => ({
    id: v.id,
    label: v.snapshot?.label ?? "Earlier version",
    created_at: v.created_at,
    slides: v.snapshot?.sections?.length ?? 0,
  }));
}

/** Saves the slides as they are now, so a later change can be undone. Keeps only the latest few. */
export async function saveVersion(supabase: SupabaseClient, lessonId: string, label: string, sections: Section[]): Promise<boolean> {
  const { error } = await supabase.from("lesson_versions").insert({ lesson_id: lessonId, snapshot: { label, sections } });
  if (error) {
    console.error(`[saveVersion] ${error.code} ${error.message}`);
    return false;
  }
  const { data: old } = await supabase
    .from("lesson_versions").select("id").eq("lesson_id", lessonId).order("created_at", { ascending: false }).range(KEEP_VERSIONS, KEEP_VERSIONS + 200);
  if (old?.length) await supabase.from("lesson_versions").delete().in("id", old.map((o) => o.id));
  return true;
}

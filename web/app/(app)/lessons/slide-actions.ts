"use server";

import { writingProvider } from "@/lib/ai/writing-choice";

import { revalidatePath } from "next/cache";
import { aiErrorMessage } from "@/lib/ai/errors";
import { logDone, seconds, startActivity } from "@/lib/events";
import type { StepKey } from "@/lib/data";
import { whyNotEditable } from "@/lib/lesson-guard";
import { advanceStage } from "@/lib/lesson-steps";
import { reviseSlide } from "@/lib/ai/provider";
import { normalizePlan, normalizeSection, type Plan, type Section } from "@/lib/ai/prompts";
import type { LessonRow } from "@/lib/lesson-view";
import { approvalProblems } from "@/lib/outline";
import { applyRevision, diffSections } from "@/lib/slides-edit";
import { isTemplateId } from "@/lib/templates";
import { fetchComments, fetchVersions, saveVersion } from "@/lib/slides-data";
import type { CommentRow, SlidesResult } from "@/lib/slides-types";
import { createClient } from "@/lib/supabase/server";
import { DEFAULTS, MAX_SLIDES, slideCount, targetWords } from "@/lib/timing";
import type { FormState } from "@/app/(app)/lessons/actions";

const MAX_CHARS = 100_000;
const MAX_INSTRUCTION = 1000;

type Db = Awaited<ReturnType<typeof createClient>>;

/** The lesson, only if it exists, belongs to the user, and is on the Slides step with a written plan. */
async function slidesLesson(id: string): Promise<{ row: LessonRow & { plan: Plan }; supabase: Db } | { error: string }> {
  const supabase = await createClient();
  const { data } = await supabase.from("lessons").select("*").eq("id", id).maybeSingle();
  if (!data) return { error: "That lesson wasn't found." };
  const row = data as LessonRow;
  if (!row.plan) return { error: "Write the outline and approve it first." };
  const blocked = await whyNotEditable(supabase, row, "slides");
  if (blocked) return { error: blocked };
  return { row: row as LessonRow & { plan: Plan }, supabase };
}

async function setSections(supabase: Db, row: LessonRow & { plan: Plan }, sections: Section[]): Promise<string | null> {
  const { error } = await supabase.from("lessons").update({ plan: { ...row.plan, sections } }).eq("id", row.id);
  if (error) {
    console.error(`[setSections] ${error.code} ${error.message}`);
    return "Couldn't save the change. Try again.";
  }
  return null;
}

const cleanSections = (raw: unknown, title: string): Section[] | null => {
  if (JSON.stringify(raw ?? null).length > MAX_CHARS) return null;
  const plan = normalizePlan({ title, sections: raw }, title);
  return plan && plan.sections.length >= 2 ? plan.sections : null;
};

/** Autosave while the user edits slides. */
export async function saveSlides(lessonId: string, sections: unknown): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const clean = cleanSections(sections, found.row.title);
  if (!clean) return { error: `Keep between 2 and ${MAX_SLIDES} slides.` };
  const error = await setSections(found.supabase, found.row, clean);
  return error ? { error } : {};
}

/** "Ask Claude to change this": proposes a change to one slide. Nothing is applied until the user accepts. */
export async function askForChange(lessonId: string, slideIndex: number, instruction: string, selectedText: string): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, supabase } = found;

  const text = String(instruction ?? "").trim().slice(0, MAX_INSTRUCTION);
  const selected = String(selectedText ?? "").trim().slice(0, 500);
  const section = row.plan.sections[slideIndex];
  if (!Number.isInteger(slideIndex) || !section) return { error: "Pick a slide first." };
  if (!text) return { error: "Describe what should change." };

  const { data: comment, error: insertError } = await supabase
    .from("slide_comments")
    .insert({ lesson_id: row.id, slide_index: slideIndex, body: text, range: selected ? { selectedText: selected } : null, status: "open" })
    .select("id")
    .single();
  if (insertError || !comment) {
    console.error(`[askForChange] ${insertError?.code} ${insertError?.message}`);
    return { error: "Couldn't save your comment. Try again." };
  }
  const drop = () => supabase.from("slide_comments").delete().eq("id", comment.id);

  const settings = { ...DEFAULTS, ...(row.settings ?? {}) };
  const n = row.plan.sections.length || slideCount(settings.durationSec);
  const started = Date.now();
  const activity = await startActivity(supabase, row.id, "slides", `Asking the AI to change slide ${slideIndex + 1}`);
  let revised: Section | null = null;
  let modelLabel: string;
  try {
    const writer = await writingProvider(row.id);
    modelLabel = writer.label;
    revised = await reviseSlide(writer.ai, {
      section, sources: row.idea?.sources, instruction: text, selectedText: selected || undefined, lessonTitle: row.title,
      narrationWords: Math.round(targetWords(settings, n) / n),
    });
  } catch (e) {
    console.error(`[askForChange] ${(e as Error).message}`);
    await drop();
    const message = aiErrorMessage(e, "Couldn't get a suggestion just now. Try again in a moment.");
    await activity.fail(message);
    revalidatePath(`/lessons/${row.id}`);
    return { error: message };
  }
  if (!revised) {
    await drop();
    await activity.fail("The AI's answer came back in the wrong shape.");
    revalidatePath(`/lessons/${row.id}`);
    return { error: "The AI's answer came back in the wrong shape. Try again." };
  }
  const proposal = applyRevision(section, revised);
  if (!diffSections(section, proposal).length) {
    await drop();
    await activity.done(`No change needed (${seconds(started)} s · ${modelLabel})`);
    revalidatePath(`/lessons/${row.id}`);
    return { error: "Nothing needed to change. Try describing the change differently." };
  }

  const { error: patchError } = await supabase.from("slide_comments").update({ patch: proposal }).eq("id", comment.id).select("id").single();
  if (patchError) {
    await drop();
    const error = "Couldn't save the suggestion. Try again.";
    await activity.fail(error);
    return { error };
  }
  await activity.done(`Suggestion ready in ${seconds(started)} s · ${modelLabel}. Accept or dismiss it.`);
  revalidatePath(`/lessons/${row.id}`);
  return { comments: await fetchComments(supabase, row.id) };
}

const versionError = { error: "Couldn't save a copy to version history. Your slides haven't changed. Try again." };

/** Accept or dismiss a proposed change. Accepting saves the old slides as a version first, so it can be undone. */
export async function resolveChange(lessonId: string, commentId: string, accept: boolean): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, supabase } = found;

  const { data } = await supabase.from("slide_comments").select("*").eq("id", String(commentId)).eq("lesson_id", row.id).maybeSingle();
  const comment = data as (CommentRow & { lesson_id: string }) | null;
  if (!comment || comment.status !== "open") return { error: "That suggestion was already handled." };

  if (!accept) {
    const { error } = await supabase.from("slide_comments").update({ status: "dismissed" }).eq("id", comment.id);
    if (error) return { error: "Couldn’t dismiss the suggestion. Try again." };
    await logDone(supabase, row.id, "slides", `Dismissed a suggestion for slide ${comment.slide_index + 1}`);
    revalidatePath(`/lessons/${row.id}`);
    return { comments: await fetchComments(supabase, row.id) };
  }

  const current = row.plan.sections[comment.slide_index];
  if (!current || !comment.patch) return { error: "That slide no longer exists." };

  if (!await saveVersion(supabase, row.id, `Before: ${comment.body.slice(0, 50)}`, row.plan.sections)) {
    return versionError;
  }
  const sections = [...row.plan.sections];
  sections[comment.slide_index] = applyRevision(current, normalizeSection(comment.patch));
  const error = await setSections(supabase, row, sections);
  if (error) return { error };
  const applied = await supabase.from("slide_comments").update({ status: "applied" }).eq("id", comment.id);
  if (applied.error) return { sections, error: "The slide was saved. Dismiss the suggestion to close it." };
  await logDone(supabase, row.id, "slides", `Applied a suggestion to slide ${comment.slide_index + 1}`, "The earlier version is saved in Version history.");
  revalidatePath(`/lessons/${row.id}`);
  return { sections, comments: await fetchComments(supabase, row.id), versions: await fetchVersions(supabase, row.id) };
}

/** Go back to an earlier version. The current slides are saved as a version first. */
export async function restoreVersion(lessonId: string, versionId: string): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, supabase } = found;

  const { data } = await supabase.from("lesson_versions").select("snapshot").eq("id", String(versionId)).eq("lesson_id", row.id).maybeSingle();
  const restored = cleanSections((data as { snapshot?: { sections?: unknown } } | null)?.snapshot?.sections, row.title);
  if (!restored) return { error: "That version couldn't be restored." };

  if (!await saveVersion(supabase, row.id, "Before restoring an earlier version", row.plan.sections)) {
    return versionError;
  }
  const error = await setSections(supabase, row, restored);
  if (error) return { error };
  await logDone(supabase, row.id, "slides", "Restored an earlier version", "Your previous slides are saved in Version history.");
  revalidatePath(`/lessons/${row.id}`);
  return { sections: restored, versions: await fetchVersions(supabase, row.id) };
}

/** "Approve slides": moves on to the Video step. */
export async function approveSlides(_prev: FormState, fd: FormData): Promise<FormState> {
  const found = await slidesLesson(String(fd.get("lessonId") ?? ""));
  if ("error" in found) return found;
  const { row, supabase } = found;

  const raw = String(fd.get("sections") ?? "");
  let sections: Section[] | null = null;
  if (raw && raw.length <= MAX_CHARS) {
    try { sections = cleanSections(JSON.parse(raw), row.title); } catch { return { error: "Couldn't read your slides." }; }
  }
  if (!sections) return { error: "Couldn't read all your slides. Check the length and try again." };
  const problems = approvalProblems({ ...row.plan, sections });
  if (problems.length) return { error: problems.join(" ") };

  if (!await saveVersion(supabase, row.id, "Approved slides", sections)) {
    return versionError;
  }
  const { error } = await supabase.from("lessons").update({ stage: advanceStage(row.stage, "video"), plan: { ...row.plan, sections } }).eq("id", row.id);
  if (error) {
    console.error(`[approveSlides] ${error.code} ${error.message}`);
    return { error: "Couldn't approve the slides. Try again." };
  }
  await supabase.from("slide_comments").update({ status: "dismissed" }).eq("lesson_id", row.id).eq("status", "open");
  await logDone(supabase, row.id, "slides", "Slides approved", `${sections.length} slides`);
  revalidatePath(`/lessons/${row.id}`);
  return null;
}

/**
 * Choose the slide template a lesson uses (null = the built-in look). Applies to the slides, the thumbnails and the video.
 * Only the person's own templates are allowed: the lookup runs as them, so another person's template id finds nothing.
 */
export async function setLessonTemplate(lessonId: string, templateId: string | null): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("id, settings, stage").eq("id", String(lessonId)).maybeSingle();
  if (!lesson) return { error: "That lesson wasn't found." };
  const blocked = await whyNotEditable(supabase, { id: lesson.id, stage: lesson.stage as StepKey }, "slides");
  if (blocked) return { error: blocked };

  const settings = { ...((lesson.settings as Record<string, unknown> | null) ?? {}) };
  if (templateId === null) delete settings.templateId;
  else {
    if (!isTemplateId(templateId)) return { error: "That template wasn't found." };
    const { data: t } = await supabase.from("templates").select("id").eq("id", templateId).maybeSingle();
    if (!t) return { error: "That template wasn't found." };
    settings.templateId = templateId;
  }
  const { error } = await supabase.from("lessons").update({ settings }).eq("id", lesson.id);
  if (error) {
    console.error(`[setLessonTemplate] ${error.code} ${error.message}`);
    return { error: "Couldn't change the template. Try again." };
  }
  await logDone(supabase, lesson.id, "slides", templateId === null ? "Switched to the built-in template" : "Changed the slide template");
  revalidatePath(`/lessons/${lesson.id}`);
  return {};
}

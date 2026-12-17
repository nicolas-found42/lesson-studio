"use server";

import { writingProvider } from "@/lib/ai/writing-choice";

import { revalidatePath } from "next/cache";
import { aiErrorMessage } from "@/lib/ai/errors";
import { logDone, seconds, startActivity } from "@/lib/events";
import { changedScript, submittedRevision, whyNotEditable } from "@/lib/lesson-guard";
import { advanceStage } from "@/lib/lesson-steps";
import { reviseSlide } from "@/lib/ai/provider";
import { normalizePlan, normalizeSection, type Plan, type Section } from "@/lib/ai/prompts";
import type { LessonRow } from "@/lib/lesson-view";
import { approvalProblems } from "@/lib/outline";
import { applyRevision, currentSuggestion, diffSections } from "@/lib/slides-edit";
import { isTemplateId } from "@/lib/templates";
import { fetchComments, fetchVersions } from "@/lib/slides-data";
import type { SlidesResult } from "@/lib/slides-types";
import { authorStore } from "@/lib/sqlite/server";
import { DEFAULTS, MAX_SLIDES, slideCount, targetWords } from "@/lib/timing";
import type { FormState } from "@/app/(app)/lessons/actions";

const MAX_CHARS = 100_000;
const MAX_INSTRUCTION = 1000;

type Db = Awaited<ReturnType<typeof authorStore>>;

/** The lesson, only if it exists, belongs to the user, and is on the Slides step with a written plan. */
async function slidesLesson(id: string): Promise<{ row: LessonRow & { plan: Plan }; store: Db } | { error: string }> {
  const store = await authorStore();
  const row = store.lesson(id);
  if (!row) return { error: "That lesson wasn't found." };
  if (!row.plan) return { error: "Write the outline and approve it first." };
  const blocked = whyNotEditable(store, row, "slides");
  if (blocked) return { error: blocked };
  return { row: row as LessonRow & { plan: Plan }, store };
}

const cleanSections = (raw: unknown, title: string): Section[] | null => {
  if (JSON.stringify(raw ?? null).length > MAX_CHARS) return null;
  const plan = normalizePlan({ title, sections: raw }, title);
  return plan && plan.sections.length >= 2 ? plan.sections : null;
};

/** Autosave while the user edits slides. */
export async function saveSlides(lessonId: string, sections: unknown, revision: number): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const clean = cleanSections(sections, found.row.title);
  if (!clean) return { error: `Keep between 2 and ${MAX_SLIDES} slides.` };
  const saved = found.store.savePlan(found.row.id, { plan: { ...found.row.plan, sections: clean } }, revision);
  return saved === null ? { error: changedScript } : { revision: saved };
}

/** "Ask Claude to change this": proposes a change to one slide. Nothing is applied until the user accepts. */
export async function askForChange(lessonId: string, slideIndex: number, instruction: string, selectedText: string, revision: number): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, store } = found;

  if (revision !== (row.plan_rev ?? 0)) return { error: changedScript };
  const text = String(instruction ?? "").trim().slice(0, MAX_INSTRUCTION);
  const selected = String(selectedText ?? "").trim().slice(0, 500);
  const section = row.plan.sections[slideIndex];
  if (!Number.isInteger(slideIndex) || !section) return { error: "Pick a slide first." };
  if (!text) return { error: "Describe what should change." };

  const commentId = store.add("comment",row.id,{slide_index:slideIndex,original:section,body:text,range:selected ? {selectedText:selected} : null,status:"open",patch:null});
  const drop = () => store.dropComment(row.id,commentId);

  const settings = { ...DEFAULTS, ...(row.settings ?? {}) };
  const n = row.plan.sections.length || slideCount(settings.durationSec);
  const started = Date.now();
  const activity = await startActivity(store, row.id, "slides", `Asking the AI to change slide ${slideIndex + 1}`);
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
    drop();
    const message = aiErrorMessage(e, "Couldn't get a suggestion just now. Try again in a moment.");
    await activity.fail(message);
    revalidatePath(`/lessons/${row.id}`);
    return { error: message };
  }
  if (!revised) {
    drop();
    await activity.fail("The AI's answer came back in the wrong shape.");
    revalidatePath(`/lessons/${row.id}`);
    return { error: "The AI's answer came back in the wrong shape. Try again." };
  }
  const proposal = applyRevision(section, revised);
  if (!diffSections(section, proposal).length) {
    drop();
    await activity.done(`No change needed (${seconds(started)} s · ${modelLabel})`);
    revalidatePath(`/lessons/${row.id}`);
    return { error: "Nothing needed to change. Try describing the change differently." };
  }

  if (!store.change("comment",row.id,commentId,{patch:proposal})) {
    drop();
    const error = "Couldn't save the suggestion. Try again.";
    await activity.fail(error);
    return { error };
  }
  await activity.done(`Suggestion ready in ${seconds(started)} s · ${modelLabel}. Accept or dismiss it.`);
  revalidatePath(`/lessons/${row.id}`);
  return { comments: await fetchComments(store, row.id) };
}

/** Accept or dismiss a proposed change. Accepting saves the old slides as a version first, so it can be undone. */
export async function resolveChange(lessonId: string, commentId: string, accept: boolean, revision: number): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, store } = found;

  const comment = store.entry("comment",row.id,String(commentId));
  if (!comment || comment.status !== "open") return { error: "That suggestion was already handled." };

  if (!accept) {
    if (!store.change("comment",row.id,comment.id,{status:"dismissed"})) return { error: "Couldn’t dismiss the suggestion. Try again." };
    await logDone(store, row.id, "slides", `Dismissed a suggestion for slide ${comment.slide_index + 1}`);
    revalidatePath(`/lessons/${row.id}`);
    return { comments: await fetchComments(store, row.id) };
  }

  const current = row.plan.sections[comment.slide_index];
  if (!current || !comment.patch) return { error: "That slide no longer exists." };

  if (!currentSuggestion(comment, row.plan.sections)) {
    return { error: "This suggestion was made for different text. Dismiss it and ask again." };
  }
  const sections = [...row.plan.sections];
  sections[comment.slide_index] = applyRevision(current, normalizeSection(comment.patch));
  const saved = store.savePlan(row.id, { plan: { ...row.plan, sections } }, revision, {
    label: `Before: ${comment.body.slice(0, 50)}`, sections: row.plan.sections, comment: comment.id,
  });
  if (saved === null) return { error: changedScript };
  await logDone(store, row.id, "slides", `Applied a suggestion to slide ${comment.slide_index + 1}`, "The earlier version is saved in Version history.");
  revalidatePath(`/lessons/${row.id}`);
  return { sections, revision: saved, comments: await fetchComments(store, row.id), versions: await fetchVersions(store, row.id) };
}

/** Go back to an earlier version. The current slides are saved as a version first. */
export async function restoreVersion(lessonId: string, versionId: string, revision: number): Promise<SlidesResult> {
  const found = await slidesLesson(String(lessonId));
  if ("error" in found) return found;
  const { row, store } = found;

  const version = store.entry("version",row.id,String(versionId));
  const restored = cleanSections(version?.snapshot.sections,row.title);
  if (!restored) return { error: "That version couldn't be restored." };

  const saved = store.savePlan(row.id, { plan: { ...row.plan, sections: restored } }, revision, {
    label: "Before restoring an earlier version", sections: row.plan.sections,
  });
  if (saved === null) return { error: changedScript };
  await logDone(store, row.id, "slides", "Restored an earlier version", "Your previous slides are saved in Version history.");
  revalidatePath(`/lessons/${row.id}`);
  return { sections: restored, revision: saved, versions: await fetchVersions(store, row.id) };
}

/** "Approve slides": moves on to the Video step. */
export async function approveSlides(_prev: FormState, fd: FormData): Promise<FormState> {
  const found = await slidesLesson(String(fd.get("lessonId") ?? ""));
  if ("error" in found) return found;
  const { row, store } = found;

  const raw = String(fd.get("sections") ?? "");
  let sections: Section[] | null = null;
  if (raw && raw.length <= MAX_CHARS) {
    try { sections = cleanSections(JSON.parse(raw), row.title); } catch { return { error: "Couldn't read your slides." }; }
  }
  if (!sections) return { error: "Couldn't read all your slides. Check the length and try again." };
  const problems = approvalProblems({ ...row.plan, sections });
  if (problems.length) return { error: problems.join(" ") };

  const saved = store.savePlan(row.id, {
    stage: advanceStage(row.stage, "video"), plan: { ...row.plan, sections },
  }, submittedRevision(fd), { label: "Approved slides", sections, dismiss: true });
  if (saved === null) return { error: changedScript };
  await logDone(store, row.id, "slides", "Slides approved", `${sections.length} slides`);
  revalidatePath(`/lessons/${row.id}`);
  return null;
}

/**
 * Choose the slide template a lesson uses (null = the built-in look). Applies to the slides, the thumbnails and the video.
 * Only the person's own templates are allowed: the lookup runs as them, so another person's template id finds nothing.
 */
export async function setLessonTemplate(lessonId: string, templateId: string | null): Promise<{ error?: string }> {
  const store = await authorStore();
  const lesson = store.lesson(String(lessonId));
  if (!lesson) return { error: "That lesson wasn't found." };
  const blocked = whyNotEditable(store, { id: lesson.id, stage: lesson.stage }, "slides");
  if (blocked) return { error: blocked };

  const settings = { ...(lesson.settings ?? {}) };
  if (templateId === null) delete settings.templateId;
  else {
    if (!isTemplateId(templateId)) return { error: "That template wasn't found." };
    const t = store.template(templateId);
    if (!t) return { error: "That template wasn't found." };
    settings.templateId = templateId;
  }
  if (!store.updateLesson(lesson.id,{ settings })) {
    return { error: "Couldn't change the template. Try again." };
  }
  await logDone(store, lesson.id, "slides", templateId === null ? "Switched to the built-in template" : "Changed the slide template");
  revalidatePath(`/lessons/${lesson.id}`);
  return {};
}

"use server";

import { revalidatePath } from "next/cache";
import { logDone } from "@/lib/events";
import { whyNotEditable } from "@/lib/lesson-guard";
import { advanceStage, canDeleteVideo } from "@/lib/lesson-steps";
import { isUuid } from "@/lib/ids";
import { utcDayStart } from "@/lib/usage";
import { VOICES } from "@/lib/voices";
import { authorStore } from "@/lib/sqlite/server";
import { DEFAULTS } from "@/lib/timing";

/** Saves the voice and captions choice on the Video step. Returns an error message, or null on success. */
export async function saveVideoSettings(lessonId: string, voice: string, captions: boolean): Promise<{ error?: string }> {
  if (!VOICES.some((v) => v.id === voice)) return { error: "Pick one of the listed voices." };

  const store = await authorStore();
  const row = store.lesson(String(lessonId));
  if (!row) return { error: "That lesson wasn't found." };
  const blocked = whyNotEditable(store, row, "video");
  if (blocked) return { error: blocked };

  if (!store.updateLesson(row.id,{ settings: { ...DEFAULTS, ...(row.settings ?? {}), voice, captions: !!captions } })) {
    return { error: "Couldn't save that choice. Try again." };
  }
  return {};
}

// ---------- queueing, approving and re-making ----------

type FormState = { error?: string } | null;

export async function makeVideo(_prev: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId") ?? "");
  const store = await authorStore();
  const error = store.queue(lessonId,utcDayStart(Date.now()));
  if (error) return {error};
  await logDone(store, lessonId, "video", "Video requested", "Waiting for the video maker to pick it up.");
  revalidatePath(`/lessons/${lessonId}`);
  return null;
}

// ---------- choosing, removing and deleting videos ----------

/**
 * "Approve this one": the chosen video becomes the lesson's approved video, and the lesson counts as published.
 * Choosing a different one later simply swaps it. Every video is kept either way.
 */
export async function approveVideoById(_prev: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId") ?? ""), videoId = String(fd.get("videoId") ?? "");
  if (!isUuid(lessonId) || !isUuid(videoId)) return { error: "That video wasn't found." };
  const store = await authorStore();
  const lesson = store.lesson(lessonId);
  if (!lesson) return { error: "That lesson wasn't found." };
  const video = store.entry("video",lessonId,videoId);
  if (!video) return { error: "That video wasn't found." };

  if (!store.updateLesson(lessonId,{ final_video_id: videoId, stage: advanceStage(lesson.stage, "published") })) {
    return { error: "Couldn't save that. Try again." };
  }
  await logDone(store, lessonId, "review", "Video approved");
  revalidatePath(`/lessons/${lessonId}`);
  return null;
}

/** "Remove approval": the lesson has no approved video until one is chosen again. No video is deleted. */
export async function clearApproval(_prev: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId") ?? "");
  if (!isUuid(lessonId)) return { error: "That lesson wasn't found." };
  const store = await authorStore();
  const videoId = String(fd.get("videoId") ?? "");
  if (!isUuid(videoId) || !store.clearApproval(lessonId, videoId)) {
    return { error: "The selection changed. Refresh before removing approval." };
  }
  await logDone(store, lessonId, "review", "Removed the approval");
  revalidatePath(`/lessons/${lessonId}`);
  return null;
}

/** Deletes one video and its file. The approved video can't be deleted (approve another, or remove the approval, first). */
export async function deleteVideo(_prev: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId") ?? ""), videoId = String(fd.get("videoId") ?? "");
  if (!isUuid(lessonId) || !isUuid(videoId)) return { error: "That video wasn't found." };
  const store = await authorStore();
  const lesson = store.lesson(lessonId);
  if (!lesson) return { error: "That lesson wasn't found." };
  const allowed = canDeleteVideo(videoId, lesson.final_video_id);
  if (!allowed.ok) return { error: allowed.reason };
  if (!store.deleteVideo(lessonId,videoId)) return {error:"Couldn't delete this video. Refresh and try again."};
  await logDone(store, lessonId, "review", "Deleted a video");
  revalidatePath(`/lessons/${lessonId}`);
  return null;
}

import { connection } from "next/server";
import { authorStore } from "@/lib/sqlite/server";
import type { Lesson } from "@/lib/data";
import { toLesson, type LessonRow } from "@/lib/lesson-view";
import { fetchActivity } from "@/lib/events";
import { describeLesson, type Activity, type NowView, type StepView } from "@/lib/lesson-steps";
import { fetchComments, fetchVersions } from "@/lib/slides-data";
import { fetchLatestVideo, fetchVideoJob, fetchVideos, fetchVideoSummaries, type LessonVideo, type VideoSummary } from "@/lib/video-data";


export async function listLessons(): Promise<LessonRow[]> {
  await connection(); // per-user data: never prerender
  const store = await authorStore();
  return store.lessons();
}

/** The user's lessons, shaped for the cards and lists. The clock is read here, not inside a page component. */
export async function loadLessons(): Promise<Lesson[]> {
  const rows = await listLessons();
  const now = Date.now();
  return rows.map((r) => toLesson(r, now));
}

export async function getLessonRow(id: string): Promise<LessonRow | null> {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null; // not a lesson id: avoids a pointless database error
  const store = await authorStore();
  return store.lesson(id);
}

/** Comments and version history for the Slides step. */
export async function loadSlideExtras(lessonId: string) {
  await connection();
  const store = await authorStore();
  const [comments, versions] = await Promise.all([fetchComments(store, lessonId), fetchVersions(store, lessonId)]);
  return { comments, versions };
}

/** One lesson: the raw row (for editing steps) and the display shape (for cards and tabs). */
export async function loadLesson(id: string): Promise<{ row: LessonRow; lesson: Lesson } | null> {
  const row = await getLessonRow(id);
  return row ? { row, lesson: toLesson(row, Date.now()) } : null;
}

export type LessonStatusView = {
  steps: StepView[];
  now: NowView;
  running: boolean;
  activities: Activity[];
  logAvailable: boolean;
  moreActivity?: boolean;
  videoRunning?: boolean;
  nowMs: number;
};

/** Everything the status panel shows: the step list, what is happening now, and the activity log. */
export async function loadLessonStatus(row: LessonRow): Promise<LessonStatusView> {
  await connection();
  const store = await authorStore();
  const [{ rows, available, more }, job] = await Promise.all([fetchActivity(store, row.id), fetchVideoJob(store, row.id)]);
  const nowMs = Date.now();
  const idea = row.idea ?? {};
  const view = describeLesson({
    stage: row.stage, hasProposals: (idea.proposals?.length ?? 0) > 0, hasPlan: !!row.plan, activities: rows, nowMs, job,
    approved: row.final_video_id === undefined ? undefined : row.final_video_id !== null,
  });
  const expired = view.now.step === "video" && view.now.kind === "stalled";
  return { ...view, videoRunning: !expired && (job?.state === "working" || job?.state === "queued"), activities: rows, logAvailable: available, moreActivity: more, nowMs };
}

/** A cheap list of a lesson's videos (for counts and out-of-date notes). */
export async function loadVideoSummaries(lessonId: string): Promise<VideoSummary[]> {
  await connection();
  return fetchVideoSummaries(await authorStore(), lessonId);
}

/** Every video made for a lesson, newest first. */
export async function loadVideos(lessonId: string, title: string): Promise<LessonVideo[]> {
  await connection();
  return fetchVideos(await authorStore(), lessonId, title);
}

export async function loadLatestVideo(lessonId: string, title: string): Promise<LessonVideo | null> {
  await connection();
  return fetchLatestVideo(await authorStore(), lessonId, title);
}

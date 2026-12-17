import type { Studio } from "@/lib/sqlite/database";
import type { VideoJob } from "@/lib/lesson-steps";

export async function fetchVideoJob(store: Studio, lessonId: string): Promise<VideoJob | null> {
  return store.entries("job", lessonId, 1)[0] ?? null;
}

export type LessonVideo = {
  id: string;
  url: string; // to watch
  downloadUrl: string; // to save as a file
  seconds: number | null;
  voice: string | null;
  chapters?: { start: number; voice: string }[] | null;
  speed?: string | null;
  target?: number | null;
  music?: boolean | null;
  captions: boolean | null;
  created_at: string;
  /** The version of the script and slides this video was made from. */
  plan_rev: number | null;
};

/** A safe file name from a lesson title: letters, numbers and dashes only. */
export const videoFileName = (title: string) =>
  (title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "lesson") + ".mp4";

export const VIDEO_SUMMARY_LIMIT = 50;
export type VideoSummary = Omit<LessonVideo, "url" | "downloadUrl">;

export async function fetchVideoSummaries(store: Studio, lessonId: string, limit = VIDEO_SUMMARY_LIMIT): Promise<VideoSummary[]> {
  return store
    .entries("video", lessonId, limit)
    .map(({ id, created_at, plan_rev, seconds, voice, captions, chapters, music, target, speed }) => ({ id, created_at, plan_rev, seconds, voice, captions, chapters, music, target, speed }));
}

export async function fetchVideos(store: Studio, lessonId: string, title: string, limit = -1): Promise<LessonVideo[]> {
  return (await fetchVideoSummaries(store, lessonId, limit)).map((video) => {
    const url = `/api/video/${lessonId}/${video.id}`;
    return { ...video, url, downloadUrl: url + "?download=" + videoFileName(title) };
  });
}

export async function fetchLatestVideo(store: Studio, lessonId: string, title: string) {
  return (await fetchVideos(store, lessonId, title, 1))[0] ?? null;
}

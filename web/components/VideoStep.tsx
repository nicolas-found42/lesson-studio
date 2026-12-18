import type { VideoSummary } from "@/lib/video-data";
import Link from "next/link";
import Slide from "@/components/slide/Slide";
import VideoSettings from "@/components/VideoSettings";
import type { LessonRow } from "@/lib/lesson-view";
import { DEFAULTS, fmt, lengths } from "@/lib/timing";
import type { Theme } from "@/lib/theme";
import { renderVoice } from "@/lib/voices";

/**
 * Step 4: choose the voice and captions (saved as you pick), then queue the video. This page is for making a video; the
 * videos already made live on the Review step. While one is being made, `busy` turns the button off and the live
 * progress is in the panel at the top of the page.
 */
export default function VideoStep({
  row, busy, theme, latest, videoCount, staleCount, reviewHref, slidesHref,
}: { row: LessonRow; latest?: VideoSummary; busy: boolean; theme?: Theme; videoCount: number; staleCount: number; reviewHref: string; slidesHref: string }) {
  const settings = { ...DEFAULTS, ...(row.settings ?? {}) };
  const sections = row.plan?.sections ?? [];
  const len = lengths(sections, settings.speed);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Step 4 · Video</p>
        <h2 className="text-2xl font-extrabold">{videoCount > 0 ? "Edit and make another video" : "Choose the voice for your video"}</h2>
        <p className="text-muted">
          The video will have {sections.length} slides, about {fmt(len.auto)} long. You can close this page while Studio makes your video.
        </p>
      </div>

      {videoCount > 0 && (
        <p role="status" className="rounded-2xl bg-[#f1f3f7] px-4 py-3 text-sm text-ink/80">
          <strong>You&apos;ve made {videoCount} video{videoCount === 1 ? "" : "s"}.</strong>{" "}
          {staleCount > 0 ? `${staleCount === videoCount ? "All were" : `${staleCount} ${staleCount === 1 ? "was" : "were"}`} made from earlier slides. ` : ""}
          A new video doesn&apos;t replace them. <Link href={reviewHref} className="font-semibold text-blue hover:underline">Watch and approve your videos</Link>
        </p>
      )}

      <VideoSettings slidesHref={slidesHref} lessonId={row.id} speed={settings.speed} music={settings.music ?? true}
        revision={row.plan_rev ?? 0} sections={sections.map(({ heading, narration, speaker, recording }) => ({ heading, narration, speaker, recording }))}
        previous={latest && latest.plan_rev === row.plan_rev ? { id: latest.id, chapters: latest.chapters } : undefined}
        hasVideos={videoCount > 0} voice={renderVoice(settings.voice).id} captions={settings.captions} busy={busy} />

      <section className="grid gap-3" aria-label="Your slides">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold">The slides in this video</h3>
          <Link href={slidesHref} className="text-sm font-semibold text-blue hover:underline">Edit the slides</Link>
        </div>
        <ol className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {sections.map((s, i) => (
            <li key={i} className="grid gap-1">
              <div className="overflow-hidden rounded-lg border border-line">
                <Slide content={s} page={i + 1} theme={theme} />
              </div>
              <span className="text-xs font-semibold text-muted">{i + 1}. {s.heading}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

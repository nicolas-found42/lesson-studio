import { ShareDraft } from "./DraftReview";
import { authorReviews } from "@/lib/sqlite/server";
import Link from "next/link";
import { CheckCircle2, Plus } from "lucide-react";
import VideoCardActions from "@/components/VideoCardActions";
import VideoDetails, { type VideoFacts } from "@/components/VideoDetails";
import VideoPlayer from "@/components/VideoPlayer";
import { isStale } from "@/lib/lesson-steps";
import type { LessonVideo } from "@/lib/video-data";

const badge = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold";

/**
 * Step 5: every video made for the lesson, newest first. Watch them, then approve the one you want. Nothing is lost by
 * making another: all videos stay here until you delete them.
 */
export default async function VideoLibrary({
  lessonId, videos, approvedId, planRev, facts, rendering, makeHref,
}: { lessonId: string; videos: LessonVideo[]; approvedId: string | null; planRev: number | null | undefined; facts: VideoFacts; rendering: boolean; makeHref: string }) {
  const reviews = await authorReviews();
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Step 5 · Review</p>
          <h2 className="text-2xl font-extrabold">Your videos</h2>
          <p className="max-w-xl text-muted">Watch each one, then approve the one you want. Every video is kept until you delete it, so you can make another any time.</p>
        </div>
        <Link href={makeHref} className="inline-flex items-center gap-2 rounded-2xl border border-line px-5 py-3 text-sm font-bold transition hover:bg-blue-soft">
          <Plus size={18} aria-hidden /> Edit or make another video
        </Link>
      </div>

      {rendering && (
        <p role="note" className="rounded-2xl bg-blue-soft px-4 py-3 text-sm">A new video is being made. It will appear here when it is ready.</p>
      )}

      {videos.length === 0 ? (
        <div className="grid gap-3 rounded-3xl border border-dashed border-line p-8 text-center">
          <p className="font-bold">No videos yet</p>
          <p className="text-sm text-muted">Make your first one on the Video step. When it&apos;s ready it shows up here.</p>
          <div><Link href={makeHref} className="inline-flex rounded-2xl bg-blue px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-deep">Go to the Video step</Link></div>
        </div>
      ) : (
        <ol className="grid gap-5" aria-label="Videos">
          {videos.map((v, i) => {
            const approved = v.id === approvedId;
            const reviewer = reviews.reviewer(v.id);
            const stale = isStale(v.plan_rev, planRev);
            const n = videos.length - i; // numbered in the order they were made
            return (
              <li key={v.id} className={`grid gap-4 rounded-3xl border p-4 sm:p-5 ${approved ? "border-[#9fd9b9] bg-[#e3f5ec]/40" : "border-line"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold">Video {n}</h3>
                  {i === 0 && <span className={`${badge} bg-blue-soft text-blue`}>Latest</span>}
                  {approved && <span className={`${badge} bg-[#187348] text-white`}><CheckCircle2 size={14} aria-hidden /> Approved</span>}
                  {stale && <span className={`${badge} bg-[#fff2d6] text-[#8e5b00]`}>Made from earlier slides</span>}
                </div>
                {stale && <p className="text-sm text-muted">The script or slides changed after this video was made. It still plays, downloads and can be approved.</p>}
                {!approved && <ShareDraft id={v.id} reviewer={reviewer} />}
                <VideoPlayer video={v} />
                <VideoDetails video={v} facts={facts} />
                <VideoCardActions approvedId={approvedId} shared={reviewer?.review} lessonId={lessonId} videoId={v.id} approved={approved} downloadUrl={v.downloadUrl} />
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

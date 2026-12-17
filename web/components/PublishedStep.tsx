import Link from "next/link";
import VideoDetails, { type VideoFacts } from "@/components/VideoDetails";
import VideoPlayer from "@/components/VideoPlayer";
import type { LessonVideo } from "@/lib/video-data";

/** Step 6: the approved video, ready to download. Choosing a different one happens on the Review step. */
export default function PublishedStep({ video, facts, reviewHref, lessonId, current }: { lessonId: string; current: boolean; video: LessonVideo | null; facts: VideoFacts; reviewHref: string }) {
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Step 6 · Published</p>
        <h2 className="text-2xl font-extrabold">{video ? "Your approved video" : "No video approved yet"}</h2>
        <p className="max-w-xl text-muted">
          {video
            ? "It's stored privately in your account, and only you can open it. Download it to share it, or choose a different video on the Review step."
            : "Pick the video you like best on the Review step and approve it. It will appear here."}
        </p>
      </div>
      {video ? (
        <>
          <VideoPlayer video={video} />
          <VideoDetails video={video} facts={facts} />
          <div><Link href={reviewHref} className="inline-flex rounded-2xl border border-line px-5 py-3 text-sm font-bold transition hover:bg-blue-soft">Choose a different video</Link></div>
        </>
      ) : (
        <div className="grid gap-3 rounded-3xl border border-dashed border-line p-8 text-center">
          <div><Link href={reviewHref} className="inline-flex rounded-2xl bg-blue px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-deep">Go to Review</Link></div>
        </div>
      )}
      <p className="rounded-2xl bg-[#f1f3f7] px-4 py-3 text-sm text-ink/80">
        <a className="font-bold text-blue underline" href={`/export/${lessonId}`}>Export slides and how-to guide</a>
        {video && current && <> · <a className="font-bold text-blue underline" href={`/api/handout/${lessonId}?video=${video.id}`}>Download lesson package</a>
          <span className="mt-2 block">The ZIP includes the approved MP4, guide and a file manifest for handoff. Studio won’t upload it to Skill Swap.</span>
        </>}
        {video && !current && <span className="mt-2 block">Approve a video of the current slides to download a matching package.</span>}
      </p>
    </div>
  );
}

import { notFound } from "next/navigation";
import LessonStatus from "@/components/LessonStatus";
import { describeLesson, type Activity, type VideoJob } from "@/lib/lesson-steps";
import type { StepKey } from "@/lib/data";

// Development only: every state of the lesson status panel, with sample data and a fixed clock.
const NOW = Date.parse("2026-11-25T12:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const act = (p: Partial<Activity>): Activity => ({
  id: Math.random().toString(36).slice(2), step: "outline", label: "Writing the outline and script", state: "done", message: null, created_at: ago(60), finished_at: ago(48), ...p,
});
const job = (p: Partial<VideoJob>): VideoJob => ({ state: "queued", message: null, progress: 0, created_at: ago(5), updated_at: null, ...p });

const done: Activity[] = [
  act({ step: "outline", label: "Writing the outline and script", message: "5 slides, 212 words, in 12 s · gemini · gemini-3.5-flash-lite", created_at: ago(900), finished_at: ago(888) }),
  act({ step: "idea", label: "Idea approved", message: "How to give feedback that lands", created_at: ago(1200), finished_at: ago(1200) }),
  act({ step: "idea", label: "Asking the AI for three lesson ideas", message: "3 ideas in 6 s · gemini · gemini-3.5-flash-lite", created_at: ago(1300), finished_at: ago(1294) }),
];
const approved = [act({ step: "slides", label: "Slides approved", message: "5 slides", created_at: ago(300), finished_at: ago(300) }), ...done];

type Sample = { title: string; stage: StepKey; hasProposals: boolean; hasPlan: boolean; activities: Activity[]; job?: VideoJob };
const SAMPLES: Sample[] = [
  { title: "Idea step: your turn", stage: "idea", hasProposals: true, hasPlan: false, activities: done.slice(2) },
  { title: "Outline step: the AI is writing it right now", stage: "outline", hasProposals: true, hasPlan: false, activities: [act({ state: "working", created_at: ago(14), finished_at: null }), ...done] },
  { title: "Outline step: last attempt failed", stage: "outline", hasProposals: true, hasPlan: false, activities: [act({ state: "error", message: "The AI is busy right now. Try again in a minute." }), ...done] },
  { title: "Outline step: it never reported back", stage: "outline", hasProposals: true, hasPlan: false, activities: [act({ state: "working", created_at: ago(420), finished_at: null }), ...done] },
  { title: "Slides step: your turn, with a log", stage: "slides", hasProposals: true, hasPlan: true, activities: done },
  { title: "Video step: your turn (nothing queued)", stage: "video", hasProposals: true, hasPlan: true, activities: approved },
  { title: "Video step: just queued", stage: "video", hasProposals: true, hasPlan: true, activities: approved, job: job({ created_at: ago(6) }) },
  { title: "Video step: queued, but the video maker isn't running", stage: "video", hasProposals: true, hasPlan: true, activities: approved, job: job({ created_at: ago(75) }) },
  { title: "Video step: the video maker is working", stage: "video", hasProposals: true, hasPlan: true, activities: approved, job: job({ state: "working", message: "Drawing the video: 38 of 95 seconds", progress: 0.46, created_at: ago(140), updated_at: ago(2) }) },
  { title: "Video step: the video maker went quiet", stage: "video", hasProposals: true, hasPlan: true, activities: approved, job: job({ state: "working", message: "Drawing the video: 38 of 95 seconds", progress: 0.46, created_at: ago(900), updated_at: ago(200) }) },
  { title: "Video step: the last attempt failed", stage: "video", hasProposals: true, hasPlan: true, activities: approved, job: job({ state: "error", message: "Local narration failed. Wait a few minutes and try again.", created_at: ago(300), updated_at: ago(200) }) },
  { title: "Review step: your turn", stage: "review", hasProposals: true, hasPlan: true, activities: [act({ step: "video", label: "Making the video", message: "Video ready: 95.6 s, 10.4 MB, voice af_heart, made in 118 s", created_at: ago(200), finished_at: ago(82) }), ...approved] },
  { title: "Published: finished", stage: "published", hasProposals: true, hasPlan: true, activities: [act({ step: "review", label: "Video approved", created_at: ago(30), finished_at: ago(30) }), ...approved] },
];

export default function StatusPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="relative z-10 mx-auto grid w-full max-w-5xl gap-8 px-3 py-6 sm:px-6">
      <h1 className="text-2xl font-extrabold text-white">Lesson status panel: every state (sample data)</h1>
      {SAMPLES.map((s) => {
        const view = describeLesson({ ...s, nowMs: NOW });
        return (
          <section key={s.title} className="grid gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white/90">{s.title}</h2>
            <div className="rounded-[28px] bg-white/95 p-4 sm:p-6">
              <LessonStatus previewLabel={s.title} {...view} activities={s.activities} logAvailable nowMs={NOW} />
            </div>
          </section>
        );
      })}
    </main>
  );
}

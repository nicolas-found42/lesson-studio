import { notFound } from "next/navigation";
import SlidesEditor from "@/components/SlidesEditor";
import type { Plan } from "@/lib/ai/prompts";

// Development only: the real slide editor with a sample lesson and no database, so editing can be tried without signing in.
// Saving fails here (there is no lesson behind it), which is expected: the editor shows "Couldn't save".
const PLAN: Plan = {
  title: "Feedback that lands",
  objective: "Give feedback people act on.",
  approved: true,
  sections: [
    { design: "cover", heading: "Feedback that lands", subtitle: "A 90-second lesson for new team leads.", points: ["A 90-second lesson for new team leads."], narration: "Most feedback never changes anything. Here is how to fix that.", extras: [{ id: "i-ab12", type: "image", x: 560, y: 150, w: 340, h: 191.3, src: "/samples/sample-lesson.jpg", alt: "Sample picture" }] },
    {
      design: "cards", heading: "Why feedback gets ignored", subtitle: "Three common reasons", points: [],
      cards: [
        { title: "Too vague", body: "Be more proactive gives them nothing to act on.", items: [] },
        { title: "Too late", body: "Weeks later it feels like a verdict, not help.", items: [] },
        { title: "Too long", body: "Ten points means none of them stick.", items: [] },
      ],
      narration: "Feedback gets ignored for three reasons. It is too vague, too late, or too long.",
    },
    {
      design: "checklists", heading: "Check before you speak", subtitle: "Two quick checks", points: [],
      cards: [
        { title: "Content", body: "", items: ["One clear point", "A recent example", "Facts checked"] },
        { title: "Tone", body: "", items: ["Direct but kind", "No sarcasm", "Ready to listen"] },
      ],
      note: "If you would not say it face to face, rewrite it.",
      narration: "Run two checks before you speak: the content, and your tone.", shot: { capture: "The feedback form with the tone field open", point: "the Tone dropdown" },
    },
    { design: "bullets", heading: "Recap", points: ["Lead with the outcome", "Name one behaviour", "Agree the next step"], narration: "To recap, lead with the outcome, name one behaviour, and agree the next step." },
  ],
};

export default function SlidesEditorPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="relative z-10 mx-auto w-full max-w-5xl px-3 py-6 sm:px-6">
      <div className="rounded-[28px] bg-white/95 p-4 sm:p-8">
        <SlidesEditor revision={0} lessonId="00000000-0000-0000-0000-000000000000" plan={PLAN} durationSec={90} speed="normal" comments={[]} versions={[]} />
      </div>
    </main>
  );
}

import { fmt, SPEEDS, type SpeedId } from "@/lib/timing";
import type { LessonVideo } from "@/lib/video-data";
import { voiceName } from "@/lib/voices";

/** What the lesson was set to when its video was made, shown next to the video so the choices are never hidden. */
export type VideoFacts = { chosenSeconds: number; speed: SpeedId; slides: number; template: string };

/** A short list of the facts about one video: its real length against the length you chose, the voice, captions, pace and look. */
export default function VideoDetails({ video, facts }: { video: LessonVideo; facts: VideoFacts }) {
  const made = new Date(video.created_at).toLocaleString("en", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const pace = SPEEDS.find((s) => s.id === (video.speed ?? facts.speed))?.label ?? facts.speed;
  const speakers = [...new Set(video.chapters?.map(c => voiceName(c.voice)))];
  const rows: [string, string][] = [
    ["Video length", video.seconds != null ? fmt(video.seconds) : "Unknown"],
    ["Length you chose", fmt(video.target ?? facts.chosenSeconds)],
    ["Voice", speakers.join(", ") || (video.voice ? voiceName(video.voice) : "Unknown")],
    ["Music", video.music == null ? "Unknown" : video.music ? "On" : "Off"],
    ["Captions", video.captions == null ? "Unknown" : video.captions ? "On" : "Off"],
    ["Pace", pace],
    ["Slides", String(video.chapters?.length ?? facts.slides)],
    ["Template", facts.template],
    ["Made", made],
  ];
  return (
    <dl aria-label="Video details" className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl border border-line p-4 text-sm sm:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-0.5">
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">{k}</dt>
          <dd className="font-semibold [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

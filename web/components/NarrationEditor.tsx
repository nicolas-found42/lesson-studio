"use client";

import { useRef, useState, useTransition } from "react";
import { saveNarration } from "@/app/(app)/lessons/video-actions";
import { useUnsavedWarning } from "./useAutosave";
import { fmt, slideTimecodes, type SpeedId } from "@/lib/timing";
import { VOICES, voiceName } from "@/lib/voices";
import type { Recording } from "@/lib/slide-voice";
import type { NarrationEdit } from "@/lib/narration-edit";
import type { VideoSummary } from "@/lib/video-data";

export type EditProps = {
  revision: number;
  sections: (NarrationEdit & { heading: string; recording?: Recording })[];
  previous?: Pick<VideoSummary, "id" | "chapters">;
  hasVideos: boolean;
};

type Props = EditProps & {
  lessonId: string;
  busy: boolean;
  voice: string;
  speed: SpeedId;
  onDirty: (dirty: boolean) => void;
};

export default function NarrationEditor({ lessonId, sections, previous, revision, busy, voice, speed, onDirty }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [selected, select] = useState(0);
  const [draft, setDraft] = useState(sections);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const chapters = previous?.chapters?.length === sections.length ? previous.chapters : null;
  const times = chapters ?? slideTimecodes(sections, speed);
  const slide = draft[selected];
  const changed = (s: NarrationEdit, i: number) => s.narration !== sections[i].narration || s.speaker !== sections[i].speaker;
  const count = draft.filter(changed).length;
  useUnsavedWarning(count > 0);
  const update = (next: typeof draft) => {
    setError(null);
    setDraft(next);
    onDirty(next.some(changed));
  };
  const patch = (fields: Partial<NarrationEdit>) => update(draft.map((s, i) => i === selected ? { ...s, ...fields } : s));
  const save = () => start(async () => {
    const result = await saveNarration(lessonId, revision, draft.map(({ narration, speaker }) => ({ narration, speaker })));
    if (result.error) setError(result.error);
    else onDirty(false);
  });

  if (!slide) return null;
  return (
    <section className="grid min-w-0 gap-4 rounded-3xl border border-line p-4 sm:p-5" aria-label="Narration editor">
      <div>
        <h3 className="font-bold">Edit part of the video</h3>
        <p className="text-sm text-muted">
          {chapters ? "Play the last render or select a slide to jump to it." : "Select a slide in the current script. Times are estimates."}
          {" "}Save your changes, then make a new video to hear them.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {draft.map((s, i) => (
          <button type="button" key={i} aria-pressed={selected === i} title={s.heading}
            className={`min-w-20 flex-1 rounded-xl border px-2 py-2 text-sm font-semibold tabular-nums transition ${selected === i ? "border-blue bg-blue-soft text-blue" : "border-line hover:border-blue"}`}
            onClick={() => {
              select(i);
              if (video.current && chapters) {
                video.current.pause();
                video.current.currentTime = chapters[i].start + 0.3;
              }
            }}>
            Slide {i + 1}{changed(s, i) && " *"} <span className="block text-xs font-normal">{fmt(times[i].start)}</span>
          </button>
        ))}
      </div>
      <div className={previous ? "grid min-w-0 items-start gap-5 md:grid-cols-2" : ""}>
        {previous && <video ref={video} className="aspect-video w-full rounded-xl bg-black" controls playsInline
          aria-label="Previous video" src={`/api/video/${lessonId}/${previous.id}#t=0.6`}
          onTimeUpdate={e => {
            if (!chapters) return;
            const time = e.currentTarget.currentTime;
            select(Math.max(0, chapters.findLastIndex(c => c.start <= time)));
          }} />}
        <fieldset disabled={saving || busy} className="grid min-w-0 gap-3 text-sm" onFocus={() => video.current?.pause()}>
          <legend className="mb-2 font-bold [overflow-wrap:anywhere]">{selected + 1}. {slide.heading}</legend>
          <label className="grid gap-1">Narration
            <textarea rows={4} className="w-full rounded-xl border border-line p-3" value={slide.narration} maxLength={5000}
              onChange={e => patch({ narration: e.target.value })} />
          </label>
          {slide.recording ? (
            <p>This slide uses your recording. Editing the text changes the captions only. Replace or remove the recording in Slides to change the audio.</p>
          ) : <label className="grid gap-1">Voice for this slide
            <select className="w-full rounded-xl border border-line p-2" value={slide.speaker ?? ""}
              onChange={e => patch({ speaker: e.target.value || undefined })}>
              <option value="">Default ({voiceName(voice)})</option>
              {VOICES.map(v => <option key={v.id} value={v.id}>{v.name} · {v.note}</option>)}
            </select>
          </label>}
          {draft.some(s => s.speaker) && <button className="text-left font-semibold text-blue"
            onClick={() => update(draft.map(s => ({ ...s, speaker: undefined })))}>Reset slide voice selections</button>}
        </fieldset>
      </div>
      {count > 0 && <div className="flex flex-wrap items-center gap-4 text-sm font-bold">
        <button type="button" disabled={busy || saving} className="rounded-xl bg-blue px-4 py-3 text-white disabled:opacity-50" onClick={save}>
          {saving ? "Saving…" : "Save narration"}
        </button>
        <button type="button" disabled={saving} onClick={() => update(sections)}>Discard changes</button>
        <span className="font-normal text-muted">{count} changed</span>
      </div>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}

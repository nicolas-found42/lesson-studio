"use client";

import MakeVideoButton from "@/components/MakeVideoButton";
import { useRef, useState, useTransition } from "react";
import { saveVideoSettings } from "@/app/(app)/lessons/video-actions";
import NarrationEditor, { type EditProps } from "./NarrationEditor";
import { SPEEDS, type SpeedId } from "@/lib/timing";
import Link from "next/link";
import { narratorSummary } from "@/lib/slide-voice";
import { VOICES, voiceName } from "@/lib/voices";

/** Voice and captions for the video. Saved as soon as they change. */
export default function VideoSettings({ slidesHref, lessonId, voice: v0, captions: c0, busy, music: m0, speed: s0, ...editor }: EditProps & { slidesHref: string; music: boolean; speed: SpeedId; lessonId: string; voice: string; captions: boolean; busy: boolean }) {
  const [voice, setVoice] = useState(v0);
  const [captions, setCaptions] = useState(c0);
  const [music, setMusic] = useState(m0);
  const [speed, setSpeed] = useState(s0);
  // A refresh in another tab must not replace an unsaved draft or its revision.
  const [editing, setEditing] = useState<EditProps | null>(null);
  const displayed = editing ?? editor;
  const ownVoice = narratorSummary(displayed.sections,
    displayed.sections.some(s => !s.recording && s.speaker) ? "the voices selected for each slide" : voiceName(voice));
  const [status, setStatus] = useState("saved");
  const [saving, start] = useTransition();
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState<string>();
  const [previewError, setPreviewError] = useState(false);

  const preview = async (id: string) => {
    const audio = player.current;
    if (!audio) return;
    audio.pause();
    setPreviewError(false);
    if (playing === id) {
      setPlaying(undefined);
      return;
    }
    setPlaying(id);
    audio.src = `/voices/${id}.mp3`;
    try {
      await audio.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPlaying(undefined);
      setPreviewError(true);
    }
  };

  const save = (nextVoice: string, nextCaptions: boolean, nextMusic = music, nextSpeed = speed) => {
    setMusic(nextMusic);
    setSpeed(nextSpeed);
    setVoice(nextVoice);
    setCaptions(nextCaptions);
    setStatus("saving");
    start(async () => {
      const res = await saveVideoSettings(lessonId, nextVoice, nextCaptions, nextMusic, nextSpeed);
      if (res.error) {
        setMusic(music);
        setSpeed(speed);
        setVoice(voice);
        setCaptions(captions);
      }
      setStatus(res.error ?? "saved");
    });
  };

  return (
    <div className="grid gap-5">
      <MakeVideoButton revision={editor.revision} lessonId={lessonId} busy={busy} saved={!saving && !editing} />
      {ownVoice && (
        <p role="status" className="rounded-2xl bg-blue-soft px-4 py-3 text-sm">
          <strong>Your own voice.</strong> {ownVoice} <Link href={slidesHref} className="font-semibold text-blue hover:underline">Change recordings</Link>
        </p>
      )}
      {displayed.hasVideos && <NarrationEditor key={displayed.revision} {...displayed} lessonId={lessonId} busy={busy || saving}
        voice={voice} speed={speed} onDirty={dirty => setEditing(dirty ? displayed : null)} />}
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Default voice</legend>
        <span className="text-sm text-muted">Listen to a sample without making a video. Studio uses this voice unless a slide has its own recording or voice selection.</span>
        <audio ref={player} onEnded={() => setPlaying(undefined)} />
        {previewError && <p role="alert">Couldn’t play this sample. Try again.</p>}
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
          {VOICES.map((x) => (
            <div key={x.id} className={`flex items-center gap-2 rounded-2xl border pr-3 transition ${voice === x.id ? "border-blue bg-blue-soft" : "border-line hover:border-blue/50"}`}>
              <label className="flex flex-1 cursor-pointer items-center gap-3 p-3">
                <input type="radio" name="voice" value={x.id} disabled={busy || saving} checked={voice === x.id} onChange={() => save(x.id, captions)} className="accent-blue" />
                <span className="grid leading-tight">
                  <strong className="text-sm">{x.name}</strong>
                  <span className="text-xs text-muted">{x.note}</span>
                </span>
              </label>
              <button type="button" onClick={() => preview(x.id)} aria-label={`${playing === x.id ? "Stop" : "Play"} ${x.name} sample`}
                className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-blue hover:border-blue">
                {playing === x.id ? "Stop" : "Play"}
              </button>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={busy || saving} className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Sound</legend>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label>Pace <select className="rounded-xl border border-line p-2" value={speed}
            onChange={e => save(voice, captions, music, e.target.value as SpeedId)}>
            {SPEEDS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={music}
            onChange={e => save(voice, captions, e.target.checked)} /> Background music</label>
        </div>
      </fieldset>
      <fieldset disabled={busy || saving} className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Captions</legend>
        <div role="group" aria-label="Captions" className="flex gap-2">
          {([[true, "On screen"], [false, "Off"]] as const).map(([on, label]) => (
            <button
              key={label} type="button" aria-pressed={captions === on} onClick={() => save(voice, on)}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${captions === on ? "border-blue bg-blue text-white" : "border-line bg-white hover:bg-blue-soft"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted">Word-by-word subtitles at the bottom, timed to the voice.</span>
      </fieldset>

      <p role="status" className={`text-sm ${status !== "saved" && status !== "saving" ? "font-semibold text-[#b0281f]" : "text-muted"}`}>
        {editing ? "Save or discard your narration edits before rendering." : status === "saving" ? "Saving…" : status === "saved" ? "Your choices are saved." : status}
      </p>

    </div>
  );
}

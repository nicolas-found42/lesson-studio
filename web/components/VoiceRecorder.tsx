"use client";

import { Mic, Square, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MAX_VOICE_BYTES, MAX_VOICE_SECONDS, pickRecordingType, type Recording } from "@/lib/slide-voice";

const btn = "inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-50";
const primary = "inline-flex items-center gap-1.5 rounded-xl bg-blue px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const small = "text-xs font-normal text-muted";

const noSubscription = () => () => {};
const browserCanRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

const seconds = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

/** Length of an audio file, read by decoding it (a recording made in the browser doesn't carry its length). 0 if it can't be read. */
async function lengthOf(blob: Blob): Promise<number> {
  try {
    const ctx = new AudioContext();
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    void ctx.close();
    return buffer.duration;
  } catch {
    return 0;
  }
}

async function upload(blob: Blob, lessonId: string): Promise<{ src?: string; error?: string }> {
  const body = new FormData();
  body.set("file", blob, "voice");
  body.set("lessonId", lessonId);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/slide-voice", { method: "POST", body });
    const out = (await res.json().catch(() => null)) as { src?: string; error?: string } | null;
    if ((res.status === 401 || res.status === 503) && attempt === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; } // a sign-in check can hiccup; try once more
    if (res.ok && out?.src) return { src: out.src };
    return { error: out?.error ?? "Couldn't save the recording. Try again." };
  }
}

/**
 * Record your own voiceover for one slide, instead of the AI voice. Nothing is saved until you press "Use this recording", so
 * you can listen first and record again as often as you like. A saved recording can be played, replaced or removed.
 */
export default function VoiceRecorder({ lessonId, recording, disabled, onChange }: {
  lessonId: string; recording?: Recording; disabled: boolean; onChange: (r: Recording | undefined) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "recording" | "review" | "saving">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [draft, setDraft] = useState<{ blob: Blob; url: string; length: number } | null>(null);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(0);
  const picker = useRef<HTMLInputElement>(null);

  const stopTimer = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  const release = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => () => { stopTimer(); release(); if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url); }, [draft]);

  // Whether this browser can record is only known in the browser, never on the server that builds the page first. Reading it
  // with useSyncExternalStore gives "no" on the server and the real answer in the browser, without a mismatch.
  const canRecord = useSyncExternalStore(noSubscription, browserCanRecord, () => false);

  function review(blob: Blob, length: number) {
    setDraft({ blob, url: URL.createObjectURL(blob), length });
    setPhase("review");
  }

  async function start() {
    setError("");
    const type = pickRecordingType((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return setError("This browser can't record here. Use Chrome, or upload an audio file instead.");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError("The microphone is blocked. Allow it for this site (the icon next to the address), then try again. Or upload an audio file instead.");
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream.current, { mimeType: type });
    recorder.current = rec;
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stopTimer(); release();
      const length = (Date.now() - started.current) / 1000;
      const blob = new Blob(chunks, { type });
      if (blob.size > MAX_VOICE_BYTES) { setPhase("idle"); return setError("That take is too long. Record this slide in a shorter take."); }
      review(blob, length);
    };
    started.current = Date.now();
    setElapsed(0);
    rec.start();
    setPhase("recording");
    timer.current = setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setElapsed(s);
      if (s >= MAX_VOICE_SECONDS && rec.state === "recording") rec.stop();
    }, 200);
  }

  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > MAX_VOICE_BYTES) return setError("That file is too large. Use a shorter recording.");
    review(file, await lengthOf(file));
  }

  async function use() {
    if (!draft) return;
    setPhase("saving"); setError("");
    const out = await upload(draft.blob, lessonId);
    if (!out.src) { setPhase("review"); return setError(out.error ?? "Couldn't save the recording."); }
    onChange({ src: out.src, seconds: Math.min(MAX_VOICE_SECONDS, draft.length) });
    setDraft(null); setPhase("idle");
  }

  const discard = () => { setDraft(null); setPhase("idle"); };

  return (
    <div className="grid gap-2 rounded-2xl border border-line bg-white p-3" aria-label="Your own voice for this slide">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">Your own voice</span>
        <span className={small}>{recording ? "Used instead of the AI voice" : "Optional. Without it, the AI voice reads this slide."}</span>
      </div>

      {phase === "recording" && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#b42318]"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#d92d20]" aria-hidden />Recording {seconds(elapsed)}</span>
          <button type="button" className={primary} onClick={stop}><Square size={13} aria-hidden /> Stop</button>
        </div>
      )}

      {(phase === "review" || phase === "saving") && draft && (
        <div className="grid gap-2">
          <audio controls src={draft.url} className="w-full" />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primary} disabled={phase === "saving"} onClick={use}>{phase === "saving" ? "Saving…" : "Use this recording"}</button>
            <button type="button" className={btn} disabled={phase === "saving" || !canRecord} onClick={() => { discard(); void start(); }}><Mic size={13} aria-hidden /> Record again</button>
            <button type="button" className={btn} disabled={phase === "saving"} onClick={discard}>Cancel</button>
          </div>
        </div>
      )}

      {phase === "idle" && (
        <>
          {recording && (
            <div className="grid gap-2">
              <audio controls src={recording.src} className="w-full" />
              <span className={small}>{recording.seconds ? `${seconds(recording.seconds)} · ` : ""}Read the voiceover text as written, so the captions and the slide animations line up.</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={recording ? btn : primary} disabled={disabled || !canRecord} title={canRecord ? undefined : "This browser can't record. Upload a file instead."} onClick={start}>
              <Mic size={13} aria-hidden /> {recording ? "Record again" : "Record"}
            </button>
            <button type="button" className={btn} disabled={disabled} onClick={() => picker.current?.click()}><Upload size={13} aria-hidden /> {recording ? "Replace with a file" : "Upload a file"}</button>
            {recording && <button type="button" className={btn} disabled={disabled} onClick={() => onChange(undefined)}><Trash2 size={13} aria-hidden /> Use the AI voice</button>}
            <input ref={picker} type="file" accept="audio/*" className="sr-only" tabIndex={-1} onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </>
      )}

      {error && <p role="alert" className="text-xs font-semibold text-[#b42318]">{error}</p>}
    </div>
  );
}

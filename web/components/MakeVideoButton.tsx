"use client";

import { useActionState } from "react";
import { makeVideo } from "@/app/(app)/lessons/video-actions";
import SubmitButton from "@/components/SubmitButton";

type FormState = { error?: string } | null;

/** Queues the video. The page then shows the video maker's live progress at the top. */
export default function MakeVideoButton({ lessonId, revision, busy, saved }: { lessonId: string; revision: number; busy: boolean; saved: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(makeVideo, null);
  return (
    <form action={action} className="grid gap-3 rounded-3xl border border-line bg-blue-soft/50 p-5">
      <input type="hidden" name="lessonId" value={lessonId} />
      <input type="hidden" name="revision" value={revision} />
      <div>
        <SubmitButton pending={pending} pendingText="Queuing…" disabled={busy || !saved}>Make the video</SubmitButton>
      </div>
      {state?.error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{state.error}</p>}
      <p className="text-sm text-ink/80">
        {busy
          ? "A video is already being made. Watch its progress in the panel at the top of the page."
          : "Check progress above. Find the finished video in Review."}
      </p>
    </form>
  );
}

"use client";

import { useActionState, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { createLesson, type FormState } from "@/app/(app)/lessons/actions";
import ReferencesField from "@/components/ReferencesField";
import { freeLine, TOPIC_IDEAS } from "@/lib/onboarding";

/**
 * The big blue card at the top of the home page for someone with no lessons: one question, one box, one arrow.
 * The pills fill the box with a full sentence to edit; references are tucked away until wanted.
 */
export default function StartCard({ videosPerDay }: { videosPerDay: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createLesson, null);
  const [reading, setReading] = useState(false);
  const [prompt, setPrompt] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  return (
    <form action={action} data-tour="start" className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-3xl bg-blue p-5 text-white sm:p-6" aria-label="Start a lesson">
      <label htmlFor="start-prompt" className="text-xl font-extrabold sm:text-2xl">What&apos;s your lesson about?</label>

      <div className="flex items-end gap-2 rounded-2xl bg-white p-2 pl-4 text-ink">
        <textarea
          id="start-prompt" ref={box} name="prompt" rows={2} required maxLength={2000} disabled={pending}
          value={prompt} onChange={(e) => setPrompt(e.target.value)}
          placeholder="How to give feedback that lands"
          className="min-h-12 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base outline-none placeholder:text-muted"
        />
        <button
          type="submit" disabled={pending || reading || !prompt.trim()} aria-label={pending ? "Writing lesson ideas" : "Suggest lesson ideas"}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-blue text-white transition hover:bg-blue-deep disabled:opacity-50"
        >
          {pending ? <span aria-hidden className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ArrowRight size={22} aria-hidden />}
        </button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Topic ideas">
        {TOPIC_IDEAS.map((t) => (
          <button
            key={t.label} type="button" disabled={pending}
            onClick={() => { setPrompt(t.text); box.current?.focus(); }}
            className="rounded-full bg-blue-deep px-3.5 py-1.5 text-sm font-medium transition hover:bg-ink disabled:opacity-60"
          >
            {t.label}
          </button>
        ))}
      </div>

      <details className="text-sm text-white">
        <summary className="w-fit cursor-pointer font-medium underline-offset-2 hover:underline">Add references</summary>
        <div className="mt-3"><ReferencesField onBusy={setReading} tone="blue" disabled={pending} /></div>
      </details>

      {pending && <p role="status" className="text-sm">Coming up with ideas…</p>}
      {state?.error && <p role="alert" className="rounded-2xl bg-white px-4 py-3 text-sm text-[#b0281f]">{state.error}</p>}
      <p className="text-xs text-white">{freeLine(videosPerDay)}</p>
    </form>
  );
}

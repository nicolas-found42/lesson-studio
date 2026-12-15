"use client";

import { useActionState, useRef, useState } from "react";
import { createLesson, type FormState } from "@/app/(app)/lessons/actions";
import ReferencesField from "@/components/ReferencesField";
import { useReportLessonWork } from "./LessonWork";
import SubmitButton from "@/components/SubmitButton";
import { TOPIC_IDEAS } from "@/lib/onboarding";

const box = "rounded-2xl border border-line bg-white p-4 font-normal outline-none focus:border-blue";

/**
 * The topic box. On its own page it also has a sources box; on the home page (`compact`) sources are tucked away so the
 * first thing a new person sees is one box and one button.
 */
export default function NewLessonForm({ compact = false, submitLabel = "Suggest ideas" }: { compact?: boolean; submitLabel?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createLesson, null);
  useReportLessonWork(pending, "idea", "Writing lesson ideas");
  const [reading, setReading] = useState(false);
  const [prompt, setPrompt] = useState("");
  const promptBox = useRef<HTMLTextAreaElement>(null);

  const sources = (
    <div className="grid gap-2 text-sm font-semibold">
      <span>References <span className="font-normal text-muted">(optional)</span></span>
      <ReferencesField onBusy={setReading} disabled={pending} />
    </div>
  );

  return (
    <form action={action} className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <label className="grid gap-2 text-sm font-semibold">
        {compact ? <span className="sr-only">What do you want to teach?</span> : "Your idea"}
        <textarea
          ref={promptBox} name="prompt" rows={compact ? 3 : 4} required maxLength={2000} disabled={pending} value={prompt} onChange={(e) => setPrompt(e.target.value)}
          placeholder="Example: How new team leads can give feedback that actually lands" className={box}
        />
      </label>

      <div className="grid gap-2" role="group" aria-label="Topic ideas">
        <p className="text-sm font-semibold">Stuck? <span className="font-normal text-muted">Tap one and change it.</span></p>
        <div className="flex flex-wrap gap-2">
          {TOPIC_IDEAS.map((t) => (
            <button
              key={t.label} type="button" disabled={pending}
              onClick={() => { setPrompt(t.text); promptBox.current?.focus(); }}
              className="rounded-full border border-line bg-white px-3.5 py-2 text-left text-sm transition hover:bg-blue-soft disabled:opacity-60"
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {compact ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-blue">Add references (optional)</summary>
          <div className="mt-3">{sources}</div>
        </details>
      ) : sources}

      {state?.error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{state.error}</p>}

      <div>
        <SubmitButton disabled={reading} pending={pending} pendingText="Thinking up ideas…">{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}

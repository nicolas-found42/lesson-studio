"use client";

import { SaveStatus, useAutosave } from "./useAutosave";
import { useReportLessonWork } from "./LessonWork";

import { useActionState, useRef, useState } from "react";
import { approveOutline, savePlan, writeOutline, type FormState } from "@/app/(app)/lessons/actions";
import LengthPace from "@/components/LengthPace";
import SubmitButton from "@/components/SubmitButton";
import SlideFields, { input, label, small } from "@/components/SlideFields";
import type { Plan, Section } from "@/lib/ai/prompts";
import { REORDER_PREFIX } from "@/lib/screens";
import { meterState, withSection } from "@/lib/outline";
import { fmt, MAX_SLIDES, slideTimecodes, tc, words, type SpeedId } from "@/lib/timing";

const errBox = (s: FormState) => (s?.error ? <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{s.error}</p> : null);

export default function OutlineEditor({
  lessonId, plan, durationSec: d0, speed: s0, ahead = false,
}: { lessonId: string; plan: Plan; durationSec: number; speed: SpeedId; /** The lesson is already past this step: no approval needed, the Continue link below the editor is the way forward. */ ahead?: boolean }) {
  const [draft, setDraft] = useState<Plan>(plan);
  // A stable id per slide, so removing one slide doesn't hand its text fields to the next slide.
  const [ids, setIds] = useState<number[]>(() => plan.sections.map((_, i) => i));
  const nextId = useRef(plan.sections.length);
  const [durationSec, setDuration] = useState(d0);
  const [speed, setSpeed] = useState<SpeedId>(s0);
  const save = useAutosave(lessonId, draft, savePlan);
  const [rewriteState, rewrite, rewriting] = useActionState<FormState, FormData>(writeOutline, null);
  const [askState, ask, asking] = useActionState<FormState, FormData>(writeOutline, null);
  const [keepState, keepMine, keeping] = useActionState<FormState, FormData>(writeOutline, null);
  const [approveState, approve, approving] = useActionState<FormState, FormData>(approveOutline, null);
  useReportLessonWork(rewriting || asking || keeping, "outline", "Rewriting the outline and script");
  const busy = rewriting || asking || approving || keeping;
  const reordered = draft.assumptions?.find((a) => a.startsWith(REORDER_PREFIX));
  const guesses = (draft.assumptions ?? []).filter((a) => a !== reordered);

  const st = { durationSec: d0, speed: s0 }; // the length this outline was written for
  const meter = meterState(draft.sections, st);
  const codes = slideTimecodes(draft.sections, st.speed);
  const patch = (i: number, p: Partial<Section>) => setDraft((d) => withSection(d, i, p));
  // Fields every button sends: the lesson, the editor's current text, and the length and pace to write for.
  // `pending` = use the length controls as they are now (only "rewrite to fit" does); otherwise the saved length.
  const hidden = (note?: string, settings = true, pending = false) => (
    <>
      <input type="hidden" name="lessonId" value={lessonId} />
      <input type="hidden" name="draft" value={save.json} />
      {settings && <><input type="hidden" name="durationSec" value={pending ? durationSec : d0} /><input type="hidden" name="speed" value={pending ? speed : s0} /></>}
      {note && <input type="hidden" name="note" value={note} />}
    </>
  );

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Step 2 · Outline &amp; script</p>
        <h2 className="text-2xl font-extrabold">Edit the outline</h2>
        <p className="text-muted">Each block is one slide. Change anything. Edits save as you type.</p>
        <p className="text-sm text-muted">
          {fmt(d0)} · {s0} pace ·{" "}
          <SaveStatus {...save} />
        </p>
      </div>

      {reordered && (
        <form
          action={keepMine}
          onSubmit={(e) => { if (ahead && !window.confirm("Writing again replaces the words on your slides and any styling you added to them. Your videos are not changed. Continue?")) e.preventDefault(); }}
          className="grid gap-2 rounded-2xl bg-blue-soft p-4 text-sm"
        >
          {hidden()}
          <input type="hidden" name="keepOrder" value="1" />
          <strong>Your screenshots are in a different order</strong>
          <span>{reordered.replace(/^I reordered your screenshots: /, "Reordered: ")}</span>
          {errBox(keepState)}
          <div><SubmitButton variant="ghost" pending={keeping} pendingText="Writing again…" disabled={busy || save.dirty}>Use my order instead</SubmitButton></div>
        </form>
      )}

      {guesses.length > 0 && (
        <div className="grid gap-1 rounded-2xl bg-[#fff2d6] p-4 text-sm text-[#8e5b00]">
          <strong>Check these before you approve</strong>
          <span>The AI guessed these, or said something your sources don&apos;t back. If any are wrong, change the script.</span>
          <ul className="m-0 list-disc pl-5">{guesses.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}

      <label className={label}>
        Lesson title
        <input className={input} value={draft.title} disabled={busy} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
      </label>

      <div className="grid gap-2 rounded-2xl bg-blue-soft p-4" aria-live="polite">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <span>Video length <strong className="tabular-nums">{fmt(meter.autoSec)} of {fmt(meter.targetSec)}</strong></span>
          <span className="text-muted">{meter.hint}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/70" role="progressbar" aria-label="Script length compared with target" aria-valuenow={Math.round(meter.pct)} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full transition-[width] ${meter.verdict === "over" ? "bg-[#c98a12]" : "bg-blue"}`} style={{ width: `${meter.pct}%` }} />
        </div>
        <span className="text-xs tabular-nums text-muted">{meter.words} of about {meter.goalWords} words</span>
        <span className="text-xs text-muted">Includes the opening, the pauses between slides and the closing card.</span>
      </div>

      <div className="grid gap-4">
        {draft.sections.map((s, i) => (
          <SlideBlock
            key={ids[i]} index={i} section={s} disabled={busy}
            timecode={`${tc(codes[i].start)}–${tc(codes[i].end)}`}
            canRemove={draft.sections.length > 2}
            onChange={(p) => patch(i, p)}
            onRemove={() => {
              setDraft((d) => ({ ...d, sections: d.sections.filter((_, j) => j !== i) }));
              setIds((a) => a.filter((_, j) => j !== i));
            }}
          />
        ))}
        <div>
          <button
            type="button" disabled={busy || draft.sections.length >= MAX_SLIDES}
            onClick={() => {
              setDraft((d) => ({ ...d, sections: [...d.sections, { design: "bullets", heading: "New slide", points: [], narration: "" }] }));
              setIds((a) => [...a, nextId.current++]);
            }}
            className="rounded-xl border border-line px-4 py-2 text-sm font-semibold transition hover:bg-blue-soft disabled:opacity-50"
          >
            Add a slide
          </button>
          {draft.sections.length >= MAX_SLIDES && <span className={small + " ml-3"}>Lessons hold up to {MAX_SLIDES} slides.</span>}
        </div>
      </div>

      <details className="grid gap-3 rounded-2xl border border-line p-4">
        <summary className="cursor-pointer text-sm font-semibold">Change length or pace</summary>
        <form
          action={rewrite}
          onSubmit={(e) => { if (ahead && !window.confirm("Rewriting the outline replaces the words on your slides and any styling you added to them. Your videos are not changed. Continue?")) e.preventDefault(); }}
          className="mt-3 grid gap-4"
        >
          {hidden("Rewrite to fit the new length and pace. Keep the content and order.", true, true)}
          <LengthPace durationSec={durationSec} speed={speed} onDuration={setDuration} onSpeed={setSpeed} disabled={busy} />
          {errBox(rewriteState)}
          <div><SubmitButton variant="ghost" pending={rewriting} pendingText="Rewriting…" disabled={busy || save.dirty}>Rewrite the outline to fit</SubmitButton></div>
        </form>
      </details>

      <details className="grid gap-3 rounded-2xl border border-line p-4">
        <summary className="cursor-pointer text-sm font-semibold">Ask for a rewrite</summary>
        <form
          action={ask}
          onSubmit={(e) => { if (ahead && !window.confirm("Rewriting the outline replaces the words on your slides and any styling you added to them. Your videos are not changed. Continue?")) e.preventDefault(); }}
          className="mt-3 grid gap-3"
        >
          {hidden()}
          <label className={label}>
            What should change?
            <textarea name="note" rows={2} maxLength={1500} required disabled={busy} placeholder="Example: Use a real workplace example in slide 2" className={input} />
          </label>
          {errBox(askState)}
          <div><SubmitButton variant="ghost" pending={asking} pendingText="Rewriting…" disabled={busy || save.dirty}>Rewrite</SubmitButton></div>
        </form>
      </details>

      {!ahead && (
        <form action={approve} className="grid gap-3">
          {hidden(undefined, false)}
          {errBox(approveState)}
          <div className="flex justify-end">
            <SubmitButton pending={approving} pendingText="Approving…" disabled={busy || save.dirty}>Approve and build slides</SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------- one slide ----------

function SlideBlock({
  index, section: s, timecode, canRemove, disabled, onChange, onRemove,
}: { index: number; section: Section; timecode: string; canRemove: boolean; disabled: boolean; onChange: (p: Partial<Section>) => void; onRemove: () => void }) {
  return (
    <section className="grid gap-3 rounded-3xl border border-line p-4 sm:p-5" aria-label={`Slide ${index + 1}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">Slide {index + 1}</span>
        <span className="rounded-md bg-blue-soft px-2 py-0.5 text-xs tabular-nums text-muted">{timecode}</span>
        <span className="flex-1" />
        {canRemove && (
          <button type="button" disabled={disabled} onClick={onRemove} className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft disabled:opacity-50">
            Remove
          </button>
        )}
      </div>

      <label className={label}>
        Slide title
        <input className={input} value={s.heading} disabled={disabled} onChange={(e) => onChange({ heading: e.target.value })} />
      </label>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <SlideFields index={index} section={s} disabled={disabled} onChange={onChange} />
        <label className={label}>
          <span>Voiceover <span className={small}>{words(s.narration)} words</span></span>
          <textarea rows={8} className={input} value={s.narration} disabled={disabled} onChange={(e) => onChange({ narration: e.target.value })} />
        </label>
      </div>
    </section>
  );
}

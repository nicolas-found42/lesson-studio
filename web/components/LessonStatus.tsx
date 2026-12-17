"use client";

import { useLessonWork } from "./LessonWork";
import Link from "next/link";
import { useId, useState, useSyncExternalStore } from "react";
import { ArrowRight, Check, ChevronDown, CircleAlert, LoaderCircle, History } from "lucide-react";
import { olderLessonActivity } from "@/app/(app)/lessons/progress-actions";
import type { StepKey } from "@/lib/data";
import type { LessonStatusView } from "@/lib/lessons";
import type { Activity, NowKind, NowView } from "@/lib/lesson-steps";
import { activityResult, durationLabel, stepPurpose, type ProgressDetails } from "@/lib/lesson-progress";

type Props = LessonStatusView & {
  lessonId?: string;
  current?: StepKey;
  viewing?: StepKey | null;
  details?: ProgressDetails;
  previewLabel?: string;
};

const stateText: Record<NowKind, string> = {
  working: "In progress", stalled: "Check progress",
  error: "Needs attention", blocked: "Unavailable", "your-turn": "Your turn", done: "Complete",
};

const subscribeToClock = () => () => {};
const localTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" });
const utcTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });

function Time({ iso }: { iso: string }) {
  const local = useSyncExternalStore(subscribeToClock, () => true, () => false);
  return <time dateTime={iso}>{(local ? localTime : utcTime).format(new Date(iso))}</time>;
}

function ActivityEntry({ activity }: { activity: Activity }) {
  const { title, result, model } = activityResult(activity);
  const duration = durationLabel(activity);
  const state = activity.state === "error" ? "Failed" : activity.state === "done" ? "Done" : "Started";
  return <li className="grid gap-1 border-t border-line py-2.5 first:border-0">
    <p className="flex flex-wrap items-baseline gap-x-2">
      <strong>{title}</strong>
      <span className={activity.state === "error" ? "text-red-800" : "text-muted"}>{state}{duration && ` · ${duration}`}</span>
    </p>
    {result && <p>{result}</p>}
    {model && <p><span className="text-muted">Writing model</span> · {model}</p>}
    <p className="text-xs leading-5 text-muted">
      {duration ? <>Started <Time iso={activity.created_at} /> · </> : null}
      {activity.finished_at ? <>Finished <Time iso={activity.finished_at} /></> : <>Started <Time iso={activity.created_at} /></>}
    </p>
  </li>;
}

export default function LessonStatus({ steps, now: saved, activities, logAvailable, moreActivity = false,
  lessonId, current, viewing = null, details = {}, previewLabel }: Props) {
  const headingId = useId();
  const pending = useLessonWork();
  const now: NowView = pending ? { kind: "working", title: pending.title, step: pending.step, detail: "Your request is in progress. The result will appear in this step." } : saved;
  const [selected, setSelected] = useState<StepKey | null>(null);
  const [earlier, setEarlier] = useState<Activity[]>([]);
  const [endReached, setEndReached] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadNotice, setLoadNotice] = useState("");
  const all = [...new Map([...earlier, ...activities].map(a => [a.id, a])).values()];
  all.sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const latest = activities.reduce<Activity | undefined>((last, event) =>
    !last || (event.finished_at ?? event.created_at) > (last.finished_at ?? last.created_at) ? event : last, undefined);
  const position = current ?? steps.find(s => s.state === "now")?.key ?? "published";
  const index = steps.findIndex(s => s.key === position);
  const title = steps[index].label;
  const actionStep = now.step ?? position;
  const actionTitle = steps.find(s => s.key === actionStep)!.label;
  const base = lessonId ? `/lessons/${lessonId}` : null;
  const workLink = (key: StepKey) => key === (viewing ?? position) ? "#lesson-work"
    : key === position ? base + "#lesson-work" : `${base}?step=${key}#lesson-work`;
  const busy = now.kind === "working";
  const problem = now.kind === "stalled" || now.kind === "error";
  const hasOlder = (moreActivity || earlier.length > 0) && !endReached;

  async function loadEarlier() {
    const last = all.at(-1);
    if (!last || !lessonId || loading) return;
    setLoading(true); setLoadError(false);
    try {
      const page = await olderLessonActivity(lessonId, last.created_at, last.id);
      setEarlier([...all, ...page.rows]);
      setEndReached(!page.more);
      setLoadNotice(page.rows.length ? `Added ${page.rows.length} earlier records to their steps.` : "All recorded activity is shown.");
    } catch { setLoadError(true); }
    finally { setLoading(false); }
  }

  const complete = steps.filter(step => step.state === "done").length;
  const inspected = steps.find(step => step.key === selected);
  const info = selected ? details[selected] : undefined;
  const events = all.filter(event => event.step === selected);
  const toggle = (key: StepKey) => setSelected(last => last === key ? null : key);
  const panelId = headingId + "-details";
  const shortNames: Record<StepKey, string> = { idea: "Idea", outline: "Script", slides: "Slides", video: "Video", review: "Review", published: "Publish" };

  return <section aria-labelledby={previewLabel ? undefined : headingId} aria-label={previewLabel} className="progress-panel min-w-0 rounded-3xl border border-line bg-white">
    <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={headingId} className="text-xl font-extrabold tracking-tight">Lesson progress</h2>
      <span className="text-sm font-semibold tabular-nums text-muted">{complete} of {steps.length} steps complete</span>
    </header>
    <progress className="sr-only" aria-label="Completed lesson steps" max={steps.length} value={complete}>{complete} of {steps.length}</progress>
    <ol className="lesson-track" aria-label="Lesson steps">
      {steps.map((step, i) => {
        const here = step.key === position;
        const done = step.state === "done";
        const state = done ? "Complete" : here ? "Current step" : "Upcoming";
        return <li key={step.key}>
          <button type="button" className="lesson-stop" data-state={done ? "done" : here ? "current" : "future"}
            aria-current={here ? "step" : undefined}
            aria-expanded={step.key === selected} aria-controls={panelId} onClick={() => toggle(step.key)}>
            <span className="lesson-segment" aria-hidden="true">{here && !done && <i />}</span>
            <span className="lesson-stop-name"><span className="stop-symbol">{done ? <Check size={13} strokeWidth={2.6} /> : i + 1}</span>
              <span className="full-step-name">{step.label}</span><span className="short-step-name">{shortNames[step.key]}</span>
              <span className="sr-only">, step {i+1}, {state}. Show step details</span>
            </span>
          </button>
        </li>;
      })}
    </ol>
    <div className="compact-lesson-track">
      <div className="compact-segments" aria-hidden="true">
        {steps.map(step => <span key={step.key} data-state={step.state} />)}
      </div>
      <div className="compact-step-choice">
        <span className="font-bold">Step {index + 1} · {title}</span>
        <label className="relative inline-flex items-center gap-1 font-semibold text-blue">
          Explore steps <ChevronDown size={14} aria-hidden />
          <select aria-label="Explore lesson steps" value={selected ?? ""} onChange={e => setSelected(steps.find(step => step.key === e.target.value)?.key ?? null)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
            <option value="">Close step details</option>
            {steps.map((step, i) => <option key={step.key} value={step.key}>{i+1} · {step.label}</option>)}
          </select>
        </label>
      </div>
    </div>
    <div className="progress-action" data-problem={problem}>
      <div className="min-w-0 flex-1">
        <div role="status" aria-atomic="true" className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="text-lg font-bold leading-snug">{now.title}</h3>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
            {busy && <LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden />}
            {problem && <CircleAlert size={14} aria-hidden />}{stateText[now.kind]}
          </span>
        </div>
        <p className="mt-1 max-w-[68ch] text-sm leading-relaxed">{now.detail}</p>
        {now.progress !== undefined && <div className="mt-2 flex items-center gap-3">
          <progress aria-label="Video progress" max={100} value={Math.round(100 * now.progress)} className="h-2 w-full accent-blue"/>
          <span className="text-xs font-bold tabular-nums">{Math.round(100 * now.progress)}%</span>
        </div>}
        {viewing && <p className="mt-2 text-sm">You are viewing <strong>{steps.find(s => s.key === viewing)?.label}</strong>. Your lesson is at <strong>{title}</strong>.</p>}
      </div>
      {base && !busy && now.kind !== "blocked" && <Link href={workLink(actionStep)} className="progress-go">
        Go to {actionTitle} <ArrowRight size={16} aria-hidden />
      </Link>}
    </div>
    <button type="button" className="progress-history" aria-expanded={Boolean(selected)} aria-controls={panelId}
      onClick={() => setSelected(selected ? null : latest?.step ?? position)}>
      <History size={16} aria-hidden /><span className="min-w-0 flex-1 text-start">
        <span className="font-bold">Step details</span>{" "}{latest && <span className="ms-2 text-muted">Latest · {activityResult(latest).title}</span>}
      </span><ChevronDown size={16} className={selected ? "rotate-180" : ""} aria-hidden />
    </button>
    <div hidden={!inspected} id={panelId} className="progress-details">
      {inspected && <>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-bold">{inspected.label}</h3>
          {base && inspected.reachable && <Link href={workLink(inspected.key)} className="font-semibold text-blue underline">Open {inspected.label}</Link>}
        </div>
        <p className="mt-1 text-sm text-muted">{inspected.reachable && info?.summary || stepPurpose[inspected.key]}</p>
        {inspected.reachable && info && info.facts.length > 0 && <dl className="my-4 grid gap-x-5 gap-y-3 sm:grid-cols-2">
          {info.facts.map(([label, value]) => <div key={label}><dt className="text-xs font-semibold text-muted">{label}</dt><dd className="text-sm">{value}</dd></div>)}
        </dl>}
        {events.length > 0 && <div className="mt-4"><h4 className="text-sm font-bold">Recorded activity</h4>
          <ol className="text-sm">{events.map(event => <ActivityEntry key={event.id} activity={event} />)}</ol></div>}
        {!events.length && inspected.reachable && logAvailable && <p className="mt-3 text-sm text-muted">{hasOlder ? "No activity for this step in the records shown." : "No activity recorded for this step yet."}</p>}
        {lessonId && hasOlder && <div className="mt-3 text-sm"><button disabled={loading} onClick={loadEarlier} className="font-semibold text-blue underline">
          {loading ? "Loading earlier activity…" : "Load earlier lesson activity"}</button>
          {loadError && <p role="alert">Could not load earlier activity. Try again.</p>}
        </div>}
      </>}
    </div>
    {!logAvailable && <p className="px-4 pb-4 text-sm">Activity history is unavailable. You can still use the progress bar to explore each step.</p>}
    <span className="sr-only" role="status">{loadNotice}</span>
  </section>;
}

// Plain-language status for a lesson: what is happening now, what the user should do, and what is done or not built yet.
// Pure functions (no React, no database) so the wording and the rules can be tested.
import { STEPS, type StepKey } from "@/lib/data";
import { nextAction } from "@/lib/next-action";

/** Steps that exist in the app. A step not listed is shown honestly as "not built yet", never as "current". */
export const BUILT_STEPS: readonly StepKey[] = ["idea", "outline", "slides", "video", "review", "published"];
export const isBuilt = (k: StepKey, built: readonly StepKey[] = BUILT_STEPS) => built.includes(k);

export const ACTIVITY_PAGE_SIZE = 40;
/** How long a writing request can be silent before the user should check it. */
export const STALE_AFTER_SEC = 180;
export const QUEUE_PATIENCE_SEC = 300;
export const JOB_SILENT_SEC = 1200;

export type Activity = {
  id: string;
  step: StepKey;
  label: string;
  state: "working" | "done" | "error";
  message: string | null;
  created_at: string;
  finished_at: string | null;
};

/** The video job for a lesson, as the video maker reports it. */
export type VideoJob = {
  state: "queued" | "working" | "done" | "error";
  message: string | null;
  progress: number | null; // 0 to 1
  created_at: string;
  updated_at: string | null;
};

export type StepState = "done" | "now" | "todo" | "soon";
/** `reachable`: the lesson has got this far, so the step can be opened (and edited) any time. Steps ahead of the lesson are locked. */
export type StepView = { key: StepKey; label: string; state: StepState; status: string; reachable: boolean };
export type NowKind = "working" | "your-turn" | "stalled" | "error" | "blocked" | "done";
export type NowView = { step?: StepKey; kind: NowKind; title: string; detail: string; progress?: number };

/** "12 seconds", "1 minute", "3 minutes". */
export function fmtAge(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.floor(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

const secondsSince = (iso: string, nowMs: number) => Math.max(0, (nowMs - new Date(iso).getTime()) / 1000);

/** The newest step that is still marked as working, and whether it has been working suspiciously long. */
export function runningActivity(acts: Activity[], nowMs: number) {
  const a = acts.filter((x) => x.state === "working").sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
  if (!a) return null;
  const ageSec = secondsSince(a.created_at, nowMs);
  return { activity: a, ageSec, stalled: ageSec > STALE_AFTER_SEC };
}

type Input = {
  stage: StepKey;
  hasProposals: boolean;
  hasPlan: boolean;
  activities: Activity[];
  nowMs: number;
  job?: VideoJob | null;
  built?: readonly StepKey[];
  /** Whether a video is approved. Undefined = unknown (older database), treated as approved once published. */
  approved?: boolean;
};

function yourTurn(stage: StepKey, hasProposals: boolean, hasPlan: boolean, approved?: boolean): NowView {
  if (stage === "published" && approved !== false) {
    return { kind: "done", title: "Published", detail: "Your video is ready to watch or download below." };
  }
  const a = nextAction(stage, { hasProposals, hasPlan, approved });
  return { kind: "your-turn", title: a.label, detail: a.hint }; // the banner already says "Your turn" above this
}

/** What the video job says, if it says anything the user needs to know right now. */
function videoJobNow(job: VideoJob, nowMs: number): NowView | null {
  if (job.state === "queued") {
    const age = secondsSince(job.created_at, nowMs);
    if (age > QUEUE_PATIENCE_SEC) return { kind: "stalled", title: "Video did not start", detail: "Check that the video maker is running, then try again from Video. Your slides are saved." };
    return { kind: "working", title: "Video queued…", detail: "Waiting for the video maker to pick it up." };
  }
  if (job.state === "working") {
    const silent = secondsSince(job.updated_at ?? job.created_at, nowMs);
    if (silent > JOB_SILENT_SEC) return { kind: "stalled", title: "Video interrupted", detail: "Go to Video to try again. Your slides are saved." };
    return { kind: "working", title: "Making the video…", detail: job.message || "Working.", progress: job.progress ?? undefined };
  }
  if (job.state === "error") {
    return { kind: "error", title: "Making the video failed", detail: `${job.message || "Something went wrong."} Go to the Video step to try again.` };
  }
  return null;
}

export function describeLesson({ stage, hasProposals, hasPlan, activities, nowMs, job, built = BUILT_STEPS, approved }: Input): { steps: StepView[]; now: NowView; running: boolean } {
  const recent = [...activities].sort((x, y) => y.created_at.localeCompare(x.created_at) || y.id.localeCompare(x.id));
  const newest = recent[0];
  // A completed retry supersedes an abandoned attempt. Both remain in the step history.
  const run = runningActivity(recent.filter((event, index) =>
    event.state === "working" && recent.findIndex(other => other.step === event.step) === index &&
    !(event.step === "video" && job?.state === "done")
  ), nowMs);
  const makingAnotherVideo = (stage === "review" || stage === "published") && (job?.state === "working" || job?.state === "queued" || (job?.state === "error" && newest?.step === "video"));
  const jobNow = (stage === "video" || makingAnotherVideo) && job ? videoJobNow(job, nowMs) : null;

  let now: NowView;
  if (jobNow) {
    now = { ...jobNow, step: "video" };
  } else if (run && !run.stalled) {
    now = { kind: "working", step: run.activity.step, title: `${run.activity.label}…`, detail: `Started ${fmtAge(run.ageSec)} ago. You can leave this page. The result will appear here when the work finishes.` };
  } else if (run && run.activity.step === stage) {
    now = { kind: "stalled", step: run.activity.step, title: `No recent update · ${run.activity.label}`, detail: `The last update was ${fmtAge(run.ageSec)} ago. Check the result before you try this step again.` };
  } else if (newest?.state === "error" && newest.step === stage && !(stage === "video" && job?.state === "done")) {
    now = { kind: "error", title: `Could not finish · ${newest.label}`, detail: newest.message || "Open this step to try again." };
  } else if (!isBuilt(stage, built)) {
    const label = STEPS.find((s) => s.key === stage)?.label ?? stage;
    now = {
      kind: "blocked",
      title: `${label} isn't available yet`,
      detail: "Your lesson is saved with its approved slides. This step hasn't been built yet, so nothing is running and nothing is wrong.",
    };
  } else {
    now = yourTurn(stage, hasProposals, hasPlan, approved);
  }

  const here = STEPS.findIndex((s) => s.key === stage);
  const finished = stage === "published" && approved !== false;
  const steps: StepView[] = STEPS.map((s, i) => {
    const reachable = i <= here || finished;
    if (i < here || finished) return { key: s.key, label: s.label, state: "done", status: "Done", reachable };
    if (!isBuilt(s.key, built)) return { key: s.key, label: s.label, state: i === here ? "now" : "soon", status: i === here ? "Not available yet" : "Not built yet", reachable };
    if (i === here) {
      const status =
        now.kind === "working" ? "Working…" : now.kind === "stalled" ? "Interrupted" : now.kind === "error" ? "Needs a retry" : "Your turn";
      return { key: s.key, label: s.label, state: "now", status, reachable };
    }
    return { key: s.key, label: s.label, state: "todo", status: "Up next", reachable };
  });

  return { steps, now, running: now.kind === "working" };
}

/** "just now", "12 seconds ago", "3 minutes ago", "2 hours ago", or a date for older entries. */
export function agoLabel(iso: string, nowMs: number): string {
  const sec = secondsSince(iso, nowMs);
  if (sec < 10) return "just now";
  if (sec < 3600) return `${fmtAge(sec)} ago`;
  if (sec < 86400) {
    const h = Math.floor(sec / 3600);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" });
}

/** How long a finished step took, e.g. "8 seconds". Empty when it hasn't finished. */
export function tookLabel(a: Pick<Activity, "created_at" | "finished_at">): string {
  if (!a.finished_at) return "";
  const sec = (new Date(a.finished_at).getTime() - new Date(a.created_at).getTime()) / 1000;
  return sec < 1 ? "" : fmtAge(sec);
}

// ---------- moving around a lesson ----------
// `stage` means the furthest step a lesson has reached. It only ever moves forward. Going back to an earlier step is just
// opening it, so nothing is lost and nothing is confusing: every step the lesson has reached can be opened and, with the
// few exceptions below, edited at any time.

export const STEP_ORDER: readonly StepKey[] = STEPS.map((s) => s.key);
const rank = (k: StepKey) => STEP_ORDER.indexOf(k);

/** Has a lesson at `stage` got as far as `step`? */
export const hasReached = (stage: StepKey, step: StepKey) => rank(step) <= rank(stage);

/** The later of the two steps. Approving an earlier step again must never drag a lesson backwards. */
export const advanceStage = (current: StepKey, to: StepKey): StepKey => (rank(to) > rank(current) ? to : current);

/** The step after this one, or null at the end. */
export const nextStep = (step: StepKey): StepKey | null => STEP_ORDER[rank(step) + 1] ?? null;

/**
 * Which step the page shows for `?step=`. Any step the lesson has reached can be opened. Returns null for the current
 * (furthest) step, an unknown name, or a step the lesson hasn't reached yet, and the page then shows the current step.
 */
export function openableStep(param: string | string[] | undefined, stage: StepKey): StepKey | null {
  const key = Array.isArray(param) ? param[0] : param;
  const step = STEP_ORDER.find((k) => k === key);
  return step && step !== stage && hasReached(stage, step) ? step : null;
}

export type Allowed = { ok: true } | { ok: false; reason: string };

/**
 * Whether the person may change a step right now, and if not, why in plain words. Steps can be edited after later work
 * exists, except: the approved idea is fixed (everything is built on it), a step the lesson hasn't reached is locked, and
 * nothing can change while a video is being made from it.
 */
export function canEditStep(stage: StepKey, step: StepKey, videoBeingMade: boolean): Allowed {
  const label = STEPS.find((s) => s.key === step)?.label ?? step;
  if (!hasReached(stage, step)) return { ok: false, reason: `Finish the earlier steps first. ${label} isn't open yet.` };
  if (step === "idea" && stage !== "idea") return { ok: false, reason: "The approved idea is fixed because everything else is built on it. Start a new lesson to try a different idea." };
  if (videoBeingMade && step !== "review" && step !== "published") return { ok: false, reason: "A video is being made right now. Your changes can wait until it finishes, so it isn't made from half-changed slides." };
  return { ok: true };
}

/**
 * Has the lesson's script or slides changed since this video was made? `planRev` counts changes to the plan. Older videos,
 * or lessons set up before the counter existed, have no number and are never called out of date (we can't know).
 */
export function isStale(videoPlanRev: number | null | undefined, lessonPlanRev: number | null | undefined): boolean {
  return typeof videoPlanRev === "number" && typeof lessonPlanRev === "number" && videoPlanRev < lessonPlanRev;
}

/** A video can be deleted unless it is the approved one (approve another first, or remove the approval). */
export function canDeleteVideo(videoId: string, approvedVideoId: string | null | undefined): Allowed {
  return videoId === approvedVideoId
    ? { ok: false, reason: "This is your approved video. Approve a different one, or remove the approval, before deleting it." }
    : { ok: true };
}

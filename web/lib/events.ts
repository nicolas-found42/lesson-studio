// The activity log: a row when something starts, updated when it finishes. The log is a convenience for the user,
// so nothing in here may ever break the action it records: every failure is caught and only written to the server log.
import type { Studio } from "@/lib/sqlite/database";
import type { StepKey } from "@/lib/data";
import { ACTIVITY_PAGE_SIZE, type Activity } from "@/lib/lesson-steps";

export type Tracker = {
  /** Mark it finished. The message is shown in the log, e.g. "5 slides in 8 seconds". */
  done(message?: string): Promise<void>;
  /** Mark it failed. The message is shown to the user, so it must be one they can read. */
  fail(message: string): Promise<void>;
};

const NOOP: Tracker = { async done() {}, async fail() {} };

/** Which AI is configured, for the log: "gemini · gemini-3.5-flash-lite". Never includes a key. */
export function aiLabel(env: Record<string, string | undefined> = process.env): string {
  const provider = env.AI_PROVIDER?.trim() || "mock";
  if (provider === "mock") return "demo AI";
  const model = provider === "anthropic" ? env.ANTHROPIC_MODEL?.trim() || "claude-haiku-5-5" : env.AI_MODEL?.trim();
  return model ? `${provider} · ${model}` : provider;
}

export const seconds = (startMs: number) => Math.max(1, Math.round((Date.now() - startMs) / 1000));

/** Record that something has started. Returns a tracker to finish it with. */
export async function startActivity(store: Studio, lessonId: string, step: StepKey, label: string): Promise<Tracker> {
  try {
    const id = store.add("event", lessonId, { step, label, state: "working", message: null, finished_at: null });
    const finish = async (state: "done" | "error", message?: string) => {
      store.change("event", lessonId, id, { state, message: message ?? null, finished_at: new Date().toISOString() });
    };
    return {
      done: (m) => finish("done", m).catch(() => {}),
      fail: (m) => finish("error", m).catch(() => {}),
    };
  } catch (e) {
    console.error(`[events] ${(e as Error).message}`);
    return NOOP;
  }
}

/** Record something that happened instantly, such as an approval. */
export async function logDone(store: Studio, lessonId: string, step: StepKey, label: string, message?: string): Promise<void> {
  try {
    const now = new Date().toISOString();
    store.add("event", lessonId, { step, label, state: "done", message: message ?? null, finished_at: now });
  } catch (e) {
    console.error(`[events] ${(e as Error).message}`);
  }
}

/** A page of activity, ordered by start time and a unique tie-breaker. An unreadable history is distinct from an empty one. */
export async function fetchActivity(
  store: Studio,
  lessonId: string,
  limit = ACTIVITY_PAGE_SIZE,
  before?: Pick<Activity, "created_at" | "id">,
): Promise<{ rows: Activity[]; available: boolean; more?: boolean }> {
  try {
    const rows = store.entries("event", lessonId, limit + 1, before);
    return { rows: rows.slice(0, limit), available: true, more: rows.length > limit };
  } catch {
    return { rows: [], available: false };
  }
}

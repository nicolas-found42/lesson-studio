// Turns a lesson row from the database into the shape the dashboard cards and tabs display.
import type { Screen } from "@/lib/screens";
import type { Lesson, StepKey } from "@/lib/data";
import type { Plan, Proposal } from "@/lib/ai/prompts";
import { DEFAULTS, slideTimecodes, words, type LessonSettings } from "@/lib/timing";
import { voiceName } from "@/lib/voices";

export type IdeaState = {
  prompt: string;
  sources: string;
  proposals: Proposal[];
  chosen: number | null;
  feedback: string;
  round: number;
  approved: boolean;
  approvedProposal?: Proposal;
  /** Real screenshots of the lesson's steps, added before the outline is written. See lib/screens.ts. */
  screens?: Screen[];
};

export type LessonRow = {
  owner_id?: string;
  id: string;
  title: string;
  stage: StepKey;
  settings: Partial<LessonSettings> | null;
  design: unknown;
  idea: Partial<IdeaState> | null;
  plan: Plan | null;
  slides: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  /** Counts changes to the script and slides (migration 0007). Absent until that is run. */
  plan_rev?: number | null;
  /** The approved video (migration 0007). */
  final_video_id?: string | null;
};

const THEMES: Lesson["theme"][] = ["blue", "ink", "mint", "sun"];
const ICONS: Lesson["icon"][] = ["people", "code", "design", "book", "chart"];

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** "just now", "5 minutes ago", "2 hours ago", "Yesterday", "3 days ago", or a date. */
export function ago(iso: string, now: number): string {
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? "" : "s"} ago`;
  if (sec < 60) return "just now";
  if (sec < 3600) return n(Math.floor(sec / 60), "minute");
  if (sec < 86400) return n(Math.floor(sec / 3600), "hour");
  if (sec < 172800) return "Yesterday";
  if (sec < 14 * 86400) return n(Math.floor(sec / 86400), "day");
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

export function toLesson(row: LessonRow, now: number): Lesson {
  const settings = { ...DEFAULTS, ...(row.settings ?? {}) };
  const sections = row.plan?.sections ?? [];
  const codes = slideTimecodes(sections, settings.speed);
  const proposal = row.idea?.approvedProposal;
  const h = hash(row.id);
  return {
    id: row.id,
    title: row.title,
    summary: row.plan?.objective || proposal?.objective || row.idea?.prompt || "",
    audience: proposal?.audience ?? "",
    stage: row.stage,
    durationSec: settings.durationSec,
    voice: voiceName(settings.voice),
    slides: sections.length,
    captions: settings.captions,
    approved: row.final_video_id === undefined ? undefined : Boolean(row.final_video_id),
    theme: THEMES[h % THEMES.length],
    icon: ICONS[(h >>> 3) % ICONS.length], // >>> keeps the number positive; >> would turn large hashes negative and find no icon
    updatedAt: ago(row.updated_at, now),
    scriptWords: sections.reduce((a, s) => a + words(s.narration), 0),
    slideTitles: sections.map((s, i) => ({ title: s.heading, sec: Math.round(codes[i].end - codes[i].start) })),
    narrations: sections.map((s) => s.narration),
  };
}

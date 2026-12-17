import { VOICES } from "./voices";

// Length and timing math, ported from Lesson Studio 2.html (lines 186-204 and 311-317).
// The constants must match Video Gen Pipeline/scripts/render_v2.py so the length meter stays accurate.

export const DURATIONS = [60, 90, 120, 180] as const;

/** Speaking rates measured from finished lessons, per pace. */
export const SPEEDS = [
  { id: "slower", label: "Slower", wpm: 142, ttsRate: 0.81 },
  { id: "normal", label: "Normal", wpm: 158, ttsRate: 0.9 },
  { id: "faster", label: "Faster", wpm: 174, ttsRate: 0.99 },
] as const;
export type SpeedId = (typeof SPEEDS)[number]["id"];

/** Fixed time in the video around the voice (seconds). */
export const PRE = 1.2; // lead-in on the first slide
export const LEAD = 0.35; // lead-in on each later slide
export const PAUSE = 0.4; // pause after each slide's voice
export const OUTRO = 3.2; // closing card

export type LessonSettings = { durationSec: number; voice: string; speed: SpeedId; captions: boolean; music?: boolean; /** The slide template this lesson uses (a templates row), or none for the built-in look. */ templateId?: string };
export const DEFAULTS: LessonSettings = { durationSec: 180, voice: VOICES[0].id, speed: "normal", captions: true };

export const MIN_SECONDS = 30;
export const MAX_SECONDS = 600;

export const overhead = (n: number) => PRE + LEAD * Math.max(0, n - 1) + PAUSE * n + OUTRO;

export const words = (t: string | null | undefined) => (String(t ?? "").trim().match(/\S+/g) ?? []).length;

export const wpm = (speed: string) => (SPEEDS.find((s) => s.id === speed) ?? SPEEDS[1]).wpm;

/** The most slides a lesson can have. */
export const MAX_SLIDES = 10;

/** Slides for a length: about one per 18 seconds, between 3 and MAX_SLIDES. */
export const slideCount = (durationSec: number) => Math.max(3, Math.min(MAX_SLIDES, Math.round(durationSec / 18)));

/** Words that fill the length, after the pauses between slides. */
export function targetWords(st: Pick<LessonSettings, "durationSec" | "speed">, n = slideCount(st.durationSec)) {
  return Math.round(((st.durationSec - overhead(n)) / 60) * wpm(st.speed));
}

export function lengths(sections: { narration: string }[], speed: string) {
  const w = sections.reduce((a, s) => a + words(s.narration), 0);
  return { words: w, auto: (w / wpm(speed)) * 60 + overhead(sections.length) };
}

/** Verdict the outline meter shows. */
export function fit(autoSec: number, targetSec: number): "over" | "short" | "ok" {
  if (autoSec > targetSec * 1.05) return "over";
  if (autoSec < targetSec * 0.9) return "short";
  return "ok";
}

export const fmt = (sec: number) => {
  sec = Math.max(0, Math.round(sec));
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
};

export const tc = (sec: number) => {
  sec = Math.max(0, Math.round(sec));
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
};

/** Start and end of each slide's voice-plus-pause, for the timecodes beside each slide. */
export function slideTimecodes(sections: { narration: string }[], speed: string) {
  const rate = wpm(speed) / 60;
  let t = 0;
  return sections.map((s) => {
    const dur = (t === 0 ? PRE : LEAD) + words(s.narration) / rate + PAUSE;
    const out = { start: t, end: t + dur };
    t += dur;
    return out;
  });
}

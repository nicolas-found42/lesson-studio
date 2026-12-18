// A person's own recording of a slide's voiceover. Stored privately with the lesson, shown
// back to them at /api/slide-voice/<person>/<lesson>/<name>, and used by the video maker instead of the AI voice for that slide.
// Pure helpers here, tested. (Pictures work the same way: see slide-images.ts.)
import { newImageName } from "@/lib/slide-images";

/** A slide's voiceover is about a minute of speech. This is the safety limit, not the normal size. */
export const MAX_VOICE_BYTES = 8 * 1024 * 1024;
export const MAX_VOICE_SECONDS = 180;
export const VOICE_TYPES = { webm: "audio/webm", ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav" } as const;
export type VoiceExt = keyof typeof VOICE_TYPES;

const UUID = /^[0-9a-f-]{36}$/;
const NAME = /^([A-Za-z0-9_-]{4,40})\.(webm|ogg|mp3|m4a|wav)$/;
export const VOICE_PATH = /^\/api\/slide-voice\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{4,40}\.(?:webm|ogg|mp3|m4a|wav)$/;

/** What kind of audio these bytes really are, judged by how the file starts (not by its name). Null if it is not audio we accept. */
export function sniffVoice(b: Uint8Array): VoiceExt | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm"; // what Chrome and Firefox record
  if (b.length >= 4 && text(0, 4) === "OggS") return "ogg";
  if (b.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WAVE") return "wav";
  if (b.length >= 12 && text(4, 8) === "ftyp") return "m4a"; // what Safari records
  if (b.length >= 3 && text(0, 3) === "ID3") return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return "mp3";
  return null;
}

export const newVoiceName = newImageName;

export const voicePath = (userId: string, lessonId: string, name: string, ext: VoiceExt) => `${userId}/${lessonId}/${name}.${ext}`;

/** The address the app serves a stored recording at (this is what a slide keeps). */
export const voiceAddress = (userId: string, lessonId: string, name: string, ext: VoiceExt) => `/api/slide-voice/${voicePath(userId, lessonId, name, ext)}`;

/** Checks the three parts of a recording's address and returns what is needed to read it, or null for anything unexpected. */
export function parseVoiceParts(user: string, lesson: string, file: string): { path: string; type: string } | null {
  const m = file.match(NAME);
  if (!UUID.test(user) || !UUID.test(lesson) || !m) return null;
  return { path: `${user}/${lesson}/${file}`, type: VOICE_TYPES[m[2] as VoiceExt] };
}

/** What a slide keeps about its recording: where it is, and how long (for showing it; the video maker measures it again). */
export type Recording = { src: string; seconds: number };

/** A recording read back from saved data, or undefined if it is missing or not valid. Anything else is dropped, so a slide can only ever point at our own storage. */
export function normalizeRecording(raw: unknown): Recording | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.src !== "string" || !VOICE_PATH.test(o.src)) return undefined;
  const seconds = typeof o.seconds === "number" && Number.isFinite(o.seconds) ? Math.max(0, Math.min(MAX_VOICE_SECONDS, Math.round(o.seconds * 10) / 10)) : 0;
  return { src: o.src, seconds };
}

/** Which audio format this browser can record, best first; null when it can't record at all. */
export function pickRecordingType(supports: (type: string) => boolean): string | null {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(supports) ?? null;
}

/** The slide numbers (1-based) that have their own recording. */
export const recordedSlides = (sections: { recording?: unknown }[]): number[] =>
  sections.flatMap((s, i) => (normalizeRecording(s.recording) ? [i + 1] : []));

/** One sentence for the video step about who reads the slides, or null when everything is the AI voice. */
export function narratorSummary(sections: { recording?: unknown }[], aiVoice: string): string | null {
  const mine = recordedSlides(sections);
  if (mine.length === 0) return null;
  if (mine.length === sections.length) return "Every slide uses your own voice, so the voice choice below isn't used.";
  const which = mine.length <= 4 ? ` (${mine.length === 1 ? "slide" : "slides"} ${mine.join(", ")})` : "";
  return `${mine.length} of ${sections.length} slides use your own voice${which}. The rest are read by ${aiVoice}.`;
}

import { NextResponse, type NextRequest } from "next/server";
import { apiStore } from "@/lib/sqlite/server";
import { MAX_VOICE_BYTES, newVoiceName, sniffVoice, voiceAddress, voicePath } from "@/lib/slide-voice";

const UUID = /^[0-9a-f-]{36}$/;

// Saves a voiceover a person recorded (or uploaded) for one of their slides. Checked here (size, and that it really is audio),
// then kept in the person's own lesson. Returns the address the slide keeps.
export async function POST(request: NextRequest) {
  const store = await apiStore();
  if (store instanceof Response) return store;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const lessonId = String(form?.get("lessonId") ?? "");
  if (!(file instanceof File) || !UUID.test(lessonId)) return NextResponse.json({ error: "That didn't upload. Try again." }, { status: 400 });
  if (file.size > MAX_VOICE_BYTES) return NextResponse.json({ error: "That recording is too long. Record this slide in a shorter take." }, { status: 413 });

  const lesson = store.lesson(lessonId);
  if (!lesson) return NextResponse.json({ error: "Couldn't find that lesson." }, { status: 404 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniffVoice(bytes);
  if (!ext) return NextResponse.json({ error: "Use a recording made here, or an audio file (MP3, M4A, WAV, OGG or WebM)." }, { status: 415 });

  const name = newVoiceName();
  try {
    store.saveRecording(lessonId, voicePath(store.owner, lessonId, name, ext), bytes);
  } catch {
    return NextResponse.json({ error: "Couldn't save the recording. Try again." }, { status: 500 });
  }
  return NextResponse.json({ src: voiceAddress(store.owner, lessonId, name, ext) });
}

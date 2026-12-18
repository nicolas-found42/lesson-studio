import { NextResponse, type NextRequest } from "next/server";
import { apiStore } from "@/lib/sqlite/server";
import { parseVoiceParts } from "@/lib/slide-voice";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ user: string; lesson: string; file: string }> }) {
  const { user, lesson, file } = await params;
  const parts = parseVoiceParts(user, lesson, file);
  if (!parts) return new NextResponse(null, { status: 404 });

  const store = await apiStore();
  if (store instanceof Response) return store;
  const data = store.recording(lesson, parts.path);
  if (!data) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(data), {
    headers: { "Content-Type": parts.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { aiErrorMessage } from "@/lib/ai/errors";
import { imageProvider, readScreen } from "@/lib/ai/provider";
import { readOwnImage } from "@/lib/slide-image-read";
import { apiStore } from "@/lib/sqlite/server";

// Reads one screenshot the person added in the "screens" box: what it shows, what to click, and where. Nothing is saved here;
// the answer goes back to the form, which keeps it with the screen until the outline is written.
export async function POST(request: NextRequest) {
  const store = await apiStore();
  if (store instanceof Response) return store;
  const body = (await request.json().catch(() => null)) as { src?: unknown; note?: unknown } | null;
  const image = readOwnImage(store, body?.src);
  if (!image) return NextResponse.json({ error: "That picture wasn't found." }, { status: 404 });
  const note = typeof body?.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";

  try {
    return NextResponse.json({ reading: await readScreen(imageProvider(), image, note || undefined) });
  } catch (e) {
    console.error(`[describe] ${(e as Error).message}`);
    return NextResponse.json({ error: aiErrorMessage(e, "Couldn't read that screen just now. You can still use it: add a note saying what happens.") }, { status: 502 });
  }
}

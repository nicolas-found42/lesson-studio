import { NextResponse, type NextRequest } from "next/server";
import { aiErrorMessage } from "@/lib/ai/errors";
import { imageProvider, readScreen } from "@/lib/ai/provider";
import { readOwnImage } from "@/lib/slide-image-read";
import { activeProfile } from "@/lib/config";
import { createClient, getSession } from "@/lib/supabase/server";

// Reads one screenshot the person added in the "screens" box: what it shows, what to click, and where. Nothing is saved here;
// the answer goes back to the form, which keeps it with the screen until the outline is written.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await getSession();
  if (!auth.user) return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 });

  if (!activeProfile(auth.profile)) return NextResponse.json({ error: "This account cannot read screenshots." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { src?: unknown; note?: unknown } | null;
  const image = await readOwnImage(supabase, auth.user.id, body?.src);
  if (!image) return NextResponse.json({ error: "That picture wasn't found." }, { status: 404 });
  const note = typeof body?.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";

  try {
    return NextResponse.json({ reading: await readScreen(imageProvider(), image, note || undefined) });
  } catch (e) {
    console.error(`[describe] ${(e as Error).message}`);
    return NextResponse.json({ error: aiErrorMessage(e, "Couldn't read that screen just now. You can still use it: add a note saying what happens.") }, { status: 502 });
  }
}

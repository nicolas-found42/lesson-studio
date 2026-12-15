import { NextResponse, type NextRequest } from "next/server";
import { aiErrorMessage } from "@/lib/ai/errors";
import { imageProvider, locateTarget } from "@/lib/ai/provider";
import { readOwnImage } from "@/lib/slide-image-read";
import { activeProfile } from "@/lib/config";
import { createClient, getSession } from "@/lib/supabase/server";

// Asks the AI where one thing is in a screenshot the person has already saved: it reads the picture from their own private
// folder, sends it to the AI once, and returns a box. The box is only a suggestion: the editor lets the person undo it, and
// nothing is saved here.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await getSession();
  if (!auth.user) return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 });

  if (!activeProfile(auth.profile)) return NextResponse.json({ error: "This account cannot read screenshots." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { src?: unknown; capture?: unknown; point?: unknown } | null;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const shot = { capture: text(body?.capture, 200), point: text(body?.point, 120) };
  if (!shot.capture && !shot.point) return NextResponse.json({ target: null });

  const image = await readOwnImage(supabase, auth.user.id, body?.src);
  if (!image) return NextResponse.json({ error: "That picture wasn't found." }, { status: 404 });

  try {
    return NextResponse.json({ target: await locateTarget(imageProvider(), shot, image) });
  } catch (e) {
    console.error(`[locate] ${(e as Error).message}`);
    return NextResponse.json({ error: aiErrorMessage(e, "Couldn't find the spot just now. You can place the arrow yourself.") }, { status: 502 });
  }
}

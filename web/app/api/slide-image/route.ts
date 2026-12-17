import { NextResponse, type NextRequest } from "next/server";
import { apiStore } from "@/lib/sqlite/server";
import { MAX_IMAGE_BYTES, imageAddress, newImageName, sniffImage, storagePath } from "@/lib/slide-images";

const UUID = /^[0-9a-f-]{36}$/;

// Saves a picture a person added to one of their slides. The browser shrinks it first; here it is checked again (size,
// and that it really is a picture), then saved to the lesson. Returns the address the slide keeps.
export async function POST(request: NextRequest) {
  const store = await apiStore();
  if (store instanceof Response) return store;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const lessonId = String(form?.get("lessonId") ?? "");
  if (!(file instanceof File) || !UUID.test(lessonId)) return NextResponse.json({ error: "That didn't upload. Try again." }, { status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "That picture is too large. Try a smaller one." }, { status: 413 });

  // The lesson must be the person's own (the database only shows them their lessons).
  const lesson = store.lesson(lessonId);
  if (!lesson) return NextResponse.json({ error: "Couldn't find that lesson." }, { status: 404 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniffImage(bytes);
  if (!ext) return NextResponse.json({ error: "Use a PNG, JPG or WebP picture." }, { status: 415 });

  const name = newImageName();
  try {
    store.saveImage(lessonId,storagePath(store.owner,lessonId,name,ext),bytes);
  } catch {
    return NextResponse.json({ error: "Couldn't save the picture. Try again." }, { status: 500 });
  }
  return NextResponse.json({ src: imageAddress(store.owner, lessonId, name, ext) });
}

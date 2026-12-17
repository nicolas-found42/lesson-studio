import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { apiStore } from "@/lib/sqlite/server";
import { Reviews } from "@/lib/sqlite/reviews";
import { database, videoPath } from "@/lib/sqlite/database";
import { videoFileName } from "@/lib/video-data";

export async function GET(request: Request, { params }: { params: Promise<{ lesson: string; id: string }> }) {
  const { lesson, id } = await params;
  const store = await apiStore();
  if (store instanceof Response) return store;
  const video = store.entry("video", lesson, id);
  const draft = video ? null : new Reviews(database(), store.owner).access(id);
  const path = video?.storage_path ?? (draft?.lesson === lesson ? draft.path : null);
  if (!path) return new Response(null, { status: 404 });
  const file = videoPath(path);
  const size = statSync(file, { throwIfNoEntry: false })?.size;
  if (!size) return new Response(null, { status: 404 });
  const headers = new Headers({ "Content-Type": "video/mp4", "Cache-Control": "private, no-store", "Accept-Ranges": "bytes" });
  if (video && new URL(request.url).searchParams.has("download")) {
    headers.set("Content-Disposition", `attachment; filename="${videoFileName(store.lesson(lesson)?.title ?? "lesson")}"`);
  }
  const range = request.headers.get("range");
  let start = 0,
    end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  headers.set("Content-Length", String(end - start + 1));
  const stream = Readable.toWeb(createReadStream(file, { start, end }));
  return new Response(stream as ReadableStream, { status: range ? 206 : 200, headers });
}

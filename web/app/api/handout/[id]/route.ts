import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { apiStore } from "@/lib/sqlite/server";
import { videoPath } from "@/lib/sqlite/database";
import { guide } from "@/lib/guide";
import { videoFileName } from "@/lib/video-data";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const store = await apiStore();
  if (store instanceof Response) return store;
  const { id } = await params;
  const row = store.lesson(id);
  if (!row?.plan) return new Response(null, { status: 404 });
  const text = guide(row.plan);
  const name = videoFileName(row.title).slice(0, -4);
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const videoId = new URL(request.url).searchParams.get("video");
  if (!videoId) {
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("Content-Disposition", `attachment; filename="${name}-guide.txt"`);
    return new Response(text, { headers });
  }

  const video = store.entry("video", id, videoId);
  if (!video || row.final_video_id !== videoId || !row.plan_rev || video.plan_rev !== row.plan_rev) {
    return new Response("Approve a render of the current script first.", { status: 409 });
  }
  // Hash and package the same open file even if the owner deletes it during download.
  const file = await open(videoPath(video.storage_path), "r").catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  try {
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(128 * 1024);
    let size = 0;
    for (;;) {
      const { bytesRead } = await file.read(buffer);
      if (!bytesRead) break;
      size += bytesRead;
      hash.update(buffer.subarray(0, bytesRead));
    }
    if (!size) {
      await file.close();
      return new Response(null, { status: 404 });
    }
    const zip = new JSZip();
    const media = file.createReadStream({ start: 0 });
    zip.file("guide.txt", text);
    zip.file("lesson.mp4", media);
    zip.file("manifest.json", JSON.stringify({
      status: "local-export", source: row.idea?.release ?? null, lessonId: id, revision: row.plan_rev, videoId,
      sha256: hash.digest("hex"), captions: video.captions, chapters: video.chapters,
    }, null, 2));
    headers.set("Content-Type", "application/zip");
    headers.set("Content-Disposition", `attachment; filename="${name}.zip"`);
    const stream = zip.generateNodeStream({ streamFiles: true }) as Readable;
    stream.once("close", () => media.destroy());
    return new Response(Readable.toWeb(stream) as ReadableStream, { headers });
  } catch (error) {
    await file.close();
    throw error;
  }
}

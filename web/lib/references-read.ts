import { readRelease } from "./skill-release";
import { MAX_ENTRY_BYTES, MAX_FILE_BYTES, referenceFromText, referencePath, referencesFromZipEntries, type Reference } from "@/lib/references";
import type { JSZipObject, JSZipStreamHelper } from "jszip";

// JSZip exposes this browser stream on file entries but only types it on the archive.
declare module "jszip" {
  interface JSZipObject {
    internalStream(type: "uint8array"): JSZipStreamHelper<Uint8Array>;
  }
}

type Result = { refs: Reference[] } | { error: string };
const tooBig = "Choose up to 200 text files, up to 200 KB each and 2 MB in total.";

export async function readReferenceFolder(files: File[]): Promise<Result> {
  const chosen = files.filter(file => referencePath(file.webkitRelativePath));
  if (chosen.length > 200 || chosen.some(f => f.size > MAX_ENTRY_BYTES) ||
    chosen.reduce((size, f) => size + f.size, 0) > MAX_FILE_BYTES) return { error: tooBig };
  try {
    const entries = await Promise.all(chosen.map(async file => ({ path: file.webkitRelativePath, text: await file.text() })));
    const refs = referencesFromZipEntries(entries);
    return refs.length ? { refs } : { error: "No skills or text files found in this folder." };
  } catch {
    return { error: "Couldn't read that folder. Try selecting individual files." };
  }
}

// Stop decompression as soon as the output exceeds the budget, even for a tiny compressed file.
function unpack(entry: JSZipObject, limit: number): Promise<Uint8Array | null> {
  return new Promise((resolve, reject) => {
    const stream = entry.internalStream("uint8array");
    const buffer = new Uint8Array(limit);
    let size = 0;
    stream.on("data", chunk => {
      if (size + chunk.length > limit) {
        stream.pause();
        resolve(null);
        return;
      }
      buffer.set(chunk, size);
      size += chunk.length;
    }).on("error", reject).on("end", () => resolve(buffer.subarray(0, size))).resume();
  });
}

/**
 * Reads one chosen file in the browser, so nothing large is uploaded: only the text we keep is sent with the lesson.
 * Returns the references found, or a plain reason it couldn't be used.
 */
export async function readReferenceFile(file: File): Promise<Result> {
  if (file.size > MAX_FILE_BYTES) return { error: `${file.name} is too large. Files can be up to 2 MB.` };
  const isZip = /\.(zip|skill)$/i.test(file.name);
  try {
    if (/\.json$/i.test(file.name)) {
      const release = readRelease(await file.text());
      return release ? { refs: [release] } : { error: "Choose a Skill Swap JSON export with a current approved release and up to 12,000 characters of instructions." };
    }
    if (!isZip) {
      const r = referenceFromText(file.name, await file.text());
      return r ? { refs: [r] } : { error: `${file.name} has no text in it.` };
    }
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries: { path: string; text: string }[] = [];
    let remaining = MAX_FILE_BYTES;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || !referencePath(entry.name)) continue;
      if (entries.length >= 200) return { error: tooBig };
      const bytes = await unpack(entry, Math.min(MAX_ENTRY_BYTES, remaining));
      if (!bytes) return { error: tooBig };
      remaining -= bytes.length;
      entries.push({ path: entry.name, text: new TextDecoder().decode(bytes) });
    }
    const refs = referencesFromZipEntries(entries);
    return refs.length ? { refs } : { error: `No skills or text files found in ${file.name}.` };
  } catch {
    return { error: `${file.name} couldn't be opened. Is it a valid ${isZip ? "zip" : "text"} file?` };
  }
}

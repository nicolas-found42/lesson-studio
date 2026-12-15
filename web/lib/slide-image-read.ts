// Server only. Reads one of the signed-in person's own saved screenshots so it can be shown to the AI.
import type { Studio } from "@/lib/sqlite/database";
import type { AIImage } from "@/lib/ai/provider";
import { MAX_IMAGE_BYTES, parseImageParts } from "@/lib/slide-images";

/**
 * The picture at an address like /api/slide-image/<user>/<lesson>/<name>.webp, as base64, or null when it isn't the person's
 * own, isn't there, or is too big.
 */
export function readOwnImage(store: Studio, src: unknown): AIImage | null {
  const m =
    typeof src === "string"
      ? src.match(/^\/api\/slide-image\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{4,40}\.(?:webp|png|jpg))$/)
      : null;
  if (!m || m[1] !== store.owner) return null;
  const parts = parseImageParts(m[1], m[2], m[3]);
  if (!parts) return null;
  const data = store.image(parts.path);
  if (!data || data.length > MAX_IMAGE_BYTES) return null;
  return { mime: parts.type, base64: data.toString("base64") };
}

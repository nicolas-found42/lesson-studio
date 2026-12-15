/** The browser shrinks pictures before sending, so this is a safety limit, not the normal size. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;
export type ImageExt = keyof typeof IMAGE_TYPES;

const UUID = /^[0-9a-f-]{36}$/;
const NAME = /^([A-Za-z0-9_-]{4,40})\.(webp|png|jpg)$/;

/** What kind of picture these bytes really are, judged by how the file starts (not by its name). Null if it is not a picture we accept. */
export function sniffImage(b: Uint8Array): ImageExt | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

/** A short random file name made of safe characters. `random` is passed in so tests are predictable. */
export function newImageName(random: () => number = Math.random): string {
  let s = "";
  while (s.length < 12) s += Math.floor(random() * 36 ** 4).toString(36).padStart(4, "0");
  return s.slice(0, 12);
}

/** SQLite image key shared with the renderer. */
export const storagePath = (userId: string, lessonId: string, name: string, ext: ImageExt) => `${userId}/${lessonId}/${name}.${ext}`;

/** The address the app serves a stored picture at (this is what a slide keeps). */
export const imageAddress = (userId: string, lessonId: string, name: string, ext: ImageExt) => `/api/slide-image/${storagePath(userId, lessonId, name, ext)}`;

/** Checks the three parts of a picture's address and returns what is needed to read it, or null for anything unexpected. */
export function parseImageParts(user: string, lesson: string, file: string): { path: string; type: string } | null {
  const m = file.match(NAME);
  if (!UUID.test(user) || !UUID.test(lesson) || !m) return null;
  return { path: `${user}/${lesson}/${file}`, type: IMAGE_TYPES[m[2] as ImageExt] };
}

// References: skills, plugin files and notes a person adds so the lesson is written from them.
// Pure functions only (no browser or server code), so the rules are easy to test.

export type Reference = {
  id: string;
  release?: import("./skill-release").Release;
  kind: "skill" | "file" | "note";
  name: string;
  /** What it is for, when the file says (a skill's description). */
  detail?: string;
  /** The text the AI will read. */
  text: string;
};

/** Most text sent with one lesson. About 6,000 words, which is plenty for the AI to read and still cheap. */
export const MAX_SOURCES = 24000;
/** Most text kept from any one reference, so a single large file can't crowd out the rest. */
export const MAX_PER_REFERENCE = 12000;
export const MAX_REFERENCES = 12;
/** Largest file we will open. Skills and notes are small; this stops a huge file freezing the page. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Largest single file read out of a zip. */
export const MAX_ENTRY_BYTES = 200 * 1024;

export const ACCEPTED_TYPES = ".md,.markdown,.txt,.zip,.skill,.json";

/** Splits a file that starts with `---` front matter into its fields and the rest. Handles quotes and folded lines. */
export function parseFrontMatter(text: string): { meta: Record<string, string>; body: string } {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = clean.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m) return { meta: {}, body: clean.trim() };
  const meta: Record<string, string> = {};
  let key = "";
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1].toLowerCase();
      meta[key] = unquote(kv[2].replace(/^[>|][+-]?$/, ""));
    } else if (key && /^\s+\S/.test(line)) {
      meta[key] = `${meta[key]} ${line.trim()}`.trim();
    }
  }
  return { meta, body: clean.slice(m[0].length).trim() };
}

const unquote = (v: string) => v.trim().replace(/^(["'])([\s\S]*)\1$/, "$2");

const stripExt = (n: string) => n.replace(/\.(md|markdown|txt|skill)$/i, "");
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

let counter = 0;
const nextId = () => `ref-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Cuts text to a limit at a line break where possible. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastBreak = cut.lastIndexOf("\n");
  return (lastBreak > max * 0.6 ? cut.slice(0, lastBreak) : cut).trimEnd();
}

/** Turns one file's text into a reference. A SKILL.md (or anything with a name and description in its header) is a skill. */
export function referenceFromText(fileName: string, rawText: string, folder = ""): Reference | null {
  const { meta, body } = parseFrontMatter(rawText);
  const text = meta.keywords ? `Keywords: ${meta.keywords}\n${body}`.trim() : body.trim();
  if (!text) return null;
  const isSkill = /^skill\.md$/i.test(baseName(fileName)) || (Boolean(meta.name) && Boolean(meta.description));
  const fallback = folder ? baseName(folder) : stripExt(baseName(fileName));
  return {
    id: nextId(),
    kind: isSkill ? "skill" : "file",
    name: (meta.name || fallback || "Untitled").slice(0, 80),
    detail: meta.description ? meta.description.slice(0, 200) : undefined,
    text,
  };
}

/** Pasted text becomes a note. Several URLs on separate lines are fine: they are kept as written. */
export function referenceFromPaste(text: string): Reference | null {
  const t = text.trim();
  if (!t) return null;
  return { id: nextId(), kind: "note", name: firstWords(t), text: t };
}

function firstWords(t: string): string {
  const line = t.split("\n").find((l) => l.trim()) ?? "";
  const clean = line.replace(/^#+\s*/, "").trim();
  return clean.length > 40 ? `${clean.slice(0, 40).trimEnd()}…` : clean || "Pasted note";
}

const manifestPath = /(^|\/)\.claude-plugin\/plugin\.json$/i;

export function referencePath(path: string): boolean {
  const clean = path.replaceAll("\\", "/");
  const parts = clean.replace(manifestPath, "").split("/");
  if (parts.some(p => p.startsWith(".") || p === "__MACOSX" || p === "node_modules")) return false;
  return manifestPath.test(clean) || /\.(md|markdown|txt)$/i.test(clean);
}

function pluginReference(text: string): Reference | null {
  try {
    const manifest = JSON.parse(text);
    if (typeof manifest?.name !== "string") return null;
    const keywords = Array.isArray(manifest.keywords) ? manifest.keywords.filter((k: unknown) => typeof k === "string") : [];
    const description = typeof manifest.description === "string" ? manifest.description : "";
    const content = [description, keywords.length ? `Keywords: ${keywords.join(", ")}` : ""].filter(Boolean).join("\n");
    if (!content) return null;
    return { id: nextId(), kind: "file", name: manifest.name.slice(0, 80), detail: "Plugin", text: content };
  } catch {
    return null;
  }
}

/** Prefer actual skills to READMEs. Only the public description and keywords from a plugin manifest are relevant. */
export function referencesFromZipEntries(entries: { path: string; text: string }[]): Reference[] {
  const usable = entries.filter(e => referencePath(e.path));
  const skills = usable.filter(e => /^skill\.md$/i.test(baseName(e.path)));
  const refs: Reference[] = [];
  for (const entry of usable) {
    if (manifestPath.test(entry.path)) {
      const plugin = pluginReference(entry.text);
      if (plugin) refs.push(plugin);
    }
  }
  for (const {path, text} of skills.length ? skills : usable) {
    if (manifestPath.test(path)) continue;
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const r = referenceFromText(path, text, skills.length ? folder : "");
    if (r) refs.push(r);
  }
  return refs;
}

export type Combined = {
  /** The text sent with the lesson. */
  text: string;
  /** How many references made it in whole or in part. */
  included: number;
  /** True when something was cut or left out. */
  trimmed: boolean;
};

/** Joins the references into one block, with a label on each so the AI knows where a passage came from. */
export function combineReferences(refs: Reference[], max = MAX_SOURCES): Combined {
  const parts: string[] = [];
  let used = 0;
  let included = 0;
  let trimmed = false;
  for (const r of refs) {
    const header = `[${r.kind === "skill" ? "Skill" : r.kind === "note" ? "Note" : "File"}: ${r.name}]${r.detail ? `\n${r.detail}` : ""}\n`;
    const room = max - used - header.length - 2;
    if (room < 200) { trimmed = true; break; }
    const body = clip(r.text, Math.min(MAX_PER_REFERENCE, room));
    if (body.length < r.text.length) trimmed = true;
    parts.push(header + body);
    used += header.length + body.length + 2;
    included++;
  }
  if (included < refs.length) trimmed = true;
  return { text: parts.join("\n\n"), included, trimmed };
}

/** The names of the references in a combined block, in order: ["giving-feedback", "Pasted note"]. Older plain-text sources give none. */
export function referenceNames(sources: string): string[] {
  return [...sources.matchAll(/^\[(?:Skill|Note|File): (.+)\]$/gm)].map((m) => m[1]);
}

/** A short size label for a reference: "1.2k words". */
export function sizeLabel(text: string): string {
  const words = text.split(/\s+/).filter(Boolean).length;
  return words >= 1000 ? `${(words / 1000).toFixed(1)}k words` : `${words} words`;
}

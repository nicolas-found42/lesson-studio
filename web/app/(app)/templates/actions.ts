"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isTemplateId } from "@/lib/templates";
import { DEFAULT_THEME, normalizeTheme } from "@/lib/theme";
import { MAX_PPTX_BYTES, themeFromPptx, type PptxLook } from "@/lib/pptx-theme";
import { authorStore } from "@/lib/sqlite/server";

export type TemplateState = { error?: string } | null;
export type ImportState = { error?: string; look?: PptxLook } | null;

const MAX_THEME_JSON = 400_000;
const MAX_TEMPLATES = 30;

/** Create or update a template. The theme arrives as JSON from the form and is checked here, never trusted. */
export async function saveTemplate(_prev: TemplateState, fd: FormData): Promise<TemplateState> {
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Give the template a name." };
  const raw = String(fd.get("theme") ?? "");
  if (raw.length > MAX_THEME_JSON) return { error: "That template is too big. Use a smaller logo." };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { error: "That template couldn't be read. Reload the page and try again." }; }
  const theme = normalizeTheme(parsed);
  const source = fd.get("source") === "pptx" ? "pptx" : "form";
  const id = String(fd.get("id") ?? "");

  const store = await authorStore();
  if (!id && store.templates().length >= MAX_TEMPLATES) return {error:"Delete an old template before adding another."};
  if (!store.saveTemplate(id,name,theme,source)) return {error:"That template wasn't found."};
  revalidatePath("/templates");
  redirect("/templates");
}

export async function deleteTemplate(_prev: TemplateState, fd: FormData): Promise<TemplateState> {
  const id = String(fd.get("id") ?? "");
  if (!isTemplateId(id)) return { error: "That template wasn't found." };
  const store = await authorStore();
  if (!store.deleteTemplate(id)) return {error:"That template wasn't found."};
  revalidatePath("/templates");
  return null;
}

/** Reads the look out of an uploaded .pptx and hands it back to the form to review. Nothing is saved yet. */
export async function importPptx(_prev: ImportState, fd: FormData): Promise<ImportState> {
  await authorStore();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a PowerPoint file (.pptx) first." };
  if (!/\.pptx$/i.test(file.name)) return { error: "That isn't a .pptx file. In PowerPoint, choose File > Save As > PowerPoint Presentation." };
  if (file.size > MAX_PPTX_BYTES) return { error: "That file is over 15 MB. Remove large pictures or videos and try again." };
  try {
    return { look: await themeFromPptx(new Uint8Array(await file.arrayBuffer()), file.name) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * "Make a copy": a new template that starts as a duplicate of the built-in look (`from` = "builtin") or of one of the
 * person's own, then opens it for editing. This is how the built-in Found42 look becomes editable.
 */
export async function copyTemplate(_prev: TemplateState, fd: FormData): Promise<TemplateState> {
  const from = String(fd.get("from") ?? "");
  const store = await authorStore();
  if (store.templates().length >= MAX_TEMPLATES) return {error:"Delete an old template before adding another."};
  const template = from === "builtin" ? {name:DEFAULT_THEME.name,theme:DEFAULT_THEME,source:"form" as const} : store.template(from);
  if (!template) return {error:"That template wasn't found."};
  const name = (template.name+" copy").slice(0,60);
  const made = store.saveTemplate("",name,normalizeTheme({...template.theme,name}),template.source);
  revalidatePath("/templates");
  redirect(`/templates/${made}`);
}

/** Choose which template new lessons start with. `id` = "builtin" means none: new lessons use the built-in look. */
export async function setDefaultTemplate(_prev: TemplateState, fd: FormData): Promise<TemplateState> {
  const id = String(fd.get("id") ?? "");
  if (id !== "builtin" && !isTemplateId(id)) return { error: "That template wasn't found." };
  const store = await authorStore();
  // Clear the current default first: a database rule allows only one, so setting the new one before clearing would be refused.
  if (!store.defaultTemplate(id)) return {error:"That template wasn't found."};
  revalidatePath("/templates");
  return null;
}

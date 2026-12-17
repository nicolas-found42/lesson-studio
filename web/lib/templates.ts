import { connection } from "next/server";
import { authorStore } from "@/lib/sqlite/server";
import { DEFAULT_THEME, normalizeTheme, type Theme } from "@/lib/theme";

// Slide templates. A lesson uses the built-in Found42 look unless its settings name a template (settings.templateId).

export type TemplateRow = { id: string; name: string; theme: Theme; source: "form" | "pptx"; created_at: string; isDefault: boolean };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isTemplateId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

type Db = Awaited<ReturnType<typeof authorStore>>;
type Raw = { id: string; name: string; theme: unknown; source: string; created_at: string; is_default?: boolean };
const toRow = (r: Raw): TemplateRow => ({
  id: r.id,
  name: r.name,
  theme: normalizeTheme(r.theme),
  source: r.source === "pptx" ? "pptx" : "form",
  created_at: r.created_at,
  isDefault: r.is_default === true,
});

export async function listTemplates() {
  await connection();
  const store = await authorStore();
  return { templates: store.templates().map(toRow) };
}

export async function defaultTemplateId(store: Db) {
  return store.templates().find((t) => t.is_default)?.id ?? null;
}

export async function getTemplate(id: string): Promise<TemplateRow | null> {
  const data = (await authorStore()).template(id);
  return data ? toRow(data) : null;
}

export async function themeForLesson(settings: { templateId?: unknown } | null | undefined, store?: Db): Promise<Theme> {
  const id = settings?.templateId;
  if (!isTemplateId(id)) return DEFAULT_THEME;
  return normalizeTheme((store ?? (await authorStore())).template(id)?.theme);
}

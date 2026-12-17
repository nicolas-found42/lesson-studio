import type { Section } from "@/lib/ai/prompts";

export type CommentRow = {
  id: string;
  slide_index: number;
  original?: Section;
  body: string;
  status: "open" | "applied" | "dismissed";
  range: { selectedText?: string } | null;
  patch: Section | null; // the change the AI proposed; applied only if the user accepts
  created_at: string;
};

export type VersionRow = { id: string; label: string; created_at: string; slides: number };

/** What the Slides-step server actions send back, so the editor can update without a page reload. */
export type SlidesResult = {
  error?: string;
  revision?: number;
  sections?: Section[];
  comments?: CommentRow[];
  versions?: VersionRow[];
};

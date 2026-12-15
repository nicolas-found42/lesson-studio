import { describe, expect, it } from "vitest";
import { ago, toLesson, type LessonRow } from "@/lib/lesson-view";

const NOW = Date.parse("2026-11-23T12:00:00Z");
const base: LessonRow = {
  id: "11111111-aaaa", title: "Feedback that lands", stage: "idea", settings: null, design: null, idea: { prompt: "teach feedback" },
  plan: null, slides: null, created_at: "2026-11-23T11:00:00Z", updated_at: "2026-11-23T11:00:00Z",
};

describe("ago", () => {
  it("describes how long ago", () => {
    expect(ago("2026-11-23T11:59:30Z", NOW)).toBe("just now");
    expect(ago("2026-11-23T11:55:00Z", NOW)).toBe("5 minutes ago");
    expect(ago("2026-11-23T09:00:00Z", NOW)).toBe("3 hours ago");
    expect(ago("2026-11-22T09:00:00Z", NOW)).toBe("Yesterday");
    expect(ago("2026-11-18T12:00:00Z", NOW)).toBe("5 days ago");
  });
});

describe("toLesson", () => {
  it("handles a brand-new lesson with no plan", () => {
    const l = toLesson(base, NOW);
    expect(l.slides).toBe(0);
    expect(l.scriptWords).toBe(0);
    expect(l.summary).toBe("teach feedback");
    expect(l.voice).toBe("Heart");
    expect(l.durationSec).toBe(180);
    expect(l.updatedAt).toBe("1 hour ago");
  });

  it("uses a local voice for older drafts and respects local selections", () => {
    expect(toLesson({ ...base, settings: { voice: "en-US-JennyNeural" } }, NOW).voice).toBe("Heart");
    expect(toLesson({ ...base, settings: { voice: "bm_george" } }, NOW).voice).toBe("George");
  });

  it("is stable: the same id always gets the same colour and icon", () => {
    expect(toLesson(base, NOW).theme).toBe(toLesson(base, NOW).theme);
    expect(toLesson(base, NOW).icon).toBe(toLesson(base, NOW).icon);
  });

  it("counts slides and script words from the plan", () => {
    const l = toLesson({
      ...base, stage: "slides",
      plan: { title: "T", objective: "Learn it", sections: [
        { design: "cover", heading: "One", points: [], narration: "a b c" },
        { design: "bullets", heading: "Two", points: [], narration: "d e" },
      ] },
    }, NOW);
    expect(l.slides).toBe(2);
    expect(l.scriptWords).toBe(5);
    expect(l.summary).toBe("Learn it");
    expect(l.slideTitles.map((s) => s.title)).toEqual(["One", "Two"]);
    expect(l.narrations).toEqual(["a b c", "d e"]);
  });
});

describe("toLesson icon and colour", () => {
  it("always picks a real icon and theme, whatever the lesson's id", () => {
    // Ids that hash to a large number used to give a negative position in the icon list (no icon, and a crash on the home page).
    for (let i = 0; i < 500; i++) {
      const id = `${(i * 2654435761 >>> 0).toString(16).padStart(8, "0")}-0000-4000-8000-${i.toString(16).padStart(12, "0")}`;
      const l = toLesson({ ...base, id }, NOW);
      expect(["people", "code", "design", "book", "chart"]).toContain(l.icon);
      expect(["blue", "ink", "mint", "sun"]).toContain(l.theme);
    }
  });
});

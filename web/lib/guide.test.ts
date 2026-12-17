import { expect, it } from "vitest";
import { guide } from "./guide";

it("includes instructions and narration in slide order without review notes or source material", () => {
  const out = guide({ title: "Recap", objective: "Share action items", assumptions: ["private"], sections: [
    { heading: "Collect notes", design: "cover", points: [], narration: "Open the meeting." },
    { heading: "Check names", design: "bullets", points: ["Check owners"], narration: "Confirm each deadline.", source: "private" },
  ] });
  expect(out).toContain("1. Collect notes\nOpen the meeting.\n\n2. Check names\n• Check owners\nConfirm each deadline.");
  expect(out).not.toContain("private");
});

it("exports the active design after editing former bullets as cards", () => {
  const out = guide({ title: "Demo", objective: "Learn", sections: [
    { heading: "Start", design: "cover", subtitle: "Intro", points: ["Intro"], narration: "Hello." },
    { heading: "Step", design: "cards", points: ["Old step"], cards: [{ title: "Updated", body: "Do this" }], narration: "Listen." },
  ] });
  expect(out).toContain("Do this");
  expect(out).not.toContain("Old step");
  expect(out.match(/Intro/g)).toHaveLength(1);
});

import { describe, expect, it } from "vitest";
import { describePrompt, normalizePlan, normalizeSection, planPrompt } from "@/lib/ai/prompts";
import type { Screen } from "@/lib/screens";

const src = "/api/slide-image/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/abcd1234.webp";
const screens: Screen[] = [{ src, w: 1600, h: 900, shows: "The Skills page", click: "Upload skill", note: "this adds it" }];
const input = { proposal: { title: "Add a skill" }, idea: "How to add a skill", settings: { durationSec: 90, speed: "normal" as const } };

describe("planPrompt with screens", () => {
  it("shows the AI what each real screen holds and tells it to build the slides around them", () => {
    const p = planPrompt({ ...input, screens });
    expect(p).toContain("Screen 1: shows: The Skills page");
    expect(p).toContain('"Upload skill"');
    expect(p).toContain('set "screen" to its number');
    expect(p).toContain('do NOT add "shot"');
    expect(p).toContain("Never name a page, menu, button or setting that isn't written above");
  });
  it("is the old prompt, with the screenshot-request rule, when there are no screens", () => {
    const p = planPrompt(input);
    expect(p).not.toContain("The author captured these real screenshots");
    expect(p).toContain("when the lesson teaches someone to do something in an app or website");
    expect(p).toContain('add "shot" to the slide');
  });
});

describe("a section's screen number", () => {
  it("is kept when it is a real number, and dropped when it isn't", () => {
    expect(normalizeSection({ design: "bullets", heading: "H", narration: "n", points: [], screen: 2 }).screen).toBe(2);
    expect(normalizeSection({ design: "bullets", heading: "H", narration: "n", screen: 0 }).screen).toBeUndefined();
    expect(normalizeSection({ design: "bullets", heading: "H", narration: "n", screen: 99 }).screen).toBeUndefined();
    expect(normalizeSection({ design: "bullets", heading: "H", narration: "n", screen: "2" }).screen).toBeUndefined();
  });
  it("survives normalising a whole plan", () => {
    const plan = normalizePlan({ title: "T", objective: "o", sections: [{ design: "cover", heading: "T", points: ["x"], narration: "n" }, { design: "bullets", heading: "Open it", points: [], narration: "n", screen: 1 }] }, "T");
    expect(plan?.sections[1].screen).toBe(1);
  });
});

describe("describePrompt", () => {
  it("asks for what the screen shows, the thing to click, and a box, and never to guess names", () => {
    const p = describePrompt({});
    expect(p).toContain('"shows"');
    expect(p).toContain("Do not guess names");
    expect(p).not.toContain("The author says");
  });
  it("passes on the author's own words about the step", () => {
    expect(describePrompt({ note: "I click Customize" })).toContain("The author says what happens here: I click Customize");
  });
});

describe("Claude knowledge and step order", () => {
  it("always carries the Claude background, and says it never overrides the author's screens", () => {
    expect(planPrompt(input)).toContain("Background on Claude");
    expect(planPrompt({ ...input, screens })).toContain("never use it to invent a button or menu name");
  });
  it("lets the AI order the steps and say why, unless the author wants their own order", () => {
    const smart = planPrompt({ ...input, screens });
    expect(smart).toContain("Decide the right order");
    expect(smart).toContain('"order_why"');
    const mine = planPrompt({ ...input, screens, keepOrder: true });
    expect(mine).toContain("Use the screens in the order they are numbered");
    expect(mine).not.toContain("Decide the right order");
  });
  it("asks for a caption on each screen and keeps it, bounded", () => {
    expect(planPrompt({ ...input, screens })).toContain('"caption": one sentence');
    expect(normalizeSection({ design: "bullets", heading: "h", screen: 1, caption: `  Open   Plugins. ${"x".repeat(300)}` }).caption!.length).toBe(160);
    expect(normalizePlan({ sections: [{ heading: "Find it" }], order_why: "Find it first." }, "t")?.orderWhy).toBe("Find it first.");
  });
});

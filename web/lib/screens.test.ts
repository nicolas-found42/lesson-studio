import { describe, expect, it } from "vitest";
import type { Extra } from "./extras";
import { attachScreens, boxFromDrag, maxScreens, namedThings, normalizeScreens, parseScreenReading, REORDER_PREFIX, reorderNote, screenOrder, screensBlock, screensCorpus, uncheckedCount, unknownNames, type Screen } from "./screens";

const U = "11111111-1111-1111-1111-111111111111", L = "22222222-2222-2222-2222-222222222222";
const src = (n: string) => `/api/slide-image/${U}/${L}/${n}.webp`;
const screen = (n: string, extra: Partial<Screen> = {}): Screen => ({ src: src(n), w: 1600, h: 900, ...extra });

describe("normalizeScreens", () => {
  it("keeps good screens and cleans their text", () => {
    const out = normalizeScreens([{ src: src("abcd1"), w: 1600, h: 900, note: "  click   Skills ", shows: "A list", click: "Skills", box: { x: 0.1, y: 0.2, w: 0.1, h: 0.05 } }]);
    expect(out).toEqual([{ src: src("abcd1"), w: 1600, h: 900, note: "click Skills", shows: "A list", click: "Skills", box: { x: 0.1, y: 0.2, w: 0.1, h: 0.05 } }]);
  });
  it("drops anything that isn't a picture from our own storage, or has no size", () => {
    expect(normalizeScreens([{ src: "https://evil.example/x.png", w: 10, h: 10 }, { src: src("abcd1") }, { src: src("abcd2"), w: 0, h: 5 }, null, "x"])).toEqual([]);
    expect(normalizeScreens("nope")).toEqual([]);
  });
  it("ignores a box that sticks out of the picture, and keeps at most six", () => {
    expect(normalizeScreens([{ ...screen("abcd1"), box: { x: 0.9, y: 0.9, w: 0.5, h: 0.5 } }])[0].box).toBeUndefined();
    expect(normalizeScreens(Array.from({ length: 9 }, (_, i) => screen(`abcd${i}`)))).toHaveLength(6);
  });
});

describe("parseScreenReading", () => {
  it("reads what the AI saw", () => {
    expect(parseScreenReading({ shows: "The Skills page", click: "Upload skill", box: [600, 700, 700, 900] }))
      .toEqual({ shows: "The Skills page", click: "Upload skill", box: { x: 0.7, y: 0.6, w: 0.2, h: 0.1 } });
  });
  it("accepts the answer wrapped in a one-item list, as the AI sometimes sends it", () => {
    expect(parseScreenReading([{ shows: "The Skills page", click: "Add skill", box: [100, 200, 200, 400] }]))
      .toEqual({ shows: "The Skills page", click: "Add skill", box: { x: 0.2, y: 0.1, w: 0.2, h: 0.1 } });
    expect(parseScreenReading([])).toEqual({});
  });
  it("drops the box when there is no label to point at, or the box is nonsense", () => {
    expect(parseScreenReading({ shows: "A page", box: [600, 700, 700, 900] }).box).toBeUndefined();
    expect(parseScreenReading({ shows: "A page", click: "Go", box: [1, 2] }).box).toBeUndefined();
  });
  it("still returns something when the answer is junk", () => {
    expect(parseScreenReading(null)).toEqual({});
    expect(parseScreenReading({ shows: 5 })).toEqual({});
  });
});

describe("maxScreens", () => {
  it("leaves room for the hook and the recap", () => {
    expect(maxScreens(60)).toBe(1); // 3 slides
    expect(maxScreens(90)).toBe(3); // 5 slides
    expect(maxScreens(180)).toBe(6); // 8 slides, capped at six
  });
});

describe("screensBlock", () => {
  it("lists what was read, what to click, and what the author said", () => {
    const text = screensBlock([screen("abcd1", { shows: "The Skills page", click: "Upload skill", note: "this adds it" }), screen("abcd2")]);
    expect(text).toContain('Screen 1: shows: The Skills page the thing to click or use: "Upload skill" the author says: this adds it');
    expect(text).toContain("Screen 2: shows: (not read)");
  });
});

describe("attachScreens", () => {
  const sec = (over: Record<string, unknown> = {}) => ({ design: "cards", heading: "H", points: ["x"], ...over }) as { design: string; heading: string; points: string[]; screen?: number; extras?: Extra[] };
  const screens = [screen("abcd1", { click: "Skills", box: { x: 0.1, y: 0.2, w: 0.2, h: 0.1 } }), screen("abcd2")];

  it("puts the picture and an arrow on the slide, and leaves just the title", () => {
    const { sections, unused } = attachScreens([sec({ design: "cover" }), sec({ screen: 1 }), sec()], screens);
    const s = sections[1];
    expect(s.design).toBe("bullets");
    expect(s.points).toEqual([]);
    expect("screen" in s).toBe(false);
    expect(s.extras?.map((e) => e.type)).toEqual(["image", "mark"]);
    const pic = s.extras![0];
    expect(pic.src).toBe(src("abcd1"));
    expect(pic.y).toBeGreaterThanOrEqual(130); // below the title
    expect(pic.y + pic.h).toBeLessThanOrEqual(461);
    expect(unused).toEqual([2]);
  });
  it("keeps long screenshot instructions between the picture and the footer", () => {
    const { sections } = attachScreens([sec(), sec({ screen: 1, caption: "A longer instruction ".repeat(7) })], screens);
    const [picture, , label] = sections[1].extras!;
    expect(picture.y + picture.h).toBeLessThan(label.y);
    expect(label.y + label.h).toBeLessThan(480);
    expect(label.h).toBeGreaterThanOrEqual(3 * 24 * 1.35);
  });
  it("adds no arrow when nothing was found to point at", () => {
    const { sections } = attachScreens([sec({ design: "cover" }), sec({ screen: 2 })], screens);
    expect(sections[1].extras?.map((e) => e.type)).toEqual(["image"]);
  });
  it("ignores a screen number that doesn't exist, a repeat, and the opening slide", () => {
    const { sections, unused } = attachScreens([sec({ screen: 1 }), sec({ screen: 9 }), sec({ screen: 1 }), sec({ screen: 1 })], screens);
    expect(sections[0].extras).toBeUndefined(); // slide 1 never gets a picture
    expect(sections[1].extras).toBeUndefined();
    expect(sections[2].extras?.length).toBe(2); // the first valid use wins
    expect(sections[3].extras).toBeUndefined(); // the repeat is dropped
    expect(unused).toEqual([2]);
    expect(sections.every((s) => !("screen" in s))).toBe(true);
  });
});

describe("checking what the AI read", () => {
  it("only a screen the author checked counts as checked, and the flag survives saving", () => {
    const out = normalizeScreens([{ ...screen("abcd1"), ok: true }, { ...screen("abcd2"), ok: "yes" }, screen("abcd3")]);
    expect(out.map((s) => s.ok)).toEqual([true, undefined, undefined]);
    expect(uncheckedCount(out)).toBe(2);
    expect(uncheckedCount([])).toBe(0);
  });
});

describe("boxFromDrag", () => {
  it("makes a box from two corners in any order, kept inside the picture", () => {
    expect(boxFromDrag({ x: 0.2, y: 0.3 }, { x: 0.5, y: 0.4 })).toEqual({ x: 0.2, y: 0.3, w: 0.3, h: 0.1 });
    expect(boxFromDrag({ x: 0.5, y: 0.4 }, { x: 0.2, y: 0.3 })).toEqual({ x: 0.2, y: 0.3, w: 0.3, h: 0.1 });
    expect(boxFromDrag({ x: -1, y: 0.5 }, { x: 0.3, y: 2 })).toEqual({ x: 0, y: 0.5, w: 0.3, h: 0.5 });
  });
  it("gives nothing for a click or a sliver", () => {
    expect(boxFromDrag({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 })).toBeNull();
    expect(boxFromDrag({ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.105 })).toBeNull();
  });
});

describe("names the script gives to things on screen", () => {
  it("finds quoted names and 'the Add skill button' phrases, but not plain descriptions", () => {
    expect(namedThings('Click “Skills” in the sidebar, then the Add skill button.').sort()).toEqual(["Add skill", "Skills"]);
    expect(namedThings("Press the big red button and open the Skills page.")).toEqual(["Skills"]);
    expect(namedThings("Nothing named here at all.")).toEqual([]);
  });
  it("flags a name that is on none of the screens, and stays quiet about names that are", () => {
    const screens: Screen[] = [screen("abcd1", { shows: "Workspace settings with General, Skills and Billing", click: "Skills", note: "open the sidebar" }), screen("abcd2", { click: "Add skill" })];
    const known = screensCorpus(screens);
    expect(unknownNames("Click Skills, then press the Add skill button.", known)).toEqual([]);
    expect(unknownNames("Open the Customize menu and click the Add skill button.", known)).toEqual(["Customize"]);
    expect(unknownNames('Choose "Upload a skill" from the list.', known)).toEqual(["Upload a skill"]);
  });
  it("ignores capitals, punctuation and extra spaces when looking a name up", () => {
    expect(unknownNames("Click the  add-SKILL  button.", "the Add skill button")).toEqual([]);
  });
});

describe("putting steps in order", () => {
  it("lists the screens in the order the slides use them, each once", () => {
    expect(screenOrder([{}, { screen: 3 }, { screen: 1 }, { screen: 3 }, { screen: 9 }, { screen: 2 }, {}], 3)).toEqual([3, 1, 2]);
  });
  it("says nothing when the order is unchanged, and explains a change", () => {
    expect(reorderNote([1, 2, 3])).toBeNull();
    const note = reorderNote([2, 1, 3], "You find the plugin before you add it.")!;
    expect(note.startsWith(REORDER_PREFIX)).toBe(true);
    expect(note).toContain("#2, #1, #3");
    expect(note).toContain("Why: You find the plugin before you add it.");
  });
  it("puts the AI's one-line caption under the picture and drops the field", () => {
    const sc = { src: "/api/slide-image/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/abcd1234.webp", w: 1000, h: 500, ok: true };
    const { sections } = attachScreens([{ design: "cover", points: [] }, { screen: 1, caption: "Open Plugins first.", design: "bullets", points: ["x"] }] as never[], [sc]);
    const s = sections[1] as unknown as { caption?: string; extras: { type: string; text?: string }[] };
    expect(s.caption).toBeUndefined();
    expect(s.extras.find((e) => e.type === "text")?.text).toBe("Open Plugins first.");
  });
});

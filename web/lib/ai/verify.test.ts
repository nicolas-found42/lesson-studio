import { describe, expect, it } from "vitest";
import { claimNote, parseClaims, verifyPrompt } from "@/lib/ai/verify";
import { checkClaims, mockProvider } from "@/lib/ai/provider";

describe("verifyPrompt", () => {
  it("shows the fact-checker the sources and every slide, and asks for the claims they don't back", () => {
    const p = verifyPrompt({ slides: [{ heading: "Hook" }, { heading: "Why", caption: "Open Plugins", cards: [{ title: "A", body: "B", items: ["C"] }], narration: "Say it." }], references: "Critique-only mode: change nothing.", author: "show stress-test" });
    expect(p).toContain("Critique-only mode: change nothing.");
    expect(p).toContain("show stress-test");
    expect(p).toContain("Slide 2: Why");
    expect(p).toContain("Caption: Open Plugins");
    expect(p).toContain("A - B - C");
    expect(p).toContain("NONE of the sources says");
    expect(p).toContain('{"problems"');
  });
  it("says so when there are no sources", () => {
    expect(verifyPrompt({ slides: [{ heading: "x" }] })).toContain("(none)");
  });
});

describe("parseClaims", () => {
  it("keeps real slide numbers and short text, drops the rest, and caps the list", () => {
    const raw = { problems: [{ slide: 2, claim: "  a   test you can run ", why: "Not in sources." }, { slide: 99, claim: "x" }, { slide: 3 }, "junk", { slide: "4", claim: "ok", why: "" }] };
    expect(parseClaims(raw, 5)).toEqual([{ slide: 2, claim: "a test you can run", why: "Not in sources." }, { slide: 4, claim: "ok", why: "" }]);
    expect(parseClaims(Array.from({ length: 20 }, () => ({ slide: 1, claim: "c" })), 5)).toHaveLength(8);
    expect(() => parseClaims("nope", 5)).toThrow();
    expect(() => parseClaims({ problems: [{ slide: 90, claim: "x" }] }, 5)).toThrow();
    expect(parseClaims({ problems: [] }, 5)).toEqual([]);
  });
  it("accepts a bare list too", () => {
    expect(parseClaims([{ slide: 1, claim: "c", why: "w" }], 2)).toHaveLength(1);
  });
});

describe("claimNote", () => {
  it("reads as one plain sentence", () => {
    expect(claimNote({ slide: 4, claim: "Time to read the findings", why: "Nothing says you need time." })).toBe("Slide 4 says “Time to read the findings”, but nothing says you need time. Check it is true, or take it out.");
    expect(claimNote({ slide: 4, claim: "x", why: "" })).toContain("which isn't in your sources");
  });
});

describe("checkClaims", () => {
  it("returns no claims from the mock AI, so the app works with no key", async () => {
    expect(await checkClaims(mockProvider, { slides: [{ heading: "a" }] })).toEqual([]);
  });
});

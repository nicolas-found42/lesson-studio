import { describe, expect, it } from "vitest";
import { aiLabel } from "./events";

describe("aiLabel", () => {
  it("names the AI without ever including a key", () => {
    expect(aiLabel({})).toBe("demo AI");
    expect(aiLabel({ AI_PROVIDER: "mock" })).toBe("demo AI");
    expect(aiLabel({ AI_PROVIDER: "gemini", AI_MODEL: "gemini-3.5-flash-lite", AI_API_KEY: "secret" })).toBe(
      "gemini · gemini-3.5-flash-lite",
    );
    expect(aiLabel({ AI_PROVIDER: "anthropic" })).toBe("anthropic · claude-haiku-5-5");
    expect(aiLabel({ AI_PROVIDER: "anthropic", ANTHROPIC_MODEL: "claude-sonnet-5-5" })).toBe("anthropic · claude-sonnet-5-5");
    expect(JSON.stringify(aiLabel({ AI_PROVIDER: "gemini", AI_MODEL: "m", AI_API_KEY: "secret" }))).not.toContain("secret");
  });
});

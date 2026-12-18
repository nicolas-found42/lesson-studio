import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./timing";
import { renderVoice, VOICES, voiceName } from "./voices";

const HEART = "af_heart";

describe("the voice list", () => {
  it("makes Heart the default and offers her first", () => {
    expect(DEFAULTS.voice).toBe(HEART);
    expect(VOICES[0].id).toBe(HEART);
  });

  it("only offers the default voice once, with a unique id for every voice", () => {
    const ids = VOICES.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("offers only local voices with playable samples", () => {
    for (const voice of VOICES) {
      expect(renderVoice(voice.id)).toEqual(voice);
      expect(readFileSync(path.join(__dirname, "../public/voices", voice.id + ".mp3")).length).toBeGreaterThan(0);
    }
  });

  it("keeps the older voices, so lessons that already use them still show a proper name", () => {
    expect(voiceName("kokoro:af_heart")).toBe("Heart");
    expect(voiceName(HEART)).toBe("Heart");
    expect(voiceName("en-US-JennyNeural")).toBe("Jenny");
    expect(voiceName("en-US-ChristopherNeural")).toBe("Christopher");
  });

  it("is the same default the video maker uses (worker/render/config.py)", () => {
    const config = readFileSync(path.join(__dirname, "..", "..", "worker", "render", "config.py"), "utf8");
    expect(config).toContain(`DEFAULT_VOICE = "${DEFAULTS.voice}"`);
  });
});

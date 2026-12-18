import { describe, expect, it } from "vitest";
import { MAX_VOICE_SECONDS, narratorSummary, newVoiceName, normalizeRecording, parseVoiceParts, pickRecordingType, sniffVoice, voiceAddress } from "./slide-voice";

const USER = "11111111-1111-1111-1111-111111111111";
const LESSON = "22222222-2222-2222-2222-222222222222";
const bytes = (...n: number[]) => new Uint8Array([...n, ...new Array(16).fill(0)]);
const ascii = (s: string, at = 0) => { const b = new Uint8Array(16); [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0))); return b; };

describe("sniffVoice", () => {
  it("recognises what browsers record, by how the file starts", () => {
    expect(sniffVoice(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("webm");
    expect(sniffVoice(ascii("OggS"))).toBe("ogg");
    const wav = ascii("RIFF"); "WAVE".split("").forEach((c, i) => (wav[8 + i] = c.charCodeAt(0)));
    expect(sniffVoice(wav)).toBe("wav");
    expect(sniffVoice(ascii("ftypM4A ", 4))).toBe("m4a");
    expect(sniffVoice(ascii("ID3"))).toBe("mp3");
    expect(sniffVoice(bytes(0xff, 0xfb))).toBe("mp3");
  });
  it("refuses anything else, whatever the file is called", () => {
    expect(sniffVoice(ascii("MZ"))).toBeNull();
    expect(sniffVoice(ascii("<html>"))).toBeNull();
    expect(sniffVoice(new Uint8Array(2))).toBeNull();
  });
});

describe("addresses", () => {
  it("builds an address that parses back to the same storage path", () => {
    const name = newVoiceName(() => 0.5);
    const addr = voiceAddress(USER, LESSON, name, "webm");
    const [u, l, f] = addr.replace("/api/slide-voice/", "").split("/");
    expect(parseVoiceParts(u, l, f)).toEqual({ path: `${USER}/${LESSON}/${name}.webm`, type: "audio/webm" });
  });
  it("refuses a wrong id, a wrong extension or a path trick", () => {
    expect(parseVoiceParts("x", LESSON, "abcd1234.webm")).toBeNull();
    expect(parseVoiceParts(USER, LESSON, "abcd1234.exe")).toBeNull();
    expect(parseVoiceParts(USER, LESSON, "../abcd1234.webm")).toBeNull();
  });
});

describe("normalizeRecording", () => {
  const good = `/api/slide-voice/${USER}/${LESSON}/abcd1234abcd.webm`;
  it("keeps a valid recording and rounds its length", () => {
    expect(normalizeRecording({ src: good, seconds: 12.345 })).toEqual({ src: good, seconds: 12.3 });
  });
  it("caps the length and copes with a missing one", () => {
    expect(normalizeRecording({ src: good, seconds: 9999 })?.seconds).toBe(MAX_VOICE_SECONDS);
    expect(normalizeRecording({ src: good })?.seconds).toBe(0);
  });
  it("drops anything that does not point at our own storage", () => {
    expect(normalizeRecording({ src: "https://evil.example/a.webm", seconds: 3 })).toBeUndefined();
    expect(normalizeRecording({ src: "/api/slide-image/x/y/z.png", seconds: 3 })).toBeUndefined();
    expect(normalizeRecording(null)).toBeUndefined();
    expect(normalizeRecording("nope")).toBeUndefined();
  });
});

describe("pickRecordingType", () => {
  it("prefers webm, falls back to mp4 for Safari, and says so when nothing works", () => {
    expect(pickRecordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingType((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(pickRecordingType(() => false)).toBeNull();
  });
});

describe("narratorSummary", () => {
  const rec = { src: `/api/slide-voice/${USER}/${LESSON}/abcd1234abcd.webm`, seconds: 5 };
  it("says nothing when every slide uses the AI voice", () => {
    expect(narratorSummary([{}, {}], "Emma")).toBeNull();
  });
  it("names the slides that use your voice, and who reads the rest", () => {
    expect(narratorSummary([{}, { recording: rec }, {}], "Emma")).toBe("1 of 3 slides use your own voice (slide 2). The rest are read by Emma.");
  });
  it("says the voice choice is unused when every slide is recorded", () => {
    expect(narratorSummary([{ recording: rec }, { recording: rec }], "Emma")).toMatch(/Every slide uses your own voice/);
  });
  it("ignores a recording that isn't valid", () => {
    expect(narratorSummary([{ recording: { src: "https://evil.example/x.webm" } }, {}], "Emma")).toBeNull();
  });
});

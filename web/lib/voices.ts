export const VOICES = [
  { id: "af_heart", name: "Heart", note: "American · female" },
  { id: "am_michael", name: "Michael", note: "American · male" },
  { id: "af_bella", name: "Bella", note: "American · female" },
  { id: "am_fenrir", name: "Fenrir", note: "American · male" },
  { id: "af_sarah", name: "Sarah", note: "American · female" },
  { id: "am_puck", name: "Puck", note: "American · male" },
  { id: "bf_emma", name: "Emma", note: "British · female" },
  { id: "bm_george", name: "George", note: "British · male" },
] as const;

// Existing videos retain the original narrator. New renders use a local voice.
export const renderVoice = (id: string) => VOICES.find((v) => v.id === id) ?? VOICES[0];
export const voiceName = (id: string) => VOICES.find((v) => v.id === id || `kokoro:${v.id}` === id)?.name ?? id.match(/^en-US-(\w+)Neural$/)?.[1] ?? id;

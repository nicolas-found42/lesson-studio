// Dashboard types and example data.

export type StepKey = "idea" | "outline" | "slides" | "video" | "review" | "published";

export const STEPS: { key: StepKey; label: string; hint: string }[] = [
  { key: "idea", label: "Idea", hint: "Pick one of three lesson ideas" },
  { key: "outline", label: "Outline & script", hint: "Length, pace, design and voiceover" },
  { key: "slides", label: "Slides", hint: "Edit slides or comment for changes" },
  { key: "video", label: "Video", hint: "Voice, captions and music" },
  { key: "review", label: "Review", hint: "Watch and approve" },
  { key: "published", label: "Published", hint: "Download or export to Drive" },
];

export type Lesson = {
  id: string;
  title: string;
  summary: string;
  audience: string;
  stage: StepKey;
  durationSec: number;
  voice: string;
  slides: number;
  captions: boolean;
  approved?: boolean;
  theme: "blue" | "ink" | "mint" | "sun";
  icon: "design" | "code" | "people" | "book" | "chart";
  updatedAt: string;
  scriptWords: number;
  slideTitles: { title: string; sec: number }[];
  narrations?: string[]; // the voiceover for each slide, once the script is written
};

export const LESSONS: Lesson[] = [
  {
    id: "feedback-that-lands",
    title: "Feedback that actually lands",
    summary:
      "A 90-second lesson for new team leads: open with the outcome, name one behaviour, and agree the next step. Ends with a single action to try this week.",
    audience: "New team leads",
    stage: "slides",
    durationSec: 90,
    voice: "Heart",
    slides: 6,
    captions: true,
    theme: "blue",
    icon: "people",
    updatedAt: "2 hours ago",
    scriptWords: 205,
    slideTitles: [
      { title: "Why feedback gets ignored", sec: 12 },
      { title: "Start with the outcome", sec: 16 },
      { title: "Name one behaviour", sec: 18 },
      { title: "Ask, don't tell", sec: 16 },
      { title: "Agree the next step", sec: 14 },
      { title: "Try it this week", sec: 14 },
    ],
  },
  {
    id: "intro-to-git-branches",
    title: "Git branches in two minutes",
    summary:
      "What a branch is, why you make one before changing anything, and how to merge it back safely. Built for people new to version control.",
    audience: "Junior developers",
    stage: "outline",
    durationSec: 120,
    voice: "Guy",
    slides: 7,
    captions: true,
    theme: "ink",
    icon: "code",
    updatedAt: "Yesterday",
    scriptWords: 280,
    slideTitles: [
      { title: "The problem with one copy", sec: 14 },
      { title: "A branch is a safe copy", sec: 18 },
      { title: "Create and switch", sec: 20 },
      { title: "Commit small", sec: 16 },
      { title: "Merge back", sec: 20 },
      { title: "Resolve a conflict", sec: 20 },
      { title: "Recap", sec: 12 },
    ],
  },
  {
    id: "color-contrast-basics",
    title: "Colour contrast basics",
    summary:
      "Why low-contrast text excludes readers, the 4.5:1 rule, and three quick checks designers can do before handoff.",
    audience: "Designers",
    stage: "video",
    durationSec: 60,
    voice: "Aria",
    slides: 4,
    captions: true,
    theme: "mint",
    icon: "design",
    updatedAt: "3 days ago",
    scriptWords: 130,
    slideTitles: [
      { title: "Can everyone read it?", sec: 12 },
      { title: "The 4.5:1 rule", sec: 18 },
      { title: "Three quick checks", sec: 18 },
      { title: "Make it a habit", sec: 12 },
    ],
  },
  {
    id: "running-a-stand-up",
    title: "Run a stand-up in 10 minutes",
    summary:
      "A simple structure that keeps daily stand-ups short: what changed, what is blocked, and who needs help.",
    audience: "Project managers",
    stage: "published",
    durationSec: 90,
    voice: "Andrew",
    slides: 5,
    captions: false,
    theme: "sun",
    icon: "chart",
    updatedAt: "Last week",
    scriptWords: 210,
    slideTitles: [
      { title: "Why stand-ups drift", sec: 14 },
      { title: "Three questions", sec: 20 },
      { title: "Park the deep dives", sec: 18 },
      { title: "Capture actions", sec: 18 },
      { title: "Keep it daily", sec: 12 },
    ],
  },
  {
    id: "writing-clear-emails",
    title: "Writing emails people answer",
    summary:
      "Lead with the ask, keep it to five sentences, and make the deadline obvious. A fast fix for slow replies.",
    audience: "Everyone",
    stage: "published",
    durationSec: 60,
    voice: "Emma",
    slides: 4,
    captions: true,
    theme: "blue",
    icon: "book",
    updatedAt: "2 weeks ago",
    scriptWords: 135,
    slideTitles: [
      { title: "The ask comes first", sec: 14 },
      { title: "Five sentences", sec: 16 },
      { title: "Make the deadline clear", sec: 16 },
      { title: "Send and follow up", sec: 14 },
    ],
  },
];

export const USER = {
  name: "Adejo",
  email: "adejo@example.com",
  initials: "A",
};

export const USAGE = {
  rendersToday: 1,
  dailyLimit: 3,
  videosThisMonth: 8,
  budgetUsedPct: 38,
  retentionDays: 90,
};

export const stageIndex = (k: StepKey) => STEPS.findIndex((s) => s.key === k);
export const stageProgress = (k: StepKey, approved?: boolean) => k === "published" && approved !== false ? 100 : Math.round(stageIndex(k) / STEPS.length * 100);
export const stageLabel = (k: StepKey) => STEPS[stageIndex(k)].label;
export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export const getLesson = (id: string) => LESSONS.find((l) => l.id === id);

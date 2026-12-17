import { isDirectZaiEndpoint, zaiPlanNotice } from "./zai-plan";
import { completeScreenPlan, screenProblems } from "./screen-plan";
import { anthropicProvider } from "@/lib/ai/anthropic";
import { AIUserError } from "@/lib/ai/errors";
import { openAICompatibleProvider } from "@/lib/ai/openai-compatible";
import { clampPlan, ideaProblems, planProblems, planScore, repairPrompt } from "@/lib/ai/validate";
import type { DesignKind } from "@/lib/designs";
import { parseTarget, type Box } from "@/lib/placement";
import { parseClaims, verifyPrompt, type Claim, type VerifyInput } from "@/lib/ai/verify";
import { parseScreenReading, type Screen } from "@/lib/screens";
import { MAX_SLIDES, slideCount, targetWords, words, type LessonSettings } from "@/lib/timing";
import {
  applyFit, describePrompt, fitPrompt, ideasPrompt, locatePrompt, normalizePlan, normalizeProposals, normalizeRevision, planPrompt, revisePrompt, scriptFits,
  type Plan, type PlanPromptInput, type Proposal, type RevisePromptInput, type Section,
} from "@/lib/ai/prompts";

const MOCK_ROTATION: DesignKind[] = ["cards", "steps", "columns"];

export type AIRequest =
  | { kind: "ideas"; prompt: string; idea: string }
  | { kind: "plan"; prompt: string; screens?: Screen[]; title: string; settings: Pick<LessonSettings, "durationSec" | "speed"> }
  | { kind: "fit"; prompt: string; sections: Section[] }
  | { kind: "revise"; prompt: string; section: Section; instruction: string; selectedText?: string }
  | { kind: "locate"; prompt: string; image: AIImage }
  | { kind: "describe"; prompt: string; image: AIImage }
  | { kind: "verify"; prompt: string };

/** A picture sent along with a request, as base64 (no "data:" prefix). */
export type AIImage = { mime: string; base64: string };

export interface AIProvider {
  readonly name: string;
  json(req: AIRequest, opts?: { signal?: AbortSignal }): Promise<unknown>;
}

// ---------- mock ----------

const filler = (n: number, seed: string) => {
  const base = `${seed} is easier when you break it into small steps you can try today and then repeat until it feels natural`.split(" ").filter(Boolean);
  return Array.from({ length: n }, (_, i) => base[i % base.length]).join(" ").trim() + ".";
};

/**
 * Stand-in for a real edit. It makes a small, visible change so the accept/dismiss flow can be tested:
 * "shorter" or "trim" cuts the voiceover by about a third; anything else notes the request at the end of it.
 */
export function mockRevise(section: Section, instruction: string, selectedText?: string): Section {
  const ws = section.narration.split(/\s+/).filter(Boolean);
  const shorter = /short|trim|cut|concise|less/i.test(instruction);
  const narration = shorter
    ? ws.slice(0, Math.max(5, Math.round(ws.length * 0.65))).join(" ").replace(/[,;:]$/, "") + "."
    : `${section.narration} (Changed as asked: ${instruction.trim().slice(0, 80)}.)`;
  const heading = selectedText && section.heading.includes(selectedText) ? section.heading.replace(selectedText, selectedText.toUpperCase()) : section.heading;
  return { ...section, heading, narration };
}

export const mockProvider: AIProvider = {
  name: "mock",
  async json(req) {
    if (req.kind === "ideas") {
      const topic = req.idea.trim().replace(/\s+/g, " ").slice(0, 60);
      const angles = ["a single worked example", "a common mistake and its fix", "a quick checklist"];
      return angles.map((a, i): Proposal => ({
        title: `${topic.split(" ").slice(0, 5).join(" ")} (${["example", "mistake", "checklist"][i]})`,
        hook: `Here is the one thing about ${topic.toLowerCase()} that most people miss.`,
        objective: `After this lesson, the learner can apply ${topic.toLowerCase()} in their own work.`,
        audience: "People new to the topic",
        angle: `Teaches it through ${a}.`,
      }));
    }
    if (req.kind === "plan") {
      const n = slideCount(req.settings.durationSec);
      const perSlide = Math.round(targetWords(req.settings, n) / n);
      const sections: Section[] = Array.from({ length: n }, (_, i) => {
        const narration = filler(perSlide, req.title);
        if (i === 0) return { design: "cover", heading: req.title, points: ["A short lesson you can use today."], subtitle: "A short lesson you can use today.", narration };
        if (i === n - 1) return { design: "bullets", heading: "Recap", points: ["Start small", "Be specific", "Try it this week"], narration };
        const screen = req.screens?.[i - 1];
        if (screen) return { design: "bullets", screen: i, heading: screen.shows || "Step", caption: screen.note || screen.click, points: [], narration };
        const design = MOCK_ROTATION[(i - 1) % MOCK_ROTATION.length];
        const unit = design === "cards" ? 3 : design === "steps" ? 4 : 2;
        return {
          design, heading: `Point ${i}`, subtitle: "What to know", points: [],
          cards: Array.from({ length: unit }, (_, k) => ({ title: `Idea ${k + 1}`, body: `A specific, useful detail for idea ${k + 1}.`, items: ["First point", "Second point", "Third point"] })),
          narration,
        };
      });
      return { title: req.title, objective: "Mock objective", assumptions: [], sections };
    }
    if (req.kind === "verify") return { problems: [] };
    if (req.kind === "revise") return mockRevise(req.section, req.instruction, req.selectedText);
    if (req.kind === "describe") return { shows: "A screen", click: "Continue", box: [550, 400, 700, 600] };
    if (req.kind === "locate") return { found: true, box: [550, 400, 700, 600] }; // somewhere in the middle, so the flow can be tried with no key
    // fit: leave the narrations as they are
    return req.sections.map((s) => s.narration);
  },
};

// ---------- selection ----------

/** Ready-made settings for services that speak the OpenAI-style API. A model is only preset where I'm confident of it. */
const PRESETS: Record<string, { label: string; baseUrl: string; model?: string; keyOptional?: boolean }> = {
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" },
  gemini: { label: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  ollama: { label: "Ollama", baseUrl: "http://localhost:11434/v1", keyOptional: true },
  "openai-compatible": { label: "This AI service", baseUrl: "" },
};

export function imageProvider(): AIProvider {
  if (process.env.IMAGE_PROVIDER === "openrouter") {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) throw new AIUserError("The screenshot model needs an OpenRouter key.");
    return openAICompatibleProvider({name:"openrouter",baseUrl:PRESETS.openrouter.baseUrl!,apiKey,
      model:process.env.IMAGE_MODEL?.trim() || "anthropic/claude-haiku-5.5"});
  }
  return getProvider(process.env.IMAGE_PROVIDER);
}

export function getProvider(provider?: string): AIProvider {
  // Pasted settings often carry a stray space or newline; every value is trimmed before it is used.
  const env = (name: string) => process.env[name]?.trim() ?? "";
  const which = provider || env("AI_PROVIDER") || "mock";
  if (which === "zai") throw new AIUserError(zaiPlanNotice);
  if (which === "mock") return mockProvider;
  if (which === "anthropic") {
    if (isDirectZaiEndpoint(env("ANTHROPIC_BASE_URL"))) throw new AIUserError(zaiPlanNotice);
    if (!env("ANTHROPIC_API_KEY")) throw new AIUserError("The AI key isn't set up yet. Add ANTHROPIC_API_KEY to web/.env.local and restart the app.");
    return anthropicProvider();
  }

  const preset = PRESETS[which];
  if (!preset) throw new AIUserError(`AI_PROVIDER=${which} isn't a known setting. Use mock, anthropic, groq, gemini, openrouter, ollama or openai-compatible.`);
  const baseUrl = env("AI_BASE_URL") || preset.baseUrl;
  const model = env("AI_MODEL") || preset.model;
  const apiKey = (which === "openrouter" && baseUrl === preset.baseUrl && env("OPENROUTER_API_KEY")) || env("AI_API_KEY") || undefined;
  if (!baseUrl) throw new AIUserError("Set AI_BASE_URL in web/.env.local, for example https://api.groq.com/openai/v1.");
  if (!model) throw new AIUserError(`Set AI_MODEL in web/.env.local. ${preset.label} needs a model name.`);
  if (!apiKey && !preset.keyOptional) throw new AIUserError("The AI key isn't set up yet. Add AI_API_KEY to web/.env.local and restart the app.");
  return openAICompatibleProvider({ name: which, baseUrl, model, apiKey });
}

// ---------- high-level helpers used by the app ----------

/** A record of what happened inside one helper, for the test script. Optional everywhere. */
export type Trace = { calls: number; firstProblems: string[]; finalProblems: string[]; repaired: boolean; fitted: boolean };
export const newTrace = (): Trace => ({ calls: 0, firstProblems: [], finalProblems: [], repaired: false, fitted: false });

const usableIdeas = (ideas: Proposal[]) => ideas.filter((p) => p.title.trim() && p.title !== "Untitled" && p.hook.trim());

/** Three ideas. If the answer is short or incomplete, the model is asked once to fix it. */
export async function proposeIdeas(ai: AIProvider, idea: string, previous: Proposal[] = [], feedback = "", trace?: Trace, sources?: string): Promise<Proposal[]> {
  const prompt = ideasPrompt(idea, previous, feedback, sources);
  const ask = (p: string) => { if (trace) trace.calls++; return ai.json({ kind: "ideas", idea, prompt: p }); };

  const raw = await ask(prompt);
  let ideas = normalizeProposals(raw);
  const problems = ideaProblems(ideas);
  if (trace) trace.firstProblems = problems;
  if (problems.length) {
    if (trace) trace.repaired = true;
    const fixed = normalizeProposals(await ask(repairPrompt(prompt, raw, problems)));
    if (ideaProblems(fixed).length < problems.length) ideas = fixed; // only if it really is better
  }
  if (trace) trace.finalProblems = ideaProblems(ideas);
  return usableIdeas(ideas);
}

/**
 * The outline and script. Checked against the lesson rules; if it breaks any, the model is told exactly what and
 * asked once to fix it; then the voiceover length is fitted, and anything still over a limit is trimmed in code.
 */
export async function writePlan(ai: AIProvider, input: PlanPromptInput, trace?: Trace): Promise<Plan | null> {
  const title = input.proposal.title ?? "Untitled lesson";
  const prompt = planPrompt(input);
  const ask = (p: string) => { if (trace) trace.calls++; return ai.json({ kind: "plan", title, screens: input.screens, settings: input.settings, prompt: p }); };

  const raw = await ask(prompt);
  let plan = normalizePlan(raw, title);
  const screens = input.screens ?? [];
  const checkScreens = (candidate: Plan) => screenProblems(candidate.sections, screens.length, input.keepOrder);
  const score = (candidate: Plan) => planScore(candidate, input.settings) + checkScreens(candidate).length * MAX_SLIDES;
  const problems = plan ? [...checkScreens(plan), ...planProblems(plan, input.settings)] : ["Your answer was not the lesson JSON in the expected shape."];
  if (trace) trace.firstProblems = problems;
  if (problems.length) {
    if (trace) trace.repaired = true;
    const fixed = normalizePlan(await ask(repairPrompt(prompt, raw, problems)), title);
    if (fixed && (!plan || score(fixed) < score(plan))) plan = fixed; // only if it really is better
  }
  if (!plan || plan.sections.length < 2) return null;
  if (checkScreens(plan).length) {
    const sections = completeScreenPlan(plan.sections, screens, input.keepOrder);
    if (sections.length > MAX_SLIDES) throw new AIUserError("The outline left no room for all your screenshots. Try writing it again.");
    plan = { ...plan, sections, assumptions: ["The writer missed a screen or its order. Check the screenshot steps and timing.", ...(plan.assumptions ?? [])] };
  }

  if (!scriptFits(plan.sections, input.settings)) {
    if (trace) { trace.fitted = true; trace.calls++; }
    const answer = await ai.json({ kind: "fit", sections: plan.sections, prompt: fitPrompt(plan.sections, input.settings, input.sources) });
    const fitted = { ...plan, sections: applyFit(plan.sections, answer) };
    const target = targetWords(input.settings, plan.sections.length);
    const distance = (candidate: Plan) => Math.abs(totalWords(candidate) - target);
    // A length pass must improve timing without introducing new script problems.
    const prior = new Set(planProblems(plan, input.settings));
    if (distance(fitted) < distance(plan) && planProblems(fitted, input.settings).every(p => prior.has(p))) {
      plan = fitted;
    }
  }
  // Only the author may choose a different narrator for an individual slide.
  for (const section of plan.sections) delete section.speaker;
  plan = clampPlan(plan);
  if (trace) trace.finalProblems = planProblems(plan, input.settings);
  return plan;
}

export const totalWords = (p: Plan) => p.sections.reduce((a, s) => a + words(s.narration), 0);

/** Asks the AI to change one slide. Returns the proposed slide, or null if the answer was unusable. */
export async function reviseSlide(ai: AIProvider, input: RevisePromptInput): Promise<Section | null> {
  const ask = (prompt: string) => ai.json({ kind: "revise", section: input.section, instruction: input.instruction, selectedText: input.selectedText, prompt });
  let revised = normalizeRevision(await ask(revisePrompt(input)), input.section);
  if (!revised) revised = normalizeRevision(await ask(`${revisePrompt(input)}\n\nReply with only ONE JSON object for the slide. No other text.`), input.section);
  if (!revised) return null;
  return clampPlan({ title: "", objective: "", sections: [revised] }).sections[0]; // never let an edit break the design limits
}

/** Where the thing to point at is in a screenshot, as a box of fractions, or null when the AI can't clearly see it. */
export async function locateTarget(ai: AIProvider, shot: { capture: string; point: string }, image: AIImage): Promise<Box | null> {
  return parseTarget(await ai.json({ kind: "locate", prompt: locatePrompt(shot), image }));
}

/** A second, separate look at a finished lesson: every specific claim that none of the author's sources says. Throws if the AI can't be reached. */
export async function checkClaims(ai: AIProvider, input: VerifyInput): Promise<Claim[]> {
  return parseClaims(await ai.json({ kind: "verify", prompt: verifyPrompt(input) }), input.slides.length);
}

/** What one screenshot shows and what to click on it, read by the AI. Always returns something, even if it saw little. */
export async function readScreen(ai: AIProvider, image: AIImage, note?: string): Promise<Pick<Screen, "shows" | "click" | "box">> {
  const raw = await ai.json({ kind: "describe", prompt: describePrompt({ note }), image });
  const reading = parseScreenReading(raw);
  if (!reading.shows && !reading.click) throw new AIUserError("Describe what happens here, or try reading the screen again.");
  return reading;
}

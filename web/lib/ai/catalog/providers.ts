import { AIUserError } from "../errors";
import { isDirectZaiEndpoint, zaiPlanNotice, zaiPlanId, zaiPlanBase, zaiPlanGuide } from "../zai-plan";

export type CatalogProvider = {
  id: string;
  name: string;
  base: string;
  keys: string[];
  prices: string;
  metadata?: string;
};

const providers: CatalogProvider[] = [
  {
    id: "ollama",
    name: "Ollama (local)",
    base: "http://127.0.0.1:11434/v1",
    keys: [],
    prices: "https://ollama.com/pricing",
  },
  {
    id: "ollama-cloud",
    name: "Ollama Cloud",
    base: "https://ollama.com/v1",
    keys: ["OLLAMA_CLOUD_API_KEY", "OLLAMA_API_KEY"],
    prices: "https://ollama.com/pricing",
  },
  {
    id: "groq",
    name: "Groq",
    base: "https://api.groq.com/openai/v1",
    keys: ["GROQ_API_KEY"],
    prices: "https://groq.com/pricing",
  },
  {
    id: "mistral",
    name: "Mistral",
    base: "https://api.mistral.ai/v1",
    keys: ["MISTRAL_API_KEY"],
    prices: "https://docs.mistral.ai/inference/pricing",
  },
  {
    id: "meta",
    name: "Meta",
    base: "https://api.meta.ai/v1",
    keys: ["META_MUSE_API_KEY", "META_MODEL_API_KEY", "META_API_KEY"],
    prices: "https://dev.meta.ai/docs/pricing-rate-limits",
  },
  {
    id: zaiPlanId,
    name: "Z.AI Coding Plan",
    base: zaiPlanBase,
    keys: ["ZAI_CODING_PLAN_API_KEY", "ZAI_API_KEY"],
    prices: zaiPlanGuide,
  },
  {
    id: "opencode-go",
    name: "OpenCode Go",
    base: "https://opencode.ai/inference/go/v1",
    keys: ["OPENCODE_GO_API_KEY", "OPENCODE_GO_API_KEY_2"],
    prices: "https://opencode.ai/docs/go/",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    base: "https://openrouter.ai/api/v1",
    keys: ["OPENROUTER_API_KEY"],
    prices: "https://openrouter.ai/models",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    base: "https://api.anthropic.com/v1",
    keys: ["ANTHROPIC_API_KEY"],
    prices: "https://platform.claude.com/docs/en/about-claude/pricing",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    base: "https://generativelanguage.googleapis.com/v1beta",
    keys: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"],
    prices: "https://ai.google.dev/gemini-api/docs/pricing",
    metadata: "google",
  },
  {
    id: "openai",
    name: "OpenAI",
    base: "https://api.openai.com/v1",
    keys: ["OPENAI_API_KEY"],
    prices: "https://openai.com/api/pricing/",
  },
];

export function credential(p: CatalogProvider): string | undefined {
  for (const k of p.keys) {
    const value = process.env[k]?.trim();
    if (value) return value;
  }
  if (p.id === zaiPlanId) return undefined;
  // Legacy generic keys belong only to the explicitly configured endpoint.
  if (
    process.env.AI_PROVIDER === p.id &&
    (!process.env.AI_BASE_URL || process.env.AI_BASE_URL === p.base || p.id === "openai-compatible")
  ) {
    return process.env.AI_API_KEY?.trim() || undefined;
  }
}

export function configuredProviders() {
  const list = providers.filter(p => p.id === "ollama"
    ? process.env.AI_PROVIDER === "ollama" || process.env.NODE_ENV === "development"
    : credential(p));
  if (
    process.env.AI_PROVIDER === "openai-compatible" &&
    process.env.AI_BASE_URL &&
    process.env.AI_API_KEY &&
    !isDirectZaiEndpoint(process.env.AI_BASE_URL)
  ) {
    list.push({
      id: "openai-compatible",
      name: "Custom endpoint",
      base: process.env.AI_BASE_URL.replace(/\/$/, ""),
      keys: ["AI_API_KEY"],
      prices: "",
    });
  }
  return list.map((p) =>
    p.id === "ollama" && process.env.AI_PROVIDER === "ollama" && process.env.AI_BASE_URL
      ? { ...p, base: process.env.AI_BASE_URL.replace(/\/$/, "") }
      : p,
  );
}

export function requireProvider(id: string) {
  if (id === "zai") throw new AIUserError(zaiPlanNotice);
  const provider = configuredProviders().find((p) => p.id === id);
  if (!provider) throw new Error("This writing provider is no longer configured.");
  if (isDirectZaiEndpoint(provider.base) && !(provider.id === zaiPlanId && provider.base === zaiPlanBase))
    throw new AIUserError(zaiPlanNotice);
  return provider;
}

export function apiHeaders(p: CatalogProvider): Record<string, string> {
  const key = credential(p);
  if (!key) return {};
  if (p.id === "gemini") return { "x-goog-api-key": key };
  if (p.id === "anthropic") return { "x-api-key": key, "anthropic-version": "2023-06-01" };
  return { Authorization: `Bearer ${key}` };
}

import { isDirectZaiEndpoint, zaiPlanNotice, zaiPlanId, zaiPlanBase } from "./zai-plan";
// Any service that speaks the OpenAI-style chat API: Groq, Google Gemini, OpenRouter, Ollama and many more.
// Plain fetch, no extra library. Turned on with AI_PROVIDER=groq (or gemini, openrouter, ollama, openai-compatible).
import { AIUserError } from "@/lib/ai/errors";
import { extractJson } from "@/lib/ai/json";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";

const SYSTEM = "You write short educational micro-lessons. Reply with only the JSON the user asks for: no explanation, no markdown fences.";
const SYSTEM_LOCATE = "You find things in screenshots. Reply with only the JSON the user asks for: no explanation, no markdown fences.";
const TIMEOUT_MS = 120_000;

/** JSON mode only allows an object at the top. Prompts that ask for a list get it wrapped, then unwrapped here. */
const WRAP: Partial<Record<AIRequest["kind"], string>> = {
  ideas: `\n\nBecause your reply must be a JSON object, wrap the list like this: {"items": [ ...the list... ]}.`,
  fit: `\n\nBecause your reply must be a JSON object, wrap the list like this: {"items": [ ...the list... ]}.`,
};

export function unwrapItems(json: unknown): unknown {
  if (json && typeof json === "object" && !Array.isArray(json)) {
    const items = (json as { items?: unknown }).items;
    if (Array.isArray(items)) return items;
  }
  return json;
}

/** The service answered, but the answer was unusable (malformed or cut off). Worth asking again once. */
class BadOutput extends Error {}

type Config = { name: string; baseUrl: string; model: string; apiKey?: string; headers?: Record<string, string>; fetcher?: typeof fetch; retryDelayMs?: number };
type ChatResponse = {
  choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};
type CallOptions = { signal?: AbortSignal };

export function openAICompatibleProvider(cfg: Config): AIProvider {
  if (cfg.name === zaiPlanId ? cfg.baseUrl !== zaiPlanBase : isDirectZaiEndpoint(cfg.baseUrl)) throw new AIUserError(zaiPlanNotice);
  const doFetch = cfg.fetcher ?? fetch;
  const url = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  const post = (body: Record<string, unknown>, signal?: AbortSignal) =>
    doFetch(url, {
      method: "POST",
      redirect: "error",
      headers: { ...cfg.headers, "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
    });

  async function once(req: AIRequest, options?: CallOptions): Promise<unknown> {
    const asked = req.prompt + (WRAP[req.kind] ?? "");
    const messages = [
      { role: "system", content: "image" in req ? SYSTEM_LOCATE : SYSTEM },
      // With a picture, the message is a list: the picture, then the words.
      { role: "user", content: "image" in req ? [{ type: "image_url", image_url: { url: `data:${req.image.mime};base64,${req.image.base64}` } }, { type: "text", text: asked }] : asked },
    ];
    // JSON mode and a low temperature keep the answers well-formed; a few services reject them, so retry once without.
    const plain = { model: cfg.model, messages };
    const full = { ...plain, temperature: 0.4, response_format: { type: "json_object" } };

    let res: Response;
    try {
      res = await post(full, options?.signal);
      if (res.status === 400) res = await post(plain, options?.signal);
      // Free services sometimes answer "overloaded" for a moment. One short wait and retry clears most of them.
      if ([500, 502, 503, 504].includes(res.status)) {
        await new Promise((r) => setTimeout(r, cfg.retryDelayMs ?? 2000));
        res = await post(full, options?.signal);
      }
    } catch (e) {
      if (e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError")) {
        if (options?.signal?.aborted) throw e;
        throw new AIUserError("The AI took too long to answer. Try again.");
      }
      throw new AIUserError("Couldn't reach the AI service. Check your internet connection and AI_BASE_URL.");
    }

    if (!res.ok) throw statusError(res.status, cfg);

    const data = (await res.json().catch(() => ({}))) as ChatResponse;
    const choice = data.choices?.[0];
    if (data.usage) console.info(`[ai] ${req.kind} ${cfg.name}/${cfg.model} in=${data.usage.prompt_tokens ?? "?"} out=${data.usage.completion_tokens ?? "?"}`);

    if (choice?.finish_reason === "length") throw new BadOutput("The AI's answer was cut off before it finished.");
    if (choice?.finish_reason === "content_filter") throw new AIUserError("The AI declined to write this. Try rewording your idea.");

    // Some reasoning models put their thinking inside the answer.
    const text = (choice?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
    const json = extractJson(text);
    if (json === undefined) {
      console.warn(`[ai] ${req.kind} ${cfg.name}/${cfg.model} returned invalid JSON (${text.length} chars)`);
      throw new BadOutput("The AI's answer wasn't valid JSON.");
    }
    return unwrapItems(json);
  }

  return {
    name: cfg.name,
    async json(req, options) {
      try {
        return await once(req, options);
      } catch (e) {
        if (!(e instanceof BadOutput)) throw e;
        return once(req, options); // a second try often comes out well-formed; if not, the error reaches the caller
      }
    },
  };
}

function statusError(status: number, cfg: Config): Error {
  if (status === 401 || status === 403) return new AIUserError("The provider rejected this request. Check your account access or choose another writing model.");
  if (status === 404) return new AIUserError(`The AI model "${cfg.model}" wasn't found. Refresh the catalog and choose another writing model.`);
  if (status === 429) return new AIUserError("The provider’s usage limit was reached. Try again later or choose another writing model.");
  if (status === 503) return new AIUserError("The AI service is overloaded right now. Wait a minute and try again, or choose another writing model.");
  return new Error(`The AI service returned an error (${status}).`);
}

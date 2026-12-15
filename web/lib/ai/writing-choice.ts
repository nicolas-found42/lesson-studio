import { checkZaiPlanOwner } from "./zai-plan";
import { getProvider } from "./provider";
import { aiLabel } from "@/lib/events";
import { getSession } from "@/lib/sqlite/server";
import { activeProfile } from "@/lib/config";
import { AIUserError } from "./errors";
import { listModels } from "./catalog/list";
import { requireProvider } from "./catalog/providers";
import { selectedWriter } from "./catalog/writer";

export async function writingProfile() {
  const { profile } = await getSession();
  if (!activeProfile(profile)) {
    throw new AIUserError("Sign in with an active account to use writing models.");
  }
  return profile;
}

export async function writingProvider(lessonId: string) {
  const { id, writing_model: choice } = await writingProfile();
  if (!choice) return { ai: getProvider(), label: aiLabel() };
  try {
    checkZaiPlanOwner(choice.provider, id);
    const provider = requireProvider(choice.provider);
    const model = (await listModels(provider.id)).find((m) => m.id === choice.model);
    if (model) return { ai: selectedWriter(provider, model, lessonId), label: `${provider.name} · ${model.id}` };
  } catch (error) {
    if (error instanceof AIUserError) throw error;
    throw new AIUserError(
      "Couldn’t load your selected writing provider. Retry or choose another in Profile → Writing model.",
    );
  }
  throw new AIUserError("Your selected model is unavailable. Choose another in Profile → Writing model.");
}

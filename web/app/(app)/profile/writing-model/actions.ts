"use server";
import { checkZaiPlanOwner } from "@/lib/ai/zai-plan";
import { revalidatePath } from "next/cache";
import { database } from "@/lib/sqlite/database";
import { writingProfile } from "@/lib/ai/writing-choice";
import { listModels } from "@/lib/ai/catalog/list";
import type { Choice } from "@/lib/ai/catalog/types";

export async function fetchModels(provider: string, refresh = false) {
  try {
    const profile = await writingProfile();
    checkZaiPlanOwner(provider, profile.id);
    return { models: await listModels(provider, refresh) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn’t load the catalog." };
  }
}

export async function saveWritingModel(choice: Choice | null) {
  try {
    const profile = await writingProfile();
    if (choice) checkZaiPlanOwner(choice.provider, profile.id);
    if (choice && !(await listModels(choice.provider)).some((m) => m.id === choice.model))
      return { error: "That model is no longer listed." };
    database().prepare("UPDATE accounts SET writing_model=? WHERE id=?").run(
      choice ? JSON.stringify({provider:choice.provider,model:choice.model}) : null,profile.id);
    revalidatePath("/profile");
    revalidatePath("/profile/writing-model");
    return { saved: true };
  } catch {
    return { error: "Couldn’t confirm this model. Reload its catalog and try again." };
  }
}

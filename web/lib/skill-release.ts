import { MAX_PER_REFERENCE, type Reference } from "./references";

export type Release = { workspace: string; skill: string; version: string; hash: string };

export function releaseInfo(input: unknown): Release | null {
  if (!input || typeof input !== "object") return null;
  const { workspace, skill, version, hash } = input as Release;
  const valid = [workspace, skill, version, hash].every(s => typeof s === "string" && /^[a-z0-9_.:-]{1,160}$/i.test(s));
  return valid ? { workspace, skill, version, hash } : null;
}

// A local copy of a Skill Swap skill-detail response. Never import a draft, author list or credentials.
export function readRelease(raw: string): Reference | null {
  try {
    const { skill, versions } = JSON.parse(raw);
    if (skill?.withdrawn !== false || !Array.isArray(versions)) return null;
    const current = versions.find(v => v?.id === skill.latestVersion && v.skillId === skill.id && v.state === "approved");
    if (!current || current.revocation) return null;
    const release = releaseInfo({ workspace: skill.workspaceId, skill: skill.id, version: current.id, hash: current.hash });
    const { name, description, instructions } = current.content;
    if (!release || typeof name !== "string" || !name.trim() || typeof description !== "string" ||
        typeof instructions !== "string" || !instructions.trim() || instructions.length > MAX_PER_REFERENCE) return null;
    return { id: crypto.randomUUID(), kind: "skill", name: name.slice(0, 80), detail: description.slice(0, 200), text: instructions, release };
  } catch {
    return null;
  }
}

import { expect, it } from "vitest";
import JSZip from "jszip";
import { readReferenceFile } from "./references-read";
import { combineReferences, MAX_ENTRY_BYTES } from "./references";

async function archive(zip: JSZip) {
  const data = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
  return readReferenceFile(new File([data], "lesson.skill"));
}

it("keeps skill keywords and plugin facts without sharing unrelated manifest fields", async () => {
  const result = await archive(new JSZip()
    .file("module/.claude-plugin/plugin.json", JSON.stringify({ name: "Editing", description: "Edit drafts", keywords: ["grammar"], environment: "ignore" }))
    .file("module/SKILL.md", "---\nname: Proof\ndescription: Review drafts\nkeywords: spelling\n---\nCheck each word.")
    .file("module/.git/config.txt", "ignore"));
  if ("error" in result) throw Error(result.error);
  const { text } = combineReferences(result.refs);
  expect(text).toContain("Edit drafts");
  expect(text).toContain("Keywords: grammar");
  expect(text).toContain("Keywords: spelling");
  expect(text).not.toContain("ignore");
});

it("stops reading an oversized compressed reference", async () => {
  const result = await archive(new JSZip().file("SKILL.md", "a".repeat(MAX_ENTRY_BYTES + 1)));
  expect(result).toHaveProperty("error");
});

it("imports only the approved current Skill Swap release, without unrelated workspace data", async () => {
  const skill = { id: "s", workspaceId: "w", latestVersion: "v", withdrawn: false, ownerName: "Private" };
  const version = { id: "v", skillId: "s", state: "approved", hash: "h",
    content: { name: "Summarize", description: "Meeting notes", instructions: "Check dates." } };
  const read = (v = version, s = skill) => readReferenceFile(new File([JSON.stringify({ skill: s, versions: [v] })], "skill.json"));
  const result = await read();
  expect(result).toMatchObject({ refs: [{ name: "Summarize", text: "Check dates.", release: { version: "v", skill: "s", workspace: "w", hash: "h" } }] });
  expect(JSON.stringify(result)).not.toContain("Private");
  for (const state of ["pending", "blocked", "revoked"]) expect(await read({ ...version, state })).toHaveProperty("error");
  expect(await read(version, { ...skill, withdrawn: true })).toHaveProperty("error");
  expect(await read({ ...version, skillId: "other" })).toHaveProperty("error");
});

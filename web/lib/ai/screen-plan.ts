import type { Section } from "./prompts";
import type { Screen } from "../screens";

export function screenProblems(sections: Section[], count: number, keepOrder = false): string[] {
  const order = sections.slice(1, -1).flatMap(s => s.screen ? [s.screen] : []);
  if (sections[0]?.screen || sections.at(-1)?.screen || order.length !== count ||
    new Set(order).size !== count || order.some(n => n > count)) {
    return [`Use each of the ${count} numbered screens exactly once, between the opening and the recap.`];
  }
  if (keepOrder && order.some((n, i) => n !== i + 1)) return ["Keep the screenshots in the author's numbered order."];
  return [];
}

// Move narration with its picture. For missing steps use only the author's confirmed words.
export function completeScreenPlan(sections: Section[], screens: Screen[], keepOrder = false): Section[] {
  const remaining = new Map(screens.map((screen, i) => [i + 1, screen]));
  const steps: Section[] = [];
  const result = sections.map((section, i) => {
    if (i > 0 && i < sections.length - 1 && section.screen && remaining.delete(section.screen)) {
      steps.push(section);
      return section;
    }
    const plain = { ...section };
    delete plain.screen;
    delete plain.caption;
    return plain;
  });
  for (const [screen, s] of remaining) {
    const description = s.note || s.shows || s.click || `Screen ${screen}`;
    steps.push({ screen, design: "bullets", points: [], heading: s.shows || description, narration: description, caption: description });
  }
  if (keepOrder) steps.sort((a, b) => Number(a.screen) - Number(b.screen));
  let next = 0;
  for (let i = 1; i < result.length - 1; i++) {
    if (result[i].screen) result[i] = steps[next++];
  }
  result.splice(result.length - 1, 0, ...steps.slice(next));
  return result;
}

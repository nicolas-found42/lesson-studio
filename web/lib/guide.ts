import type { Plan, Section } from "./ai/prompts";
import { DESIGNS } from "./designs";

// A layout switch can leave previous bullets, cards or unused fields on the same section.
function instructions(s: Section) {
  if (s.design === "cover") return [];
  if (s.design === "bullets") return s.points.slice(0, 5);
  const { roles, units } = DESIGNS[s.design];
  return (s.cards ?? []).slice(0, units).flatMap(c => {
    if (s.design === "steps") return [c.body || c.title];
    return [c.title, roles.body && c.body, ...(roles.items ? (c.items ?? []).slice(0, roles.items.count) : []), roles.tag && c.tag];
  });
}

/** Plain text keeps author-supplied content inert, including links and markup copied into notes. */
export function guide(plan: Plan) {
  const steps = plan.sections.map((s, i) => {
    const subtitle = s.design === "cover" ? s.subtitle || s.points[0] : s.subtitle;
    return [`${i + 1}. ${s.heading}`, subtitle, ...instructions(s).filter(Boolean).map(t => "• " + t),
      s.narration, s.design === "checklists" && s.note].filter(Boolean).join("\n");
  });
  return [plan.title, plan.objective, ...steps].filter(Boolean).join("\n\n") + "\n";
}

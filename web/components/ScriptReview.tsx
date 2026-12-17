import { useState } from "react";
import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { scriptChecks } from "@/lib/script-review";

const button = "inline-flex min-h-10 items-center gap-1 rounded-lg px-2 font-semibold text-blue-deep hover:bg-blue-soft focus-visible:outline-2 disabled:text-muted disabled:opacity-50 disabled:hover:bg-transparent";

export default function ScriptReview({ notes }: { notes: string[] }) {
  const [position, setIndex] = useState(0);
  const checks = scriptChecks(notes);
  const index = Math.min(position, checks.length - 1);
  const check = checks[index];
  if (!check) return null;

  return (
    <section aria-label="Script review" className="min-w-0 rounded-2xl border border-[#f3d998] bg-[#fff6df] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#704500]">
          <ListChecks size={20} aria-hidden="true" />
          Before you approve
        </h3>
        {checks.length > 1 && (
          <div className="flex items-center justify-between gap-1 rounded-xl bg-white px-1 max-sm:grow">
            <button type="button" className={button} disabled={index === 0} onClick={() => setIndex(index - 1)}>
              <ChevronLeft size={16} aria-hidden="true" /> Previous
            </button>
            <span className="whitespace-nowrap text-xs font-semibold tabular-nums">{index + 1} of {checks.length}</span>
            <button type="button" className={button} disabled={index === checks.length - 1} onClick={() => setIndex(index + 1)}>
              Next <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <p className="mt-2 text-muted">These checks refer to the original draft. Slide numbers may change as you edit.</p>
      <div aria-live="polite" aria-atomic="true" className="mt-3 grid gap-1.5 leading-relaxed wrap-anywhere">
        <span className="sr-only">Check {index + 1} of {checks.length}</span>
        <p className="font-semibold">
          {check.slide && <span className="mr-2 inline-block rounded-md bg-[#ffebbb] px-2 py-0.5 text-xs font-bold text-[#704500]">Original slide {check.slide}</span>}
          {check.detail}
        </p>
        {check.reason && <p>{check.reason}</p>}
        <p className="text-muted">{check.action}</p>
      </div>
    </section>
  );
}

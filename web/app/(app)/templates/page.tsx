import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import DeleteTemplateButton from "@/components/DeleteTemplateButton";
import Slide from "@/components/slide/Slide";
import TemplateCardActions from "@/components/TemplateCardActions";
import { TopBar } from "@/components/ui";
import { normalizeSection } from "@/lib/ai/prompts";
import { listTemplates } from "@/lib/templates";
import { DEFAULT_THEME } from "@/lib/theme";

const COVER = normalizeSection({ design: "cover", heading: "Your brand lesson", points: ["A short subtitle"], narration: "" });

const Badge = () => <span className="rounded-full bg-blue px-2.5 py-0.5 text-xs font-semibold text-white">Default for new lessons</span>;

async function Templates() {
  const { templates } = await listTemplates();
  const anyDefault = templates.some((t) => t.isDefault);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Templates</h1>
          <p className="max-w-xl text-muted">A template is your brand on every slide and video: colours, fonts, logo and footer. New lessons start with your default; change it on any lesson&apos;s Slides step.</p>
        </div>
        <Link href="/templates/new" className="inline-flex items-center gap-2 rounded-2xl bg-blue px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-deep"><Plus size={18} aria-hidden /> New template</Link>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2">
        <li className="grid gap-3 rounded-3xl border border-line p-4">
          <div className="overflow-hidden rounded-xl border border-line"><Slide content={COVER} theme={DEFAULT_THEME} /></div>
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold">Found42</p>
              {!anyDefault && <Badge />}
            </div>
            <p className="text-xs text-muted">Built in. It can&apos;t be changed, but you can make a copy and edit that.</p>
            <TemplateCardActions id="builtin" isDefault={!anyDefault} />
          </div>
        </li>
        {templates.map((t) => (
          <li key={t.id} className="grid gap-3 rounded-3xl border border-line p-4">
            <div className="overflow-hidden rounded-xl border border-line"><Slide content={COVER} theme={t.theme} /></div>
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold [overflow-wrap:anywhere]">{t.name}</p>
                {t.isDefault && <Badge />}
              </div>
              <p className="text-xs text-muted">{t.source === "pptx" ? "From a PowerPoint" : "Made here"}</p>
              <div className="flex flex-wrap items-start gap-2">
                <TemplateCardActions id={t.id} isDefault={t.isDefault} />
                <Link href={`/templates/${t.id}`} className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft">Edit</Link>
                <DeleteTemplateButton id={t.id} name={t.name} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      {templates.length === 0 && <p className="text-sm text-muted">You haven&apos;t made a template yet. Choose “New template” to set up your brand, import it from a PowerPoint, or make a copy of Found42 to start from.</p>}
    </>
  );
}

export default function TemplatesPage() {
  return (
    <div className="grid gap-6">
      <TopBar back="/profile" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[28px] bg-blue-soft" />}>
        <Templates />
      </Suspense>
    </div>
  );
}

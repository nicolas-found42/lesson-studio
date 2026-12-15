import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { signOut } from "@/app/(auth)/actions";
import TourAgainButton from "@/components/TourAgainButton";
import Slide from "@/components/slide/Slide";
import { Progress, TopBar } from "@/components/ui";
import { normalizeSection } from "@/lib/ai/prompts";
import { listTemplates } from "@/lib/templates";
import { DEFAULT_THEME } from "@/lib/theme";
import { loadUsage } from "@/lib/usage";
import { displayName, getSession } from "@/lib/sqlite/server";

const COVER = normalizeSection({ design: "cover", heading: "Your brand lesson", points: ["A short subtitle"], narration: "" });

function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid content-start gap-4 rounded-3xl border border-line p-5" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const linkBtn = "rounded-xl border border-line px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft";

async function Account() {
  const [{ user, profile }, usage, { templates }] = await Promise.all([getSession(), loadUsage(), listTemplates()]);
  const name = displayName(profile, user?.email);
  const theme = templates.find((t) => t.isDefault)?.theme ?? DEFAULT_THEME;
  const defaultName = templates.find((t) => t.isDefault)?.name ?? "Found42 (built in)";

  return (
    <>
      <div className="flex items-center gap-4">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-blue text-2xl font-bold text-white" aria-hidden>
          {name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere]">{name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="[overflow-wrap:anywhere]">{user?.email}</span>
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <Card title="Today" action={<Link href="/usage" className={linkBtn}>See usage</Link>}>
            {usage ? (
              <>
                <p className="text-lg font-bold">{usage.label}</p>
                <Progress label="Daily video allowance used" pct={usage.pct} />
                <p className="text-xs text-muted">Resets at midnight UTC. Only videos that were queued or finished count; failed ones don&apos;t.</p>
              </>
            ) : (
              <p className="text-sm text-muted">Sign in to see your usage.</p>
            )}
          </Card>

          <Card title="Writing model" action={<Link href="/profile/writing-model" className={linkBtn}>Choose model</Link>}>
            <p className="text-sm">{profile?.writing_model ? profile.writing_model.provider + " · " + profile.writing_model.model : "Server default"}</p>
          </Card>

          <Card title="Coming soon">
            <ul className="grid gap-2 text-sm text-muted">
              {["Default voice and captions for new lessons", "Connect Google Drive to export videos"].map((x) => (
                <li key={x} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f1f3f7] px-4 py-3">
                  <span>{x}</span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold">Coming soon</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <Card title="Slide templates" action={<Link href="/templates" className={linkBtn}>Manage templates</Link>}>
            <div className="overflow-hidden rounded-xl border border-line"><Slide content={COVER} theme={theme} /></div>
            <p className="text-sm"><span className="text-muted">New lessons start with</span> <strong>{defaultName}</strong></p>
          </Card>

        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form action={signOut}>
          <button className="rounded-2xl border border-line px-5 py-3 text-sm font-bold transition hover:bg-blue-soft">Sign out</button>
        </form>
        <TourAgainButton />
      </div>
    </>
  );
}

export default function Profile() {
  return (
    <div className="grid max-w-4xl gap-6">
      <TopBar back="/" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[28px] bg-blue-soft" />}>
        <Account />
      </Suspense>
    </div>
  );
}

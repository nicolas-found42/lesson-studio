import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import FirstVisit from "@/components/FirstVisit";
import { TopBar } from "@/components/ui";
import { HomeLessons } from "@/components/MyLessons";
import { loadLessons } from "@/lib/lessons";
import { displayName, getSession } from "@/lib/sqlite/server";

/**
 * The home page. A person with no lessons gets a welcome that says what this does and how it works, with one button;
 * after their first lesson they get their lessons, with the "make your next lesson" strip.
 */
async function Home() {
  const [{ user, profile }, lessons] = await Promise.all([getSession(), loadLessons()]);
  const name = displayName(profile, user?.email);
  const first = lessons.length === 0;

  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-blue text-lg font-bold text-white" aria-hidden>
            {name.charAt(0).toUpperCase()}
          </span>
          <div>
            <p className="text-xs text-muted">{first ? "Welcome" : "Welcome back"}</p>
            <h1 className="text-xl font-extrabold [overflow-wrap:anywhere]">{first ? `Hi, ${name}` : name}</h1>
          </div>
        </div>
        <TopBar />
      </header>

      {first ? (
        <FirstVisit videosPerDay={profile?.daily_render_limit ?? 3} />
      ) : (
        <>
          <section className="flex flex-col gap-4 rounded-3xl bg-blue-soft p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold">Make your next lesson</h2>
              <p className="text-sm text-muted">Describe a topic and get three lesson ideas.</p>
            </div>
            <Link
              href="/new"
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-blue px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-deep"
            >
              <Plus size={18} /> New lesson
            </Link>
          </section>
          <HomeLessons lessons={lessons} />
        </>
      )}
    </>
  );
}

export default function Dashboard() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-blue-soft" />}>
        <Home />
      </Suspense>
    </div>
  );
}

import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { Cover, TopBar } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import ContinueLink from "@/components/ContinueLink";
import IdeaStep from "@/components/IdeaStep";
import LaterWorkNote from "@/components/LaterWorkNote";
import LessonStatus from "@/components/LessonStatus";
import { LessonWorkProvider } from "@/components/LessonWork";
import LessonTabs from "@/components/LessonTabs";
import OutlineEditor from "@/components/OutlineEditor";
import OutlineSetup from "@/components/OutlineSetup";
import { normalizeScreens } from "@/lib/screens";
import PastStep from "@/components/PastStep";
import PublishedStep from "@/components/PublishedStep";
import SlidesEditor from "@/components/SlidesEditor";
import VideoLibrary from "@/components/VideoLibrary";
import VideoStep from "@/components/VideoStep";
import type { VideoFacts } from "@/components/VideoDetails";
import { lessonProgressDetails } from "@/lib/lesson-progress";
import { stageLabel, type StepKey } from "@/lib/data";
import { hasReached, isStale, nextStep, openableStep } from "@/lib/lesson-steps";
import { loadLesson, loadLessonStatus, loadSlideExtras, loadVideoSummaries, loadVideos } from "@/lib/lessons";
import { listTemplates, themeForLesson } from "@/lib/templates";
import { DEFAULTS } from "@/lib/timing";

async function LessonDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string | string[] }> }) {
  const { id } = await params;
  const { step: stepParam } = await searchParams;
  const found = await loadLesson(id);
  if (!found) notFound();
  const { row, lesson } = found;
  const [status, theme, summaries] = await Promise.all([
    loadLessonStatus(row), themeForLesson(row.settings),
    hasReached(row.stage, "video") ? loadVideoSummaries(row.id) : [],
  ]);
  const settings = { ...DEFAULTS, ...(row.settings ?? {}) };
  const stage = row.stage; // the furthest step this lesson has reached; it only ever moves forward

  // Any step the lesson has reached can be opened with `?step=`. Anything else (typos, a step not reached yet) shows the current step.
  const viewing = openableStep(stepParam, stage);
  const shown: StepKey = viewing ?? stage;
  const base = `/lessons/${row.id}`;
  const hrefFor = (k: StepKey) => (k === stage ? base : `${base}?step=${k}`);
  const ahead = shown !== stage; // looking at a step the lesson has already passed

  const facts: VideoFacts = { chosenSeconds: settings.durationSec, speed: settings.speed, slides: row.plan?.sections.length ?? 0, template: theme.name };

  const staleCount = summaries.filter((v) => isStale(v.plan_rev, row.plan_rev)).length;
  const rendering = Boolean(status.videoRunning);

  let step: ReactNode;
  if (shown === "idea") {
    // Step 1: pick an idea (read-only once approved: everything else is built on it).
    const idea = row.idea ?? {};
    step = stage === "idea"
      ? <IdeaStep key={idea.round ?? 0} lessonId={row.id} prompt={idea.prompt ?? row.title} sources={idea.sources ?? ""} proposals={idea.proposals ?? []} />
      : <PastStep row={row} continueHref={base} />;
  } else if (shown === "outline") {
    // Step 2: set up the length first, then edit the written outline. Editable any time afterwards.
    step = !row.plan
      ? <OutlineSetup lessonId={row.id} title={row.title} durationSec={settings.durationSec} speed={settings.speed} screens={normalizeScreens(row.idea?.screens)} />
      : (
        <>
          <LaterWorkNote videoCount={summaries.length} staleCount={staleCount} rendering={rendering} videoHref={hrefFor("video")} />
          <OutlineEditor revision={row.plan_rev ?? 0} key={row.plan.rev ?? 0} lessonId={row.id} plan={row.plan} durationSec={settings.durationSec} speed={settings.speed} ahead={stage !== "outline"} />
        </>
      );
  } else if (shown === "slides" && row.plan) {
    // Step 3: edit the slides. Editable any time afterwards; videos already made are not changed.
    const [{ comments, versions }, { templates }] = await Promise.all([loadSlideExtras(row.id), listTemplates()]);
    step = (
      <>
        <LaterWorkNote videoCount={summaries.length} staleCount={staleCount} rendering={rendering} videoHref={hrefFor("video")} />
        <SlidesEditor revision={row.plan_rev ?? 0}
          lessonId={row.id} plan={row.plan} durationSec={settings.durationSec} speed={settings.speed} comments={comments} versions={versions}
          theme={theme} templates={templates.map((t) => ({ id: t.id, name: t.name }))} templateId={settings.templateId ?? null}
          ahead={stage !== "slides"}
        />
      </>
    );
  } else if (shown === "video" && row.plan) {
    // Step 4: choose the voice and make a video. `busy` covers queued, waiting and in-progress jobs.
    step = <VideoStep row={row} latest={summaries[0]} busy={rendering && status.now.kind !== "stalled"} theme={theme} videoCount={summaries.length} staleCount={staleCount} reviewHref={hrefFor("review")} slidesHref={hrefFor("slides")} />;
  } else if (shown === "review") {
    // Step 5: every video made, to watch and choose from.
    step = (
      <VideoLibrary
        lessonId={row.id} videos={await loadVideos(row.id, row.title)} approvedId={row.final_video_id === undefined && row.stage === "published" ? summaries[0]?.id ?? null : row.final_video_id ?? null} planRev={row.plan_rev}
        facts={facts} rendering={rendering} makeHref={hrefFor("video")}
      />
    );
  } else if (shown === "published") {
    // Step 6: the approved video.
    const videos = await loadVideos(row.id, row.title);
    const approved = row.final_video_id === undefined ? videos[0] ?? null : videos.find((v) => v.id === row.final_video_id) ?? null;
    step = <PublishedStep lessonId={row.id} current={!!row.plan_rev && row.plan_rev === approved?.plan_rev} video={approved} facts={facts} reviewHref={hrefFor("review")} />;
  } else {
    step = (
      <>
        <Cover lesson={lesson} large />
        <LessonTabs lesson={lesson} />
      </>
    );
  }

  const next = nextStep(shown);

  return (
    <LessonWorkProvider key={row.id}>
      <h1 className="max-w-3xl text-2xl font-extrabold leading-tight sm:text-3xl">{row.title}</h1>
      <LessonStatus {...status} lessonId={row.id} current={stage} viewing={viewing} details={lessonProgressDetails(row, lesson, theme.name, summaries)} />
      <AutoRefresh active={status.running || rendering} />
      <section id="lesson-work" tabIndex={-1} aria-label={`${stageLabel(shown)} workspace`} className="grid min-w-0 gap-6 scroll-mt-4">{step}</section>
      {ahead && next && <ContinueLink to={next} href={hrefFor(next)} />}
    </LessonWorkProvider>
  );
}

export default function LessonPage({ params, searchParams }: PageProps<"/lessons/[id]">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <TopBar back="/" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[28px] bg-blue-soft" />}>
        <LessonDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

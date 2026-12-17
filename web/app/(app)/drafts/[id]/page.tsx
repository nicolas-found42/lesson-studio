import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { authorReviews } from "@/lib/sqlite/server";
import { ReviewRoom } from "@/components/DraftReview";

async function Draft({ params }: PageProps<"/drafts/[id]">) {
  const { id } = await params;
  const reviews = await authorReviews();
  const draft = reviews.access(id);
  if (!draft) notFound();
  return <section className="grid gap-4">
    <Link className="text-sm font-bold text-blue" href={draft.owner ? `/lessons/${draft.lesson}?step=review` : "/"}>
      {draft.owner ? "Back to Review" : "Back to Home"}
    </Link>
    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Draft review</p>
    <h1 className="text-2xl font-extrabold">{draft.title}</h1>
    <ReviewRoom id={id} review={draft.review} lesson={draft.lesson} notes={reviews.notes(id)} />
    {draft.owner && <Link className="font-bold text-blue" href={`/lessons/${draft.lesson}?step=video`}>Edit the current script and voice</Link>}
  </section>;
}

export default function Page(props: PageProps<"/drafts/[id]">) {
  return <Suspense fallback={<p>Opening draft…</p>}><Draft {...props} /></Suspense>;
}

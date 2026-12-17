"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { reviewAction } from "@/app/(app)/drafts/actions";
import { fmt } from "@/lib/timing";

const button = "rounded-xl border border-line px-4 py-2 text-sm font-bold hover:bg-blue-soft disabled:opacity-50";

export function ShareDraft({ id, reviewer }: { id: string; reviewer?: { email: string; review: string } }) {
  const [error, action, busy] = useActionState(reviewAction, null);
  return (
    <details className="rounded-2xl border border-line px-4 py-3 text-sm">
      <summary className="cursor-pointer font-bold text-blue">{reviewer ? "Manage draft review" : "Share draft"}</summary>
      <form action={action} className="mt-3 grid gap-3" onSubmit={e => {
        if (reviewer && !confirm("End this review and permanently delete its comments?")) e.preventDefault();
      }}>
        <input type="hidden" name="video" value={id} />
        <input type="hidden" name="action" value={reviewer ? "close" : "share"} />
        {reviewer ? <>
          <input type="hidden" name="review" value={reviewer.review} />
          <p className="[overflow-wrap:anywhere]">Shared with {reviewer.email}. Approval or ending review removes access and comments.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href={`/drafts/${id}`} className="font-bold text-blue underline">Open comments</Link>
            <button className={button} disabled={busy}>End review</button>
          </div>
        </> : <>
          <p>One Studio account can watch and comment on this video from Home. They can save a copy. Your other videos and lesson files stay private. No email is sent.</p>
          <div className="flex flex-wrap gap-2">
            <input name="email" aria-label="Reviewer email" className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2" type="email" placeholder="Reviewer’s Studio email" required maxLength={254} />
            <button className={button} disabled={busy}>Share for review</button>
          </div>
        </>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </form>
    </details>
  );
}

type Note = { id: number; mine: boolean; seconds: number; note: string };

export function ReviewRoom({ id, review, lesson, notes }: { id: string; review: string; lesson: string; notes: Note[] }) {
  const [error, action, busy] = useActionState(reviewAction, null);
  const player = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const router = useRouter();
  return (
    <div className="grid gap-4">
      <video ref={player} controls playsInline src={`/api/video/${lesson}/${id}`} className="aspect-video w-full rounded-2xl bg-black"
        onTimeUpdate={e => setTime(Math.floor(e.currentTarget.currentTime))} />
      <form action={action} className="grid gap-3">
        <input type="hidden" name="review" value={review} />
        <input type="hidden" name="action" value="comment" />
        <input type="hidden" name="video" value={id} />
        <input type="hidden" name="seconds" value={time} />
        <label className="grid gap-2 text-sm font-bold">Comment at {fmt(time)}
          <textarea name="note" required maxLength={1000} onFocus={() => player.current?.pause()} className="rounded-xl border border-line p-3 font-normal" />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} className={button}>Add comment</button>
          <button type="button" className={button} onClick={() => router.refresh()}>Refresh comments</button>
        </div>
      </form>
      <p className="text-sm text-muted">Comments are visible to both of you until the author approves this video, ends the review or deletes the draft.</p>
      <ol className="divide-y divide-line">
        {notes.map(n => <li key={n.id} className="grid gap-1 py-3">
          <button className="w-fit text-sm font-bold text-blue" onClick={() => {
            if (player.current) { player.current.pause(); player.current.currentTime = n.seconds; }
          }}>{fmt(n.seconds)} · {n.mine ? "You" : "Collaborator"}</button>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{n.note}</p>
        </li>)}
      </ol>
    </div>
  );
}

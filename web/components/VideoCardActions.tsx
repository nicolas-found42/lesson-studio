"use client";

import { useActionState } from "react";
import { approveVideoById, clearApproval, deleteVideo } from "@/app/(app)/lessons/video-actions";
import SubmitButton from "@/components/SubmitButton";

type FormState = { error?: string } | null;
const small = "rounded-xl border border-line px-3 py-2 text-sm font-semibold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The buttons on one video in the library: approve it (or remove its approval), download it, delete it.
 * Deleting asks first, because it can't be undone, and the approved video can't be deleted at all.
 */
export default function VideoCardActions({ approvedId, shared, lessonId, videoId, approved, downloadUrl }: { approvedId: string | null; shared?: string; lessonId: string; videoId: string; approved: boolean; downloadUrl: string }) {
  const [approveState, approve, approving] = useActionState<FormState, FormData>(approveVideoById, null);
  const [clearState, clear, clearing] = useActionState<FormState, FormData>(clearApproval, null);
  const [deleteState, remove, deleting] = useActionState<FormState, FormData>(deleteVideo, null);
  const busy = approving || clearing || deleting;
  const error = approveState?.error ?? clearState?.error ?? deleteState?.error;

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {approved ? (
          <form action={clear}>
            <input type="hidden" name="videoId" value={videoId} />
            <input type="hidden" name="lessonId" value={lessonId} />
            <SubmitButton variant="ghost" pending={clearing} pendingText="Removing…" disabled={busy}>Remove approval</SubmitButton>
          </form>
        ) : (
          <form action={approve} onSubmit={e => {
            if (shared && !confirm("Approve this video, end the draft review and delete its comments?")) e.preventDefault();
          }}>
            <input type="hidden" name="lessonId" value={lessonId} />
            <input type="hidden" name="videoId" value={videoId} />
            <input type="hidden" name="review" value={shared ?? ""} />
            <input type="hidden" name="approvedId" value={approvedId ?? ""} />
            <SubmitButton pending={approving} pendingText="Approving…" disabled={busy}>Approve this one</SubmitButton>
          </form>
        )}
        <a href={downloadUrl} className={small}>Download</a>
        <form
          action={remove}
          onSubmit={(e) => { if (!window.confirm(shared ? "Delete this video, its file and all review comments?" : "Delete this video and its file? This can't be undone.")) e.preventDefault(); }}
          className="ml-auto"
        >
          <input type="hidden" name="lessonId" value={lessonId} />
          <input type="hidden" name="videoId" value={videoId} />
          <input type="hidden" name="review" value={shared ?? ""} />
          <button
            type="submit" disabled={busy || approved}
            title={approved ? "This is your approved video. Approve a different one, or remove the approval, before deleting it." : undefined}
            className={`${small} text-[#b0281f] hover:bg-[#fde8e6]`}
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </form>
      </div>
      {approved && <p className="text-xs text-muted">To delete this video, approve a different one first, or remove the approval.</p>}
      {error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{error}</p>}
    </div>
  );
}

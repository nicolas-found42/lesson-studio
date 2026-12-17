"use client";

import { useEffect, useState } from "react";

type Save<T> = (lessonId: string, draft: T, revision: number) => Promise<{ error?: string; revision?: number }>;

export function useAutosave<T>(lessonId: string, draft: T, persist: Save<T>, revision: number) {
  const [sourceRevision, setRevision] = useState(revision);
  const json = JSON.stringify(draft);
  const [saved, setSaved] = useState(json);
  const [writing, setWriting] = useState(false);
  const [failure, setFailure] = useState<{ json: string; message: string } | null>(null);
  const error = failure?.json === json ? failure.message : null;
  const dirty = writing || saved !== json;

  // Serialize writes. Edits made in flight (including undo) are compared with the last acknowledged draft.
  useEffect(() => {
    if (!dirty || writing || error) return;
    const timer = setTimeout(async () => {
      setWriting(true);
      const result: Awaited<ReturnType<Save<T>>> = await persist(lessonId, draft, sourceRevision).catch(() => ({ error: "Couldn't save. Check your connection." }));
      if (result.error || result.revision === undefined) setFailure({ json, message: result.error ?? "Couldn’t confirm the saved revision. Refresh before continuing." });
      else {
        setRevision(result.revision);
        setSaved(json);
        setFailure(null);
      }
      setWriting(false);
    }, 700);
    return () => clearTimeout(timer);
  }, [dirty, writing, error, draft, json, lessonId, persist, sourceRevision]);

  useUnsavedWarning(dirty);

  return {
    dirty, json, revision: sourceRevision, error: dirty ? error : null,
    retry: () => setFailure(null),
    accept: (next: T, revision: number) => { setRevision(revision); setSaved(JSON.stringify(next)); setFailure(null); },
  };
}

export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    // Client-side navigation through Next links skips beforeunload.
    const checkLink = (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hash) return;
      if (!window.confirm("Changes are still unsaved. Leave this page and discard them?")) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", checkLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", checkLink, true);
    };
  }, [dirty]);
}

export function SaveStatus({ dirty, error, retry }: { dirty: boolean; error: string | null; retry: () => void }) {
  return <span role="status" className={error ? "font-semibold text-[#b0281f]" : ""}>
    {error ? <>{error} <button type="button" className="underline" onClick={retry}>Retry save</button></>
      : dirty ? "Saving…" : "All changes saved"}
  </span>;
}

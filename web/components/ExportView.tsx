"use client";

import { useEffect, useRef, useState } from "react";
import Slide from "@/components/slide/Slide";
import type { SlideContent } from "@/lib/designs";
import type { Theme } from "@/lib/theme";
import { safeFileName } from "@/lib/pptx-export-helpers";

/**
 * Every slide of a lesson, one per printed page. On screen they are a normal column; when printing, each fills exactly one
 * 16:9 page and everything else (this header, the app background) is hidden. Choosing "Save as PDF" as the printer makes the file.
 */
export default function ExportView({ lessonId, title, sections, theme }: { lessonId: string; title: string; sections: SlideContent[]; theme: Theme }) {
  const sheets = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Reads the slides as drawn on this page and builds the PowerPoint file in the browser; nothing is sent anywhere.
  const downloadPptx = async () => {
    setBusy(true); setProblem(null); setWarnings([]);
    try {
      const { buildPptx } = await import("@/lib/pptx-export");
      await document.fonts.ready;
      const roots = Array.from(sheets.current?.querySelectorAll<HTMLElement>(".sheet") ?? []).map((sheet) => sheet.firstElementChild?.firstElementChild as HTMLElement | null);
      if (roots.some((r) => !r)) throw new Error("slides not ready");
      const { blob, warnings: notes } = await buildPptx(roots.map((root, i) => ({ root: root!, notes: sections[i].narration ?? "" })), title);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = safeFileName(title, "pptx");
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setWarnings(notes);
    } catch (e) {
      console.error("[export pptx]", e);
      setProblem("Couldn't make the PowerPoint file. Try again, or use Save as PDF.");
    } finally {
      setBusy(false);
    }
  };

  // Chrome names the PDF after the page title.
  useEffect(() => { document.title = `${title} - slides`; }, [title]);
  // `?print=1` opens the print window as soon as the slides and their fonts are ready.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("print") !== "1") return;
    let cancelled = false;
    void document.fonts.ready.then(() => { if (!cancelled) setTimeout(() => window.print(), 600); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="relative z-10 min-h-screen bg-[#ececec] px-4 py-6 print:bg-white print:p-0">
      <style>{`
        @page { size: 960px 540px; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button] { display: none !important; }
          .sheet { width: 960px !important; height: 540px !important; margin: 0 !important; border-radius: 0 !important; box-shadow: none !important; break-after: page; page-break-after: always; }
          .sheet:last-child { break-after: auto; page-break-after: auto; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <header className="mx-auto mb-6 grid max-w-[960px] gap-2 rounded-2xl bg-white p-5 shadow-sm print:hidden">
        <h1 className="text-xl font-extrabold">{title}</h1>
        <p className="text-sm text-muted">
          {sections.length} slide{sections.length === 1 ? "" : "s"}, one per page. Press the button, then choose <strong>Save as PDF</strong> as the destination.
          In the print window, leave margins on &ldquo;None&rdquo; and turn on &ldquo;Background graphics&rdquo; so the colours come out.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => window.print()} className="rounded-2xl bg-blue px-5 py-2.5 font-bold text-white transition hover:bg-blue-deep">Save as PDF</button>
          <button type="button" onClick={() => void downloadPptx()} disabled={busy} className="rounded-2xl border border-line bg-white px-5 py-2.5 font-bold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Making the file…" : "Download PowerPoint (.pptx)"}
          </button>
          <a href={`/api/handout/${lessonId}`} className="rounded-2xl border border-line px-5 py-2.5 font-bold hover:bg-blue-soft">Download how-to guide</a>
          <a href={`/lessons/${lessonId}?step=slides`} className="text-sm font-semibold text-blue underline">Back to the slides</a>
        </div>
        <p className="text-sm text-muted">
          The PowerPoint file keeps the text, shapes and pictures editable, with your narration in the speaker notes. It may differ slightly from the slides here.
          <strong> For Google Slides:</strong> upload the file to Google Drive, then right-click it and choose Open with &rarr; Google Slides.
        </p>
        {problem && <p role="alert" className="rounded-xl bg-[#fde8e6] px-3 py-2 text-sm text-[#b0281f]">{problem}</p>}
        {warnings.length > 0 && <p role="status" className="rounded-xl bg-[#fff2d6] px-3 py-2 text-sm text-[#8e5b00]">Downloaded, with a note: {warnings.join(" ")}</p>}
      </header>

      <div ref={sheets} className="mx-auto grid max-w-[960px] gap-6 print:block print:max-w-none">
        {sections.map((s, i) => (
          <div key={i} className="sheet overflow-hidden rounded-xl bg-white shadow-md">
            <Slide content={s} page={i + 1} theme={theme} />
          </div>
        ))}
      </div>
    </div>
  );
}

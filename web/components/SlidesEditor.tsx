"use client";

import { SaveStatus, useAutosave } from "./useAutosave";
import { useReportLessonWork } from "./LessonWork";

import { ArrowUp, Camera, Circle, Download, Crop as CropIcon, EyeOff, Focus, ImagePlus, Monitor, MoveUpLeft, Plus, Redo2, SlidersHorizontal, Square, Type, Undo2 } from "lucide-react";
import { memo, useActionState, useRef, useState, useTransition } from "react";
import type { FormState } from "@/app/(app)/lessons/actions";
import { approveSlides, askForChange, resolveChange, restoreVersion, saveSlides, setLessonTemplate } from "@/app/(app)/lessons/slide-actions";
import EditableSlide from "@/components/slide/EditableSlide";
import Slide from "@/components/slide/Slide";
import AskPopover from "@/components/slide/AskPopover";
import PropertiesPanel from "@/components/slide/PropertiesPanel";
import SlideFields, { fieldId, input, label, small } from "@/components/SlideFields";
import CropDialog from "@/components/CropDialog";
import { ShotCard, ShotChecklist } from "@/components/ShotGuide";
import SubmitButton from "@/components/SubmitButton";
import VoiceRecorder from "@/components/VoiceRecorder";
import type { Plan, Section } from "@/lib/ai/prompts";
import { meterState } from "@/lib/outline";
import { describeElement, hiddenKeys, stepScale, type ElementStyle } from "@/lib/element-style";
import { MAX_EXTRAS, extraKey, imageExtra, newExtra, type ExtraType, type MarkKind, type ShapeKind } from "@/lib/extras";
import { usePictureUpload } from "./usePictureUpload";
import { placeOnTarget, suggestCrop, type Box } from "@/lib/placement";
import SharePreview from "@/components/SharePreview";
import { useTabShare } from "@/components/useTabShare";
import { addExtra, applyInline, applyRevision, applyStyle, removeExtra, cropPicture, currentSuggestion, diffSections, moveItem, stylingOf, withBackground, withStyling, type InlineTarget, type Styling } from "@/lib/slides-edit";
import type { CommentRow, SlidesResult, VersionRow } from "@/lib/slides-types";
import { DEFAULT_THEME, type Theme } from "@/lib/theme";
import { addShotSpot, hasRoomForShot, roomForShot, setShotSkipped, SHOT_SLOT, shotState, summarizeShots } from "@/lib/shots";
import { fmt, MAX_SLIDES, slideTimecodes, tc, words, type SpeedId } from "@/lib/timing";

const SLOT_AREA = { top: SHOT_SLOT.y, height: SHOT_SLOT.h, left: SHOT_SLOT.x, width: SHOT_SLOT.w };
const btn = "rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-50";
/** The time, read from a function outside the component: it is only used inside click handlers, never while drawing. */
const clock = () => Date.now();
const bar = "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-45";

const Thumb = memo(function Thumb({ section, page, theme }: { section: Section; page: number; theme: Theme }) {
  return (
    <div className="pointer-events-none overflow-hidden rounded-lg border border-line">
      <Slide content={section} page={page} theme={theme} />
    </div>
  );
});

/** A time that depends on the viewer's clock and time zone, so the server and browser may disagree on the text. */
function Time({ iso }: { iso: string }) {
  return <time dateTime={iso} suppressHydrationWarning>{new Date(iso).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>;
}

export default function SlidesEditor({
  lessonId, revision, plan, durationSec, speed, ahead = false, comments: c0, versions: v0, theme = DEFAULT_THEME, templates = null, templateId = null,
}: {
  lessonId: string; revision: number; plan: Plan; durationSec: number; speed: SpeedId; comments: CommentRow[]; versions: VersionRow[];
  /** The lesson is already past this step: no approval needed, the Continue link below the editor is the way forward. */
  ahead?: boolean;
  /** The look this lesson is drawn with. */
  theme?: Theme;
  /** The person's saved templates, or null when templates aren't set up yet. */
  templates?: { id: string; name: string }[] | null;
  templateId?: string | null;
}) {
  const [sections, setSections] = useState<Section[]>(plan.sections);
  const [ids, setIds] = useState<number[]>(() => plan.sections.map((_, i) => i));
  const nextId = useRef(plan.sections.length);
  const [sel, setSel] = useState(0);
  const [reveal, setReveal] = useState(99);
  const [fieldsKey, setFieldsKey] = useState(0);
  const [selectedEl, setSelectedEl] = useState<string | null>(null);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // Sharing a browser tab: set once, then "Take screenshot" grabs what that tab shows at that moment, as often as needed.
  const tab = useTabShare((m) => setImageNote(m));
  const { canShare, sharing } = tab;
  // After a screenshot lands on a slide that asked for one, the AI finds the thing to point at; this remembers what it chose so it can be undone.
  const [locating, setLocating] = useState(false);
  const [placement, setPlacement] = useState<{ index: number; imageId: string; arrowId: string; target: Box; aspect: number; zoomed: boolean; canZoom: boolean; point: string } | null>(null);
  const [selSize, setSelSize] = useState<{ w: number; h: number } | null>(null);
  const [showThumbs, setShowThumbs] = useState(true);
  const [showPanel, setShowPanel] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [askOpen, setAskOpen] = useState(false);
  const [askQuote, setAskQuote] = useState(""); // what the comment box says it is about (read when it opens)
  // Undo history for styling only (typing has the browser's own undo). Each entry is one slide's styling before a change.
  type Snap = { i: number; styling: Styling };
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  const [comments, setComments] = useState(c0);
  const [versions, setVersions] = useState(v0);
  const save = useAutosave(lessonId, sections, saveSlides, revision);
  const [instruction, setInstruction] = useState("");
  const [selectedText, setSelectedText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [working, startWork] = useTransition();
  const [approveState, approve, approving] = useActionState<FormState, FormData>(approveSlides, null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [asking, startAsking] = useTransition();
  useReportLessonWork(asking, "slides", "Preparing a suggested slide change");
  const processing = asking || working || approving;

  const st = { durationSec, speed };
  const meter = meterState(sections, st);
  const codes = slideTimecodes(sections, speed);
  const s = sections[Math.min(sel, sections.length - 1)];
  const index = sections.indexOf(s);
  const shots = summarizeShots(sections);
  const here = comments.filter((c) => c.slide_index === index);
  const proposals = here.filter((c) => c.status === "open" && c.patch);
  const pending = proposals[0];
  const preview = pending?.patch && currentSuggestion(pending, sections) ? applyRevision(s, pending.patch) : null;
  const anyOpen = comments.some((c) => c.status === "open" && c.patch && currentSuggestion(c, sections));
  const cardCount = s.cards?.length ?? 0;

  const patch = (p: Partial<Section>) => setSections((a) => a.map((x, j) => (j === index ? { ...x, ...p } : x)));
  const take = (res: SlidesResult) => {
    setMessage(res.error ?? null);
    if (res.sections && res.revision !== undefined) {
      setPlacement(null); setPast([]); setFuture([]); setSelectedEl(null);
      save.accept(res.sections, res.revision);
      setSections(res.sections);
      setIds(res.sections.map(() => nextId.current++));
      setSel((i) => Math.min(i, res.sections!.length - 1));
    }
    if (res.comments) setComments(res.comments);
    if (res.versions) setVersions(res.versions);
  };

  const select = (i: number) => { setSel(i); setReveal(99); setSelectedText(""); setMessage(null); setSelectedEl(null); };
  const lockedHint = anyOpen ? "Accept or dismiss the suggestions first" : undefined;

  const move = (to: number) => {
    setPlacement(null); setPast([]); setFuture([]);
    setSections((a) => moveItem(a, index, to));
    setIds((a) => moveItem(a, index, to));
    setSel(Math.max(0, Math.min(sections.length - 1, to)));
  };
  const remove = () => {
    setPlacement(null); setPast([]); setFuture([]); setSelectedEl(null);
    setSections((a) => a.filter((_, j) => j !== index));
    setIds((a) => a.filter((_, j) => j !== index));
    setSel(Math.max(0, index - 1));
  };
  const add = () => {
    setPlacement(null); setPast([]); setFuture([]);
    setSections((a) => [...a, { design: "bullets", heading: "New slide", points: [], narration: "" }]);
    setIds((a) => [...a, nextId.current++]);
    setSel(sections.length);
    setReveal(99);
  };

  // Styling an element (colour, size, icon, hide, position). A run of quick changes to the same element (dragging a colour
  // picker, typing a number) counts as one undo step.
  const lastRecord = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const record = () => { setPast((h) => [...h.slice(-49), { i: index, styling: stylingOf(s) }]); setFuture([]); };
  const restyle = (key: string, p: Partial<ElementStyle> | null) => {
    const next = applyStyle(s, key, p);
    if (next === s) return;
    const now = clock();
    if (lastRecord.current.key !== key || now - lastRecord.current.at > 700) record();
    lastRecord.current = { key, at: now };
    setSections((a) => a.map((x, j) => (j === index ? next : x)));
  };
  // Moving and resizing: one undo step for the whole drag, then live changes that don't each record their own.
  const startStyle = () => { record(); lastRecord.current = { key: "", at: 0 }; };
  const liveStyle = (key: string, p: Partial<ElementStyle>) => setSections((a) => a.map((x, j) => (j === index ? applyStyle(x, key, p) : x)));
  const setBackground = (hex: string | null) => {
    const next = withBackground(s, hex);
    if (next === s) return;
    const now = clock();
    if (lastRecord.current.key !== "background" || now - lastRecord.current.at > 700) record();
    lastRecord.current = { key: "background", at: now };
    setSections((a) => a.map((x, j) => (j === index ? next : x)));
  };
  const resetAllStyling = () => { record(); setSections((a) => a.map((x, j) => (j === index ? withStyling(x, { overrides: undefined, background: undefined, extras: x.extras }) : x))); };
  // Adding and deleting text boxes and shapes. Each is one undo step.
  const addNew = (type: ExtraType, shape?: ShapeKind) => {
    const extra = newExtra(type, (s.extras ?? []).map((e) => e.id), undefined, shape);
    record();
    setSections((a) => a.map((x, j) => (j === index ? addExtra(x, extra) : x)));
    setSelectedEl(extraKey(extra));
  };
  const addMark = (mark: MarkKind) => {
    const extra = newExtra("mark", (s.extras ?? []).map((e) => e.id), undefined, "rect", mark);
    record();
    setSections((a) => a.map((x, j) => (j === index ? addExtra(x, extra) : x)));
    setSelectedEl(extraKey(extra));
  };
  const selectedPicture = selectedEl ? s.extras?.find((e) => extraKey(e) === selectedEl && e.type === "image") : undefined;
  /** The arrow added with a screenshot is taken off again when the AI can't say where to point, so it never sits in the wrong place. */
  const dropArrow = (slide: number, arrowId: string) => setSections((a) => a.map((x, j) => (j === slide ? { ...x, extras: (x.extras ?? []).filter((e) => e.id !== arrowId) } : x)));
  const suggestPlacement = async (slide: number, src: string, imageId: string, arrowId: string, shot: { capture: string; point: string }, aspect: number) => {
    setLocating(true);
    setPlacement(null);
    try {
      const res = await fetch("/api/slide-image/locate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ src, capture: shot.capture, point: shot.point }) });
      const out = (await res.json().catch(() => null)) as { target?: Box | null; error?: string } | null;
      if (!res.ok) { dropArrow(slide, arrowId); setImageNote((out?.error ?? "Couldn't find the spot just now.") + " Press Arrow above the slide, then drag it onto the right spot."); return; }
      const target = out?.target;
      if (!target) { dropArrow(slide, arrowId); setImageNote("The AI couldn't clearly see that in the picture, so there is no arrow yet. Press Arrow above the slide, then drag it onto the right spot."); return; }
      const canZoom = suggestCrop(target, aspect) !== null;
      record();
      setSections((a) => a.map((x, j) => (j === slide ? placeOnTarget(x, imageId, arrowId, target, aspect, false, SLOT_AREA) : x)));
      setPlacement({ index: slide, imageId, arrowId, target, aspect, zoomed: false, canZoom, point: shot.point || shot.capture });
    } catch {
      dropArrow(slide, arrowId);
      setImageNote("Couldn't find the spot just now. Press Arrow above the slide, then drag it onto the right spot.");
    } finally {
      setLocating(false);
    }
  };
  const { upload, uploading } = usePictureUpload(lessonId, processing || locating,
    (s.extras?.length ?? 0) < MAX_EXTRAS ? 1 : 0, ({ src, width, height }) => {
      const taken = (s.extras ?? []).map(e => e.id);
      const extra = imageExtra(src, width, height, s.shot?.capture || "Screenshot", taken, undefined, s.shot ? SHOT_SLOT : undefined);
      const arrow = s.shot && taken.length + 1 < MAX_EXTRAS ? newExtra("mark", [...taken, extra.id], undefined, "rect", "arrow") : null;
      record();
      setSections(a => a.map((x, j) => j === index ? roomForShot(arrow ? addExtra(addExtra(x, extra), arrow) : addExtra(x, extra)) : x));
      setSelectedEl(extraKey(arrow ?? extra));
      if (arrow && s.shot) void suggestPlacement(index, src, extra.id, arrow.id, s.shot, width / height);
    }, setImageNote);
  const busy = processing || uploading || locating;
  const toggleZoom = () => {
    if (!placement) return;
    const zoomed = !placement.zoomed;
    record();
    setSections((a) => a.map((x, j) => (j === placement.index ? placeOnTarget(x, placement.imageId, placement.arrowId, placement.target, placement.aspect, zoomed, SLOT_AREA) : x)));
    setPlacement({ ...placement, zoomed });
  };
  const endSharing = tab.stop;
  const startSharing = async () => { setImageNote(null); await tab.start(); };
  const takeFromShare = async () => { const f = await tab.grab(); if (f) await upload([f]); };
  const removeKey = (key: string) => {
    record();
    setSections((a) => a.map((x, j) => (j === index ? removeExtra(x, key) : x)));
    setSelectedEl(null);
  };
  // Switching template changes the look of every slide (and the video). The page reloads with the new look.
  const changeTemplate = (id: string | null) =>
    startWork(async () => {
      const res = await setLessonTemplate(lessonId, id);
      if (res.error) setMessage(res.error);
    });
  const undo = () => {
    const snap = past[past.length - 1];
    if (!snap || !sections[snap.i]) return;
    setPast((h) => h.slice(0, -1));
    setFuture((f) => [...f, { i: snap.i, styling: stylingOf(sections[snap.i]) }]);
    setSections((a) => a.map((x, j) => (j === snap.i ? withStyling(x, snap.styling) : x)));
    setSel(snap.i);
    setSelectedEl(null);
  };
  const redo = () => {
    const snap = future[future.length - 1];
    if (!snap || !sections[snap.i]) return;
    setFuture((f) => f.slice(0, -1));
    setPast((h) => [...h, { i: snap.i, styling: stylingOf(sections[snap.i]) }]);
    setSections((a) => a.map((x, j) => (j === snap.i ? withStyling(x, snap.styling) : x)));
    setSel(snap.i);
    setSelectedEl(null);
  };

  // Typing directly on the slide changes that one piece of text in the data, so the thumbnails, the fields below, the
  // length meter and the autosave all follow. (EditableSlide keeps React from redrawing the slide under the cursor.)
  const onInlineEdit = (t: InlineTarget, text: string) => setSections((a) => a.map((x, j) => (j === index ? applyInline(x, t, text, false) : x)));
  const onInlineFinish = (t: InlineTarget, text: string) => {
    setSections((a) => a.map((x, j) => (j === index ? applyInline(x, t, text, true) : x)));
    setFieldsKey((k) => k + 1); // the multi-line boxes below the slide keep their own text: make them show this change
  };

  // Select words on the slide to ask for a change to just that part.
  const onPreviewSelect = () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (text && selection?.anchorNode && previewRef.current?.contains(selection.anchorNode)) setSelectedText(text.slice(0, 300));
  };

  // "Ask the AI": what the person selected gives the AI its focus: highlighted words, else the selected element's text,
  // else the element's name. With nothing selected the whole slide is the subject.
  const askAbout = () => {
    if (selectedText) return selectedText;
    if (!selectedEl) return "";
    const text = previewRef.current?.querySelector("[data-selected]")?.textContent?.trim();
    return text || describeElement(selectedEl).label;
  };
  const ask = () =>
    startAsking(async () => {
      const res = await askForChange(lessonId, index, instruction, askAbout(), save.revision);
      take(res);
      if (!res.error) { setInstruction(""); setSelectedText(""); setAskOpen(false); }
    });
  const resolve = (id: string, accept: boolean) => startWork(async () => take(await resolveChange(lessonId, id, accept, save.revision)));
  const restore = (id: string) => startWork(async () => take(await restoreVersion(lessonId, id, save.revision)));

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Step 3 · Slides</p>
        <h2 className="text-2xl font-extrabold">Your slides</h2>
        <p className="text-muted">Type directly on a slide, or select some text and ask the AI to change it.</p>
        <p className="text-sm text-muted"><SaveStatus {...save} />
          {" · "}Video length <strong className="tabular-nums">{fmt(meter.autoSec)}</strong> of {fmt(meter.targetSec)}
          {meter.verdict !== "ok" && <span className="text-[#8e5b00]"> · {meter.hint}</span>}
        </p>
      </div>

      {cropping && selectedPicture?.src && selectedEl && (
        <CropDialog
          src={selectedPicture.src} initial={selectedPicture.crop} onCancel={() => setCropping(false)}
          onApply={(crop) => {
            record();
            setSections((a) => a.map((x, j) => (j === index ? cropPicture(x, selectedEl, crop) : x)));
            setCropping(false);
          }}
        />
      )}

      <ShotChecklist summary={shots} onJump={select} />

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
        {/* filmstrip */}
        {showThumbs && <div className="hide-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1" role="group" aria-label="Choose a slide">
          {sections.map((sec, i) => (
            <button
              key={ids[i]} type="button" disabled={busy} onClick={() => select(i)} aria-current={i === index}
              className={`w-36 shrink-0 rounded-xl p-1.5 text-left transition ${i === index ? "bg-blue-soft ring-2 ring-blue" : "hover:bg-blue-soft/60"}`}
            >
              <Thumb section={sec} page={i + 1} theme={theme} />
              <span className="mt-1 flex items-center justify-between text-xs font-semibold text-muted">
                <span>{i + 1}</span>
                {comments.some((c) => c.slide_index === i && c.status === "open" && c.patch) && <span className="rounded-full bg-blue px-2 py-0.5 text-[10px] text-white">suggestion</span>}
              </span>
            </button>
          ))}
          <button type="button" disabled={busy || sections.length >= MAX_SLIDES} onClick={add} className={btn + " w-36 shrink-0 self-start"}>Add a slide</button>
        </div>}

        {/* selected slide */}
        <div className="grid min-w-0 content-start gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm">Slide {index + 1} of {sections.length}</strong>
            <span className="rounded-md bg-blue-soft px-2 py-0.5 text-xs tabular-nums text-muted">{tc(codes[index].start)}–{tc(codes[index].end)}</span>
            <span className="flex-1" />
            {!s.shot && index > 0 && (
              <button type="button" className={btn} disabled={busy || anyOpen} title={lockedHint ?? "Reserve a place on this slide for a screenshot"} onClick={() => { record(); setSections((a) => a.map((x, j) => (j === index ? addShotSpot(x) : x))); }}><Camera size={14} className="mr-1 inline" aria-hidden />Add a screenshot spot</button>
            )}
            <button type="button" className={btn} disabled={busy || anyOpen || index === 0} title={lockedHint} onClick={() => move(index - 1)}>Move up</button>
            <button type="button" className={btn} disabled={busy || anyOpen || index === sections.length - 1} title={lockedHint} onClick={() => move(index + 1)}>Move down</button>
            <button type="button" className={btn} disabled={busy || anyOpen || sections.length <= 2} title={lockedHint} onClick={remove}>Remove</button>
          </div>

          {s.shot && (
            <ShotCard
              shot={s.shot} state={shotState(s)} busy={busy} uploading={uploading}
              onAdd={() => picker.current?.click()}
              canShare={canShare} sharing={sharing} onShare={() => void startSharing()} onTake={() => void takeFromShare()} onStopShare={endSharing}
              onSkip={() => { record(); setSections((a) => a.map((x, j) => (j === index ? setShotSkipped(x, true) : x))); }}
              onUndoSkip={() => { record(); setSections((a) => a.map((x, j) => (j === index ? setShotSkipped(x, false) : x))); }}
            />
          )}

          {shotState(s) === "needed" && !hasRoomForShot(s) && (
            <p className="flex flex-wrap items-center gap-2 rounded-xl bg-[#fff2d6] px-3 py-2 text-sm text-[#8e5b00]">
              This slide&apos;s text takes up the space the screenshot needs.
              <button type="button" className={btn} disabled={busy} onClick={() => { record(); setSections((a) => a.map((x, j) => (j === index ? roomForShot(x) : x))); }}>Make room for it</button>
            </p>
          )}

          <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 ${showPanel ? "xl:grid-cols-[minmax(0,1fr)_300px]" : ""}`}>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-3xl bg-[#ececec] p-3 sm:p-4" aria-label="Slide canvas">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex flex-wrap items-center gap-1 rounded-2xl bg-white p-1 shadow-sm" role="group" aria-label="Slides">
                  <button type="button" className={bar} disabled={busy || sections.length >= MAX_SLIDES} onClick={add}><Plus size={16} aria-hidden /> Add slide</button>
                  <details className="sm:relative">
                    <summary className={bar + " cursor-pointer list-none"}>View <span aria-hidden>▾</span></summary>
                    <div className="absolute left-0 top-full z-20 mt-1 grid min-w-48 gap-0.5 rounded-2xl border border-line bg-white p-1.5 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-blue-soft"><input type="checkbox" checked={showThumbs} onChange={(e) => setShowThumbs(e.target.checked)} className="accent-blue" /> Slide thumbnails</label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-blue-soft"><input type="checkbox" checked={showPanel} onChange={(e) => setShowPanel(e.target.checked)} className="accent-blue" /> Properties panel</label>
                    </div>
                  </details>
                  <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                  <a aria-disabled={busy || save.dirty} href={busy || save.dirty ? undefined : `/export/${lessonId}`} target="_blank" rel="noopener" className={bar + " no-underline"} title="Open the slides as a PDF you can save and share"><Download size={16} aria-hidden /> Export</a>
                  <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                  <button type="button" className={bar} disabled={busy || past.length === 0} onClick={undo} aria-label="Undo style change"><Undo2 size={16} aria-hidden /></button>
                  <button type="button" className={bar} disabled={busy || future.length === 0} onClick={redo} aria-label="Redo style change"><Redo2 size={16} aria-hidden /></button>
                </div>
                <div className="flex items-center gap-1 rounded-2xl bg-white p-1 shadow-sm">
                  <button type="button" className={`${bar} ${showPanel ? "bg-blue-soft" : ""}`} aria-pressed={showPanel} aria-label="Properties panel" onClick={() => setShowPanel((v) => !v)}><SlidersHorizontal size={16} aria-hidden /></button>
                  <select aria-label="Zoom" className="h-9 rounded-xl bg-transparent px-2 text-sm font-semibold outline-none hover:bg-blue-soft" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                    {[50, 75, 100].map((z) => <option key={z} value={z}>{z}%</option>)}
                  </select>
                </div>
              </div>

              <div className="mx-auto w-full" style={{ maxWidth: `${zoom}%` }}>
                <div ref={previewRef} onMouseUp={onPreviewSelect} onKeyUp={onPreviewSelect} className="relative overflow-hidden rounded-xl bg-white shadow-md">
                  {shotState(s) === "needed" && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute z-10 grid place-items-center rounded-lg border-2 border-dashed border-blue bg-blue-soft/70 p-3 text-center text-blue"
                      style={{ left: `${(SHOT_SLOT.x / 960) * 100}%`, top: `${(SHOT_SLOT.y / 540) * 100}%`, width: `${(SHOT_SLOT.w / 960) * 100}%`, height: `${(SHOT_SLOT.h / 540) * 100}%` }}
                    >
                      <span className="grid justify-items-center gap-1 text-sm font-semibold"><Camera size={22} aria-hidden />Screenshot goes here{s.shot?.capture && <span className="text-xs font-normal text-muted">{s.shot.capture}</span>}</span>
                    </div>
                  )}
                  {preview ? (
                    <Slide content={preview} reveal={reveal} page={index + 1} theme={theme} />
                  ) : (
                    <EditableSlide
                      content={s} reveal={reveal} page={index + 1} theme={theme} selected={selectedEl}
                      onSelect={(k) => { setSelectedEl(k); setAskOpen(false); setSelectedText(""); }}
                      onEdit={onInlineEdit} onFinish={onInlineFinish} onStyleStart={startStyle} onStyle={liveStyle} onSize={setSelSize} onRemove={removeKey}
                      onComment={() => { const a = askAbout(); setAskQuote(selectedEl && a === describeElement(selectedEl).label ? "" : a); setAskOpen(true); }}
                      popover={askOpen && selectedEl ? (
                        <AskPopover
                          where={`Slide ${index + 1} › ${describeElement(selectedEl).label}`} quote={askQuote}
                          value={instruction} busy={busy || save.dirty} error={message} onChange={setInstruction} onSend={ask} onClose={() => setAskOpen(false)}
                        />
                      ) : null}
                    />
                  )}
                </div>
              </div>
              {pending && !preview && (
                <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
                  This suggestion refers to an earlier draft.
                  <button type="button" className={btn} disabled={busy || save.dirty} onClick={() => resolve(pending.id, false)}>Dismiss</button>
                </div>
              )}
              {pending && preview && (
                <div role="status" className="flex flex-wrap items-center gap-2 rounded-2xl bg-blue px-4 py-2.5 text-sm text-white shadow-md">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><strong>The AI suggests a change</strong> for “{pending.body}”: {diffSections(s, pending.patch!).map((d) => d.label).join(", ") || "no visible change"}</span>
                  <button type="button" disabled={busy || save.dirty} onClick={() => resolve(pending.id, true)} className="rounded-xl bg-white px-4 py-1.5 font-bold text-blue transition hover:bg-blue-soft disabled:opacity-60">Accept</button>
                  <button type="button" disabled={busy || save.dirty} onClick={() => resolve(pending.id, false)} className="rounded-xl border border-white/60 px-4 py-1.5 font-bold transition hover:bg-white/10 disabled:opacity-60">Dismiss</button>
                </div>
              )}
              <div className="mx-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl bg-white p-1 shadow-sm" role="group" aria-label="Add to this slide">
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addNew("text")}><Type size={16} aria-hidden /> Text</button>
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addNew("shape", "rect")}><Square size={16} aria-hidden /> Box</button>
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addNew("shape", "ellipse")}><Circle size={16} aria-hidden /> Circle</button>
                <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => picker.current?.click()} title="Add a screenshot. You can also paste one with Ctrl+V."><ImagePlus size={16} aria-hidden /> {uploading ? "Adding…" : "Picture"}</button>
                {canShare && (
                  <button
                    type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS}
                    onClick={() => (sharing ? void takeFromShare() : void startSharing())}
                    title={sharing ? "Take a picture of the tab you are sharing, as it looks right now" : "Share a browser tab, then take pictures of it"}
                  ><Monitor size={16} aria-hidden /> {sharing ? "Take screenshot" : "Capture a tab"}</button>
                )}
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addMark("arrow")} title="An arrow that points at something"><MoveUpLeft size={16} aria-hidden /> Arrow</button>
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addMark("ring")} title="A ring around something"><Focus size={16} aria-hidden /> Ring</button>
                <button type="button" className={bar} disabled={busy || (s.extras?.length ?? 0) >= MAX_EXTRAS} onClick={() => addMark("blur")} title="Blur out something private"><EyeOff size={16} aria-hidden /> Blur</button>
                {selectedPicture?.src && (
                  <button type="button" className={bar} disabled={busy} onClick={event => { event.currentTarget.focus(); setCropping(true); }} title="Trim the picture"><CropIcon size={16} aria-hidden /> Crop</button>
                )}
                <input
                  ref={picker} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a picture"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload([f]); e.target.value = ""; }}
                />
              </div>
              {tab.stream && (
                <div className="mx-auto flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-blue-soft p-3 text-sm">
                  <SharePreview stream={tab.stream} />
                  <div className="grid max-w-xs gap-2">
                    <p><strong>This is the tab you shared, live.</strong> Go to it, open the page you want, come back, and press Take screenshot. You get exactly what is shown here.</p>
                    <button type="button" className={`${btn} justify-self-start`} onClick={endSharing}>Stop sharing</button>
                  </div>
                </div>
              )}
              {locating && <p role="status" className="mx-auto text-sm text-muted">Finding the spot to point at…</p>}
              {placement && placement.index === index && !locating && (
                <p className="mx-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-blue-soft px-3 py-2 text-sm">
                  <span>{placement.zoomed ? "The AI zoomed in and pointed at" : "The AI pointed at"} &ldquo;{placement.point.replace(/[.\s]+$/, "")}&rdquo;. Check it&apos;s the right spot.</span>
                  {placement.canZoom && <button type="button" className={btn} onClick={toggleZoom}>{placement.zoomed ? "Show the whole picture" : "Zoom in"}</button>}
                  <button type="button" className={btn} onClick={() => setPlacement(null)}>Looks right</button>
                </p>
              )}
              {imageNote && <p role="alert" className="mx-auto text-sm text-[#b0281f]">{imageNote}</p>}
              <form
                onSubmit={(e) => { e.preventDefault(); if (instruction.trim() && !busy && !save.dirty && !pending) ask(); }}
                className="mx-auto flex w-full max-w-xl items-center gap-2 rounded-2xl bg-white p-1.5 pl-4 shadow-sm"
              >
                {selectedText && <span className="max-w-40 truncate rounded-lg bg-blue-soft px-2 py-1 text-xs font-semibold" title={selectedText}>“{selectedText}”</span>}
                <input
                  value={instruction} onChange={(e) => setInstruction(e.target.value)} disabled={busy || Boolean(pending)} maxLength={1000} aria-label="Describe a change for the AI"
                  placeholder={selectedEl ? `Describe a change to ${describeElement(selectedEl).label.toLowerCase()}` : "Describe a change"} className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
                />
                <button type="submit" disabled={busy || save.dirty || Boolean(pending) || !instruction.trim()} aria-label="Send to the AI" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue text-white transition hover:bg-blue-deep disabled:opacity-50">
                  {asking ? <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <ArrowUp size={18} aria-hidden />}
                </button>
              </form>
              {message && !askOpen && <p role="alert" className="mx-auto w-full max-w-xl rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{message}</p>}
              <p className={small}>Click an element to select it. Drag to move, use the handles to resize, click again to type. Arrow keys nudge, Delete hides.</p>
            </div>

            {showPanel && (
              <PropertiesPanel
                selected={selectedEl} style={selectedEl ? s.overrides?.[selectedEl] : undefined} size={selSize} background={s.background}
                hidden={hiddenKeys(s.overrides)} hasStyling={Boolean(s.overrides || s.background)} disabled={busy} theme={theme}
                templates={templates} templateId={templateId} onTemplate={changeTemplate}
                onStyle={(p) => selectedEl && restyle(selectedEl, p)}
                onSize={(d) => selectedEl && restyle(selectedEl, { scale: stepScale(s.overrides?.[selectedEl]?.scale, d) })}
                onReset={() => { if (selectedEl) restyle(selectedEl, null); }}
                onShow={(k) => restyle(k, { hidden: undefined })}
                onResetAll={resetAllStyling} onBackground={setBackground} onRemove={removeKey}
              />
            )}
          </div>

          {cardCount > 1 && (
            <label className="flex items-center gap-3 rounded-2xl bg-blue-soft px-4 py-2.5 text-sm font-semibold">
              Cards shown
              <input type="range" min={0} max={cardCount} value={Math.min(reveal, cardCount)} onChange={(e) => setReveal(Number(e.target.value))} className="flex-1 accent-blue" />
              <span className="w-10 text-right tabular-nums">{Math.min(reveal, cardCount)} / {cardCount}</span>
            </label>
          )}

          {here.some((c) => c.status !== "open") && (
            <details className="rounded-2xl border border-line p-4 text-sm">
              <summary className="cursor-pointer font-semibold">Earlier comments on this slide</summary>
              <ul className="mt-2 grid gap-1.5">
                {here.filter((c) => c.status !== "open").map((c) => (
                  <li key={c.id} className="flex flex-wrap gap-2 text-muted">
                    <span className={c.status === "applied" ? "font-semibold text-[#1d7a4c]" : "font-semibold"}>{c.status === "applied" ? "Applied" : "Dismissed"}</span>
                    <span className="[overflow-wrap:anywhere]">“{c.body}”</span><Time iso={c.created_at} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* edit by hand */}
          <section className="grid gap-3 rounded-3xl border border-line p-4 sm:p-5" aria-label="Edit this slide">
            <h3 className="text-base font-bold">Edit this slide</h3>
            <label className={label}>
              Slide title
              <input id={fieldId(index, "heading")} className={input} value={s.heading} disabled={busy} onChange={(e) => patch({ heading: e.target.value })} />
            </label>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
              <SlideFields key={ids[index]} index={index} section={s} disabled={busy} onChange={patch} refreshKey={fieldsKey} />
              <div className="grid content-start gap-3">
                <label className={label}>
                  <span>Voiceover <span className={small}>{words(s.narration)} words</span></span>
                  <textarea id={fieldId(index, "narration")} rows={9} className={input} value={s.narration} disabled={busy} onChange={(e) => patch({ narration: e.target.value })} />
                </label>
                <VoiceRecorder key={ids[index]} lessonId={lessonId} recording={s.recording} disabled={busy} onChange={(recording) => patch({ recording })} />
              </div>
            </div>
          </section>
        </div>
      </div>

      {versions.length > 0 && (
        <details className="rounded-2xl border border-line p-4">
          <summary className="cursor-pointer text-sm font-semibold">Version history ({versions.length})</summary>
          <p className={small + " mt-2"}>A version is saved before each accepted suggestion. Restoring one keeps your current slides as a new version first.</p>
          <ul className="mt-3 grid gap-2">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-semibold [overflow-wrap:anywhere]">{v.label}</span>
                <span className="text-muted"><Time iso={v.created_at} /> · {v.slides} slides</span>
                <button type="button" className={btn + " ml-auto"} disabled={busy || save.dirty || anyOpen} title={lockedHint} onClick={() => restore(v.id)}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!ahead && (
        <form action={approve} className="grid gap-3">
          <input type="hidden" name="lessonId" value={lessonId} />
          <input type="hidden" name="revision" value={save.revision} />
          <input type="hidden" name="sections" value={save.json} />
          {approveState?.error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{approveState.error}</p>}
          {shots.needed > 0 && <p className="rounded-2xl bg-[#fff6dd] px-4 py-3 text-sm text-[#8e5b00]">{shots.needed === 1 ? "1 slide still needs a screenshot." : `${shots.needed} slides still need a screenshot.`} You can approve without {shots.needed === 1 ? "it" : "them"}, and the video will show those slides as they are.</p>}
          <div className="flex justify-end">
            <SubmitButton pending={approving} pendingText="Approving…" disabled={busy || save.dirty}>Approve slides</SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}

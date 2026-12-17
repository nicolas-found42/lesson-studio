import { mismatchedQuoteNote, missingQuoteNote } from "./grounding";
import { MAX_SLIDES } from "./timing";

// Saved drafts mix free-form AI notes with checks written by the app.
// Only rephrase known messages. Keep unfamiliar notes intact.
function scriptCheck(note: string) {
  const claim = /^Slide (\d+) says “(.+)”, (?:but (.+)|which isn't in your sources)\. Check it is true, or take it out\.$/.exec(note);
  if (claim) {
    const [, slide, words, why] = claim;
    return {
      slide: Number(slide),
      detail: `“${words}”`,
      reason: why ? why[0].toUpperCase() + why.slice(1) + "." : "Your sources don’t mention this.",
      action: "If you can’t confirm this, change it or remove it from the script.",
    };
  }

  const slide = Number(/^Slide (\d+) /.exec(note)?.[1]);
  if (note === mismatchedQuoteNote(slide)) {
    return {
      slide,
      detail: "The slide may say something different from the source it quotes.",
      action: "Compare the two and correct the slide if needed.",
    };
  }

  if (note === missingQuoteNote(slide)) {
    return {
      slide,
      detail: "We couldn’t find a source for this slide.",
      action: "Check the explanation or add a reference that supports it.",
    };
  }

  return {
    slide: undefined,
    detail: note,
    action: "Is this accurate? If the AI guessed wrong, edit the script below.",
  };
}

export function scriptChecks(notes: string[]) {
  const general = MAX_SLIDES + 1;
  return notes.map(scriptCheck).sort((a, b) => (a.slide ?? general) - (b.slide ?? general));
}

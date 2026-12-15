export function videoRequestMessage(error: { code?: string; message?: string }): string {
  const text = error.message ?? "";
  const daily = text.match(/daily_limit:(\d+)/);
  if (daily) {
    const n = Number(daily[1]);
    return `You've reached today's limit of ${n} video${n === 1 ? "" : "s"}. It resets at midnight UTC.`;
  }
  if (text.includes("already_running")) return "A video is already being made for this lesson.";
  if (text.includes("not_ready")) return "This lesson isn't on the Video step.";
  if (text.includes("not_found")) return "That lesson wasn't found.";
  if (text.includes("suspended")) return "This account is paused, so it can't make videos. Contact the owner.";
  if (text.includes("not_signed_in")) return "Your session has ended. Sign in again.";
  return "Couldn't queue the video. Try again in a moment.";
}

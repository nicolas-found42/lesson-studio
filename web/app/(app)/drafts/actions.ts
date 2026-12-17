"use server";

import { revalidatePath } from "next/cache";
import { authorReviews } from "@/lib/sqlite/server";
import { isUuid } from "@/lib/ids";

export async function reviewAction(_prev: string | null, data: FormData) {
  const id = String(data.get("video"));
  const action = data.get("action");
  if (!isUuid(id)) return "Video unavailable.";
  const reviews = await authorReviews();
  if (action === "comment") {
    if (!String(data.get("seconds") ?? "").trim() || !reviews.comment(id, String(data.get("review")), Number(data.get("seconds")), String(data.get("note") ?? ""))) {
      return "Couldn’t add that comment. Check the time and refresh to see if the review is still open.";
    }
  } else if (action === "share") {
    if (!reviews.invite(id, String(data.get("email") ?? ""))) {
      return "Choose a different active Studio account. Only unapproved videos can be shared.";
    }
  } else if (action !== "close" || !reviews.close(id, String(data.get("review")))) {
    return "This review is no longer available.";
  }
  revalidatePath(`/drafts/${id}`);
  revalidatePath("/lessons/[id]", "page");
  revalidatePath("/");
  return null;
}

import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireApproval } from "@/lib/config";
import { getSession } from "@/lib/sqlite/server";
import { signOut } from "@/app/(auth)/actions";

export const metadata = { title: "Waiting for approval · Lesson Studio" };

async function PendingContent() {
  const { user, profile } = await getSession();
  if (!user) redirect("/login");
  // No profile (the Gate explains that), or nothing left to wait for: go on to the app.
  if (!profile || (!profile.suspended && (profile.approved || !requireApproval()))) redirect("/");

  const suspended = !!profile?.suspended;
  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-extrabold">{suspended ? "Account paused" : "Waiting for approval"}</h1>
        <p className="mt-2 text-muted">
          {suspended
            ? "This account is paused. Contact the owner if you think that's a mistake."
            : `You're signed in as ${user.email}. Lesson Studio is invite-only, so the owner needs to approve your account before you can make lessons.`}
        </p>
      </div>
      <form action={signOut}>
        <button className="rounded-2xl border border-line px-5 py-3 text-sm font-bold transition hover:bg-blue-soft">Sign out</button>
      </form>
    </div>
  );
}

export default function PendingPage() {
  return (
    <Suspense fallback={<div className="h-32 animate-pulse rounded-2xl bg-blue-soft" />}>
      <PendingContent />
    </Suspense>
  );
}

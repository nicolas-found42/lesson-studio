/**
 * Invite-only switch. When true, new accounts wait on a "pending approval" screen until the owner approves them.
 * Turn it on (REQUIRE_APPROVAL=true in .env.local) before real AI is connected or before the app is public,
 * because every video costs money and approval is what stops strangers from spending it.
 */
export const requireApproval = () => process.env.REQUIRE_APPROVAL === "true";

export function activeProfile<T extends { suspended: boolean; approved: boolean }>(profile: T | null): profile is T {
  return !!profile && !profile.suspended && (!requireApproval() || profile.approved);
}

export const googleEnabled = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.STUDIO_ORIGIN);

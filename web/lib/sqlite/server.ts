import { Reviews } from "./reviews";
import { connection } from "next/server";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeProfile } from "@/lib/config";
import { Studio, database } from "./database";
import { lifetime, newSession, revoke, sessionProfile, type Profile } from "./auth";

const cookie = "studio_session";
export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.STUDIO_ORIGIN?.startsWith("https://") ?? process.env.NODE_ENV === "production",
});
export const displayName = (profile: Profile | null, email?: string) =>
  profile?.display_name?.trim() || (email ?? "there").split("@")[0];

export const getSession = cache(async () => {
  await connection();
  const token = (await cookies()).get(cookie)?.value;
  const profile = token ? sessionProfile(database(), token) : null;
  return { user: profile ? { id: profile.id, email: profile.email } : null, profile };
});

export async function signIn(owner: string) {
  const jar = await cookies();
  const old = jar.get(cookie)?.value;
  if (old) revoke(database(), old);
  jar.set(cookie, newSession(database(), owner), { ...cookieOptions(), maxAge: lifetime });
}

export async function signOutUser() {
  const jar = await cookies();
  const value = jar.get(cookie)?.value;
  if (value) revoke(database(), value);
  jar.delete(cookie);
}

export const authorStore = cache(async () => {
  const { profile } = await getSession();
  if (!profile) redirect("/login");
  if (!activeProfile(profile)) redirect("/pending");
  return new Studio(database(), profile.id);
});

export async function apiStore() {
  const { profile } = await getSession();
  if (!profile) return Response.json({ error: "Sign in again to continue." }, { status: 401 });
  if (!activeProfile(profile)) return Response.json({ error: "This account is inactive." }, { status: 403 });
  return new Studio(database(), profile.id);
}

export const authorReviews = cache(async () => new Reviews(database(), (await authorStore()).owner));

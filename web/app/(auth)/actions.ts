"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cleanName } from "@/lib/profile-name";
import { database } from "@/lib/sqlite/database";
import { authenticate, register, passwordHash, randomToken } from "@/lib/sqlite/auth";
import { cookieOptions, signIn, signOutUser } from "@/lib/sqlite/server";

export type AuthState = { error?: string; message?: string } | null;

function read(fd: FormData) {
  return {
    email: String(fd.get("email") ?? "")
      .trim()
      .toLowerCase(),
    password: String(fd.get("password") ?? ""),
  };
}
const looksLikeEmail = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function login(_prev: AuthState, fd: FormData): Promise<AuthState> {
  const { email, password } = read(fd);
  if (!looksLikeEmail(email) || !password || password.length > 1024) return { error: "Enter your email and password." };
  const id = await authenticate(database(), email, password);
  if (!id) return { error: "That email and password don't match." };
  await signIn(id);
  redirect("/");
}

export async function signup(_prev: AuthState, fd: FormData): Promise<AuthState> {
  const { email, password } = read(fd);
  const name = cleanName(String(fd.get("name") ?? ""));
  if (!name) return { error: "Tell us your name so we know what to call you." };
  if (!looksLikeEmail(email)) return { error: "Enter a valid email address." };
  if (password.length < 8 || password.length > 1024) return { error: "Use a password of 8 to 1024 characters." };
  const id = register(database(), email, name, { password: await passwordHash(password) });
  if (!id) return { error: "Couldn't create an account with this email. Try logging in." };
  await signIn(id);
  redirect("/");
}

export async function signInWithGoogle(): Promise<AuthState> {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, STUDIO_ORIGIN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !STUDIO_ORIGIN)
    return { error: "Google sign-in is unavailable. Use email and password." };
  const state = randomToken();
  (await cookies()).set("studio_oauth", state, { ...cookieOptions(), maxAge: 600 });
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: new URL("/auth/callback", STUDIO_ORIGIN).href,
    response_type: "code",
    scope: "openid email profile",
    state,
  });
  redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params);
}

export async function signOut() {
  await signOutUser();
  redirect("/login");
}

"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { login, signInWithGoogle, signup, type AuthState } from "@/app/(auth)/actions";
import { MAX_NAME } from "@/lib/profile-name";

const field = "w-full rounded-2xl border border-line bg-white px-4 py-3 outline-none focus:border-blue";

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.5l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.2 7-10.3 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/**
 * The sign-in page: Log in and Sign up as two tabs, "Continue with Google" first (one click, no password to invent),
 * then email and password. Both ways end in the same kind of account.
 */
export default function AuthForm({ google, mode, inviteOnly = false, notice = null }: { google: boolean; mode: "login" | "signup"; inviteOnly?: boolean; notice?: string | null }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? login : signup, null);
  const [googleState, googleAction, googlePending] = useActionState<AuthState, FormData>(signInWithGoogle, null);
  const [show, setShow] = useState(false);
  const isLogin = mode === "login";
  const busy = pending || googlePending;

  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href} aria-current={on ? "page" : undefined}
      className={`flex-1 rounded-xl px-4 py-2 text-center text-sm font-bold transition ${on ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}
    >
      {label}
    </Link>
  );

  return (
    <div className="grid gap-5">
      <nav aria-label="Log in or sign up" className="flex gap-1 rounded-2xl bg-[#f1f3f7] p-1">
        {tab("/login", "Log in", isLogin)}
        {tab("/signup", "Sign up", !isLogin)}
      </nav>

      <div>
        <h1 className="text-2xl font-extrabold">{isLogin ? "Welcome back" : "Create your account"}</h1>
        <p className="mt-1 text-sm text-muted">
          {isLogin
            ? "Log in to keep making lessons."
            : inviteOnly
              ? "Access is by invitation. You can sign up now and the owner will approve you."
              : "Make narrated micro-lesson videos from an idea."}
        </p>
      </div>

      {notice && <p role="alert" className="rounded-2xl bg-[#fff2d6] px-4 py-3 text-sm text-[#8e5b00]">{notice}</p>}

      {google && <>
      <form action={googleAction} className="grid gap-2">
        <button
          type="submit" disabled={busy}
          className="inline-flex items-center justify-center gap-3 rounded-2xl border border-line bg-white px-5 py-3 text-sm font-bold transition hover:bg-blue-soft disabled:opacity-60"
        >
          <GoogleMark /> {googlePending ? "Opening Google…" : "Continue with Google"}
        </button>
        {googleState?.error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{googleState.error}</p>}
      </form>

      <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" /> or use your email <span className="h-px flex-1 bg-line" />
      </div>

      </>}
      <form action={action} className="grid gap-4">
        {!isLogin && (
          <label className="grid gap-1.5 text-sm font-semibold">
            Your name
            <input name="name" type="text" autoComplete="name" required maxLength={MAX_NAME} placeholder="What should we call you?" className={field} />
          </label>
        )}
        <label className="grid gap-1.5 text-sm font-semibold">
          Email
          <input name="email" type="email" autoComplete="email" required className={field} />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold">
          Password
          <span className="relative block">
            <input
              name="password" type={show ? "text" : "password"} required minLength={isLogin ? undefined : 8}
              autoComplete={isLogin ? "current-password" : "new-password"} className={field + " pr-20"}
            />
            <button
              type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted transition hover:bg-blue-soft hover:text-ink"
            >
              {show ? "Hide" : "Show"}
            </button>
          </span>
          {!isLogin && <span className="text-xs font-normal text-muted">At least 8 characters.</span>}
        </label>

        {state?.error && <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-3 text-sm text-[#b0281f]">{state.error}</p>}
        {state?.message && <p role="status" className="rounded-2xl bg-blue-soft px-4 py-3 text-sm">{state.message}</p>}

        <button
          type="submit" disabled={busy}
          className="rounded-2xl bg-blue px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-deep disabled:opacity-60"
        >
          {pending ? "One moment…" : isLogin ? "Log in" : "Sign up"}
        </button>
      </form>
    </div>
  );
}

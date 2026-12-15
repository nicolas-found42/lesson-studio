export type PostedImage = { src?: string; error?: string };

export async function postImage(body: FormData): Promise<{ ok: boolean; out: PostedImage | null }> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/slide-image", { method: "POST", body }).catch(() => null);
    if (!res) return { ok: false, out: { error: "Upload interrupted. Check your connection and try again." } };
    const out = (await res.json().catch(() => null)) as PostedImage | null;
    const hiccup = res.status === 401 || res.status === 503;
    if (hiccup && attempt === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    // Still signed out after a second try: the session really ended (another tab signed out, or it expired). Say what to do, and that nothing here is lost.
    if (res.status === 401) return { ok: false, out: { error: "Your sign-in ended. Open Lesson Studio in a new tab, sign in, then add the picture again here. Nothing on this page is lost." } };
    return { ok: res.ok && !!out?.src, out };
  }
}

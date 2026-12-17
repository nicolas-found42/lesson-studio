import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { database } from "@/lib/sqlite/database";
import { register } from "@/lib/sqlite/auth";
import { signIn } from "@/lib/sqlite/server";
import { cleanName } from "@/lib/profile-name";

export async function GET(request: NextRequest) {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, STUDIO_ORIGIN } = process.env;
  const fail = () => NextResponse.redirect(new URL("/login?error=oauth", STUDIO_ORIGIN || request.url));
  const jar = await cookies();
  const state = jar.get("studio_oauth")?.value;
  jar.delete("studio_oauth");
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  if (!STUDIO_ORIGIN || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !code || !state || state !== params.get("state")) return fail();
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        code,
        grant_type: "authorization_code",
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: new URL("/auth/callback", STUDIO_ORIGIN).href,
      }),
    });
    if (!response.ok) return fail();
    const { access_token } = await response.json();
    if (!access_token) return fail();
    const info = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + access_token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!info.ok) return fail();
    const user = await info.json();
    if (user.email_verified !== true || !user.email || !user.sub) return fail();
    const id = register(database(), user.email.toLowerCase(), cleanName(user.name || user.email), { google: user.sub });
    if (!id) return fail();
    await signIn(id);
    return NextResponse.redirect(new URL("/", STUDIO_ORIGIN));
  } catch {
    return fail();
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { isValidRenderToken } from "@/lib/render-token";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/render/") && !isValidRenderToken(request.headers.get("x-render-token"))) {
    return new NextResponse(null, { status: 404 });
  }
  if (pathname.startsWith("/api/") && !request.cookies.has("studio_session")) {
    return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/render/:path*", "/api/:path*"] };

import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

export const config = {
  matcher: ["/admin/:path*", "/api/monitors/:path*", "/api/monitors", "/api/channels/:path*", "/api/channels", "/api/settings"],
};

export async function middleware(req: NextRequest) {
  const secret = process.env.SESSION_SECRET || `pulsewatch:${process.env.ADMIN_PASSWORD ?? ""}`;
  const signedIn = !!process.env.ADMIN_PASSWORD && (await verifySessionToken(secret, req.cookies.get(SESSION_COOKIE)?.value));
  if (signedIn) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

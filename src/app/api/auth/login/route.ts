import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { createSessionToken, safeEqual, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/session";
import { hit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";
import { badRequest, readJson } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!config.adminPassword) {
    return NextResponse.json({ error: "ADMIN_PASSWORD is not set on the server" }, { status: 503 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const wait = hit(`login:${ip}`, 8, 10 * 60_000);
  if (wait > 0) {
    return NextResponse.json({ error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.` }, { status: 429, headers: { "retry-after": String(wait) } });
  }
  const body = await readJson(req);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return badRequest("Enter your password");
  if (!safeEqual(parsed.data.password, config.adminPassword)) {
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(config.sessionSecret), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}

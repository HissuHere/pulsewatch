import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export function badRequest(error: ZodError | string) {
  if (typeof error === "string") return NextResponse.json({ error }, { status: 400 });
  const first = error.issues[0];
  const where = first.path.length ? `${first.path.join(".")}: ` : "";
  return NextResponse.json({ error: `${where}${first.message}`, issues: error.issues }, { status: 400 });
}

export function notFound(what = "Not found") {
  return NextResponse.json({ error: what }, { status: 404 });
}

export function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function readJson(req: Request): Promise<unknown | undefined> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/** Never send channel webhook URLs back in full: they are credentials. */
export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/…`;
  } catch {
    return "…";
  }
}

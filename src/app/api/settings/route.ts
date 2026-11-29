import { NextResponse } from "next/server";
import { getNotice, setNotice } from "@/lib/insights";
import { noticeSchema } from "@/lib/validation";
import { badRequest, readJson } from "@/lib/api";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ notice: getNotice() });
}

/** Saves the message shown at the top of the public status page. An empty message clears it. */
export async function PUT(req: Request) {
  const body = await readJson(req);
  if (body === undefined) return badRequest("Send a JSON body");
  const parsed = noticeSchema.safeParse(body);
  if (!parsed.success) return badRequest(parsed.error);
  setNotice(parsed.data.message ? parsed.data : null);
  return NextResponse.json({ notice: getNotice() });
}

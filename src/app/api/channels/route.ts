import { NextResponse } from "next/server";
import { createChannel, listChannels } from "@/lib/repo";
import { channelSchema } from "@/lib/validation";
import { badRequest, maskUrl, readJson } from "@/lib/api";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(listChannels().map((c) => ({ id: c.id, name: c.name, kind: c.kind, url: maskUrl(c.url) })));
}

export async function POST(req: Request) {
  const body = await readJson(req);
  if (body === undefined) return badRequest("Send a JSON body");
  const parsed = channelSchema.safeParse(body);
  if (!parsed.success) return badRequest(parsed.error);
  const c = createChannel(parsed.data);
  return NextResponse.json({ id: c.id, name: c.name, kind: c.kind, url: maskUrl(c.url) }, { status: 201 });
}

import { NextResponse } from "next/server";
import { deleteChannel, listChannels } from "@/lib/repo";
import { deliver } from "@/lib/alerts";
import { notFound, parseId } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, ctx: Ctx) {
  const id = parseId((await ctx.params).id);
  if (!id || !deleteChannel(id)) return notFound("Channel not found");
  return new NextResponse(null, { status: 204 });
}

/** POST sends a test alert to this channel. */
export async function POST(_req: Request, ctx: Ctx) {
  const id = parseId((await ctx.params).id);
  const channel = id ? listChannels().find((c) => c.id === id) : undefined;
  if (!channel) return notFound("Channel not found");
  try {
    await deliver(channel, { kind: "recovered", monitor: { id: 0, name: "Test alert", target: "Pulsewatch" }, downForMs: 0, at: Date.now() });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Delivery failed" }, { status: 502 });
  }
}

import { NextResponse } from "next/server";
import { getMonitor } from "@/lib/repo";
import { checkAndRecord } from "@/lib/scheduler";
import { hit } from "@/lib/rate-limit";
import { notFound, parseId } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Runs one check right now, using the same code path as the scheduler. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = parseId((await ctx.params).id);
  const monitor = id ? getMonitor(id) : null;
  if (!id || !monitor) return notFound("Monitor not found");
  const wait = hit(`check-now:${id}`, 6, 60_000);
  if (wait > 0) {
    return NextResponse.json({ error: `Slow down. Try again in ${wait} seconds.` }, { status: 429 });
  }
  await checkAndRecord(monitor);
  const after = getMonitor(id);
  return NextResponse.json({ status: after?.status, latencyMs: after?.lastLatencyMs, error: after?.lastError });
}

import { NextResponse } from "next/server";
import { createMonitor, listMonitors } from "@/lib/repo";
import { monitorSchema } from "@/lib/validation";
import { badRequest, readJson } from "@/lib/api";
import { summarize } from "@/lib/summary";

export const dynamic = "force-dynamic";

export function GET() {
  const s = summarize({ publicOnly: false });
  const full = new Map(listMonitors().map((m) => [m.id, m]));
  return NextResponse.json({
    overall: s.overall,
    totals: s.totals,
    notice: s.notice,
    incidents: s.incidents,
    monitors: s.monitors.map((m) => ({ ...m, config: full.get(m.monitor.id) })),
  });
}

export async function POST(req: Request) {
  const body = await readJson(req);
  if (body === undefined) return badRequest("Send a JSON body");
  const parsed = monitorSchema.safeParse(body);
  if (!parsed.success) return badRequest(parsed.error);
  return NextResponse.json(createMonitor(parsed.data), { status: 201 });
}

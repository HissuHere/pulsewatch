import { NextResponse } from "next/server";
import { summarize } from "@/lib/summary";

export const dynamic = "force-dynamic";

export function GET() {
  const s = summarize({ publicOnly: true });
  return NextResponse.json(
    {
      status: s.overall,
      notice: s.notice,
      uptime30d: s.totals.uptime30d,
      monitors: s.monitors.map((m) => ({
        name: m.monitor.name,
        status: m.monitor.status,
        uptime24h: m.uptime24h,
        uptime7d: m.uptime7d,
        uptime30d: m.uptime30d,
        latencyMs: m.monitor.lastLatencyMs,
        lastCheckedAt: m.monitor.lastCheckedAt,
      })),
      incidents: s.incidents.map((i) => ({ monitor: i.monitorName, startedAt: i.startedAt, resolvedAt: i.resolvedAt })),
    },
    { headers: { "cache-control": "public, max-age=15" } },
  );
}

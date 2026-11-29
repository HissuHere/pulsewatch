import { listMonitors, windowUptime, dailyBuckets, recentIncidents, recentLatency, type Monitor, type Incident } from "./repo";
import { uptimePercent, type DayBucket } from "./uptime";

export interface MonitorSummary {
  monitor: Pick<Monitor, "id" | "name" | "type" | "status" | "lastCheckedAt" | "lastLatencyMs" | "active">;
  uptime24h: number | null;
  uptime30d: number | null;
  days: DayBucket[];
  latency: { ts: number; ok: boolean; latencyMs: number | null }[];
}

export type Overall = "operational" | "degraded" | "outage" | "empty";

export function overall(monitors: Pick<Monitor, "status" | "active">[]): Overall {
  const live = monitors.filter((m) => m.active);
  if (live.length === 0) return "empty";
  const down = live.filter((m) => m.status === "down").length;
  if (down === 0) return "operational";
  return down === live.length ? "outage" : "degraded";
}

export function summarize(opts: { publicOnly: boolean }): { monitors: MonitorSummary[]; incidents: Incident[]; overall: Overall } {
  const monitors = listMonitors({ publicOnly: opts.publicOnly });
  const summaries = monitors.map<MonitorSummary>((m) => {
    const d = windowUptime(m.id, 86400_000);
    const w = windowUptime(m.id, 30 * 86400_000);
    return {
      monitor: { id: m.id, name: m.name, type: m.type, status: m.status, lastCheckedAt: m.lastCheckedAt, lastLatencyMs: m.lastLatencyMs, active: m.active },
      uptime24h: uptimePercent(d.ok, d.total),
      uptime30d: uptimePercent(w.ok, w.total),
      days: dailyBuckets(m.id, 30),
      latency: recentLatency(m.id, 60),
    };
  });
  return { monitors: summaries, incidents: recentIncidents(10, opts.publicOnly), overall: overall(monitors) };
}

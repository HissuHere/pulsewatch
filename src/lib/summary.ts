import { listMonitors, windowUptime, dailyBuckets, recentIncidents, recentLatency, type Monitor, type Incident } from "./repo";
import { getNotice, hourlySeries, type Notice } from "./insights";
import { latencyStats, type HourBucket, type LatencyStats } from "./hours";
import { uptimePercent, type DayBucket } from "./uptime";

export interface MonitorSummary {
  monitor: Pick<Monitor, "id" | "name" | "type" | "status" | "lastCheckedAt" | "lastLatencyMs" | "lastError" | "active">;
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
  okChecks30d: number;
  totalChecks30d: number;
  latency24h: LatencyStats;
  days: DayBucket[];
  hours: HourBucket[];
  latency: { ts: number; ok: boolean; latencyMs: number | null }[];
}

export type Overall = "operational" | "degraded" | "outage" | "empty";

export interface Totals {
  total: number;
  running: number;
  down: number;
  paused: number;
  waiting: number;
  uptime30d: number | null;
  avgMs: number | null;
}

export function overall(monitors: Pick<Monitor, "status" | "active">[]): Overall {
  const live = monitors.filter((m) => m.active);
  if (live.length === 0) return "empty";
  const down = live.filter((m) => m.status === "down").length;
  if (down === 0) return "operational";
  return down === live.length ? "outage" : "degraded";
}

export function totalsOf(summaries: MonitorSummary[]): Totals {
  const live = summaries.filter((s) => s.monitor.active);
  const ok = summaries.reduce((n, s) => n + s.okChecks30d, 0);
  const all = summaries.reduce((n, s) => n + s.totalChecks30d, 0);
  const avgs = summaries.map((s) => s.latency24h.avg).filter((n): n is number => n !== null);
  return {
    total: summaries.length,
    running: live.filter((s) => s.monitor.status === "up").length,
    down: live.filter((s) => s.monitor.status === "down").length,
    paused: summaries.length - live.length,
    waiting: live.filter((s) => s.monitor.status === "unknown").length,
    uptime30d: uptimePercent(ok, all),
    avgMs: avgs.length ? Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null,
  };
}

export function summarize(opts: { publicOnly: boolean }): {
  monitors: MonitorSummary[];
  incidents: Incident[];
  overall: Overall;
  totals: Totals;
  notice: Notice | null;
} {
  const monitors = listMonitors({ publicOnly: opts.publicOnly });
  const summaries = monitors.map<MonitorSummary>((m) => {
    const d = windowUptime(m.id, 86400_000);
    const w7 = windowUptime(m.id, 7 * 86400_000);
    const w30 = windowUptime(m.id, 30 * 86400_000);
    const hours = hourlySeries(m.id, 24);
    return {
      monitor: {
        id: m.id,
        name: m.name,
        type: m.type,
        status: m.status,
        lastCheckedAt: m.lastCheckedAt,
        lastLatencyMs: m.lastLatencyMs,
        lastError: m.lastError,
        active: m.active,
      },
      uptime24h: uptimePercent(d.ok, d.total),
      uptime7d: uptimePercent(w7.ok, w7.total),
      uptime30d: uptimePercent(w30.ok, w30.total),
      okChecks30d: w30.ok,
      totalChecks30d: w30.total,
      latency24h: latencyStats(hours),
      days: dailyBuckets(m.id, 30),
      hours,
      latency: recentLatency(m.id, 48),
    };
  });
  return {
    monitors: summaries,
    incidents: recentIncidents(12, opts.publicOnly),
    overall: overall(monitors),
    totals: totalsOf(summaries),
    notice: getNotice(),
  };
}

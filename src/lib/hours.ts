export interface HourBucket {
  /** Start of the hour, in milliseconds since the epoch. */
  ts: number;
  total: number;
  ok: number;
  /** Average response time of the successful checks in this hour. */
  avgMs: number | null;
  maxMs: number | null;
}

const HOUR = 3600_000;

/** Make sure there is one bucket for each of the last `hours` hours, oldest first. */
export function fillHours(rows: HourBucket[], hours: number, now = Date.now()): HourBucket[] {
  const end = Math.floor(now / HOUR) * HOUR;
  const byTs = new Map(rows.map((r) => [r.ts, r]));
  const out: HourBucket[] = [];
  for (let i = hours - 1; i >= 0; i--) {
    const ts = end - i * HOUR;
    out.push(byTs.get(ts) ?? { ts, total: 0, ok: 0, avgMs: null, maxMs: null });
  }
  return out;
}

export interface LatencyStats {
  min: number | null;
  avg: number | null;
  max: number | null;
}

export function latencyStats(hours: HourBucket[]): LatencyStats {
  const withData = hours.filter((h) => h.avgMs !== null);
  if (withData.length === 0) return { min: null, avg: null, max: null };
  const checks = withData.reduce((n, h) => n + h.ok, 0) || 1;
  const weighted = withData.reduce((sum, h) => sum + (h.avgMs as number) * h.ok, 0);
  return {
    min: Math.round(Math.min(...withData.map((h) => h.avgMs as number))),
    avg: Math.round(weighted / checks),
    max: Math.max(...withData.map((h) => h.maxMs ?? 0)),
  };
}

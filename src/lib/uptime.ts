export interface DayBucket {
  day: string; // YYYY-MM-DD (UTC)
  total: number;
  ok: number;
}

export type DayLevel = "none" | "up" | "partial" | "down";

export function uptimePercent(ok: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((ok / total) * 10000) / 100;
}

export function dayLevel(b: Pick<DayBucket, "total" | "ok">): DayLevel {
  if (b.total === 0) return "none";
  const pct = b.ok / b.total;
  if (pct >= 0.999) return "up";
  if (pct >= 0.9) return "partial";
  return "down";
}

/** Fill gaps so the strip always has `days` entries ending at `today`. */
export function fillDays(buckets: DayBucket[], days: number, today = new Date()): DayBucket[] {
  const byDay = new Map(buckets.map((b) => [b.day, b]));
  const out: DayBucket[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const day = d.toISOString().slice(0, 10);
    out.push(byDay.get(day) ?? { day, total: 0, ok: 0 });
  }
  return out;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

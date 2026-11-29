import { db } from "./db";
import { fillHours, type HourBucket } from "./hours";
import type { Incident } from "./repo";

type Row = Record<string, unknown>;

export type NoticeTone = "info" | "maintenance" | "incident";
export interface Notice {
  message: string;
  tone: NoticeTone;
}

const NOTICE_KEY = "status_notice";

export function getNotice(): Notice | null {
  const r = db().prepare("SELECT value FROM settings WHERE key = ?").get(NOTICE_KEY) as Row | undefined;
  if (!r) return null;
  try {
    const n = JSON.parse(r.value as string) as Notice;
    return n.message ? n : null;
  } catch {
    return null;
  }
}

/** An empty message clears the notice. */
export function setNotice(notice: Notice | null): void {
  if (!notice || !notice.message.trim()) {
    db().prepare("DELETE FROM settings WHERE key = ?").run(NOTICE_KEY);
    return;
  }
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(NOTICE_KEY, JSON.stringify({ message: notice.message.trim(), tone: notice.tone }));
}

export function hourlySeries(monitorId: number, hours: number): HourBucket[] {
  const since = Date.now() - hours * 3600_000;
  const rows = db()
    .prepare(
      `SELECT (ts / 3600000) * 3600000 AS h, COUNT(*) AS total, COALESCE(SUM(ok), 0) AS ok,
              AVG(CASE WHEN ok = 1 THEN latency_ms END) AS avg_ms, MAX(latency_ms) AS max_ms
       FROM checks WHERE monitor_id = ? AND ts >= ? GROUP BY h`,
    )
    .all(monitorId, since) as Row[];
  return fillHours(
    rows.map((r) => ({
      ts: r.h as number,
      total: r.total as number,
      ok: r.ok as number,
      avgMs: r.avg_ms === null ? null : Math.round(r.avg_ms as number),
      maxMs: (r.max_ms as number | null) ?? null,
    })),
    hours,
  );
}

export interface CheckRow {
  ts: number;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  error: string | null;
}

export function recentChecks(monitorId: number, limit: number): CheckRow[] {
  const rows = db()
    .prepare("SELECT ts, ok, status_code, latency_ms, error FROM checks WHERE monitor_id = ? ORDER BY ts DESC LIMIT ?")
    .all(monitorId, limit) as Row[];
  return rows.map((r) => ({
    ts: r.ts as number,
    ok: r.ok === 1,
    statusCode: (r.status_code as number | null) ?? null,
    latencyMs: (r.latency_ms as number | null) ?? null,
    error: (r.error as string | null) ?? null,
  }));
}

export function incidentsFor(monitorId: number, limit: number): Incident[] {
  const rows = db()
    .prepare(
      `SELECT i.*, m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id = i.monitor_id
       WHERE i.monitor_id = ? ORDER BY i.started_at DESC LIMIT ?`,
    )
    .all(monitorId, limit) as Row[];
  return rows.map((r) => ({
    id: r.id as number,
    monitorId: r.monitor_id as number,
    monitorName: r.monitor_name as string,
    startedAt: r.started_at as number,
    resolvedAt: (r.resolved_at as number | null) ?? null,
    reason: (r.reason as string | null) ?? null,
  }));
}

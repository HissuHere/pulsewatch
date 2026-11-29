import { db } from "./db";
import type { MonitorInput, ChannelInput } from "./validation";
import { fillDays, type DayBucket } from "./uptime";

export interface Monitor {
  id: number;
  name: string;
  type: "http" | "tcp";
  target: string;
  intervalS: number;
  timeoutMs: number;
  expectedStatus: number | null;
  keyword: string | null;
  isPublic: boolean;
  active: boolean;
  status: "unknown" | "up" | "down";
  consecutiveFailures: number;
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export interface Channel {
  id: number;
  name: string;
  kind: "discord" | "slack" | "webhook";
  url: string;
}

export interface Incident {
  id: number;
  monitorId: number;
  monitorName: string;
  startedAt: number;
  resolvedAt: number | null;
  reason: string | null;
}

export interface CheckRecord {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  error: string | null;
}

type Row = Record<string, unknown>;

function toMonitor(r: Row): Monitor {
  return {
    id: r.id as number,
    name: r.name as string,
    type: r.type as "http" | "tcp",
    target: r.target as string,
    intervalS: r.interval_s as number,
    timeoutMs: r.timeout_ms as number,
    expectedStatus: (r.expected_status as number | null) ?? null,
    keyword: (r.keyword as string | null) ?? null,
    isPublic: r.is_public === 1,
    active: r.active === 1,
    status: r.status as Monitor["status"],
    consecutiveFailures: r.consecutive_failures as number,
    lastCheckedAt: (r.last_checked_at as number | null) ?? null,
    lastLatencyMs: (r.last_latency_ms as number | null) ?? null,
    lastError: (r.last_error as string | null) ?? null,
  };
}

export function listMonitors(opts: { publicOnly?: boolean } = {}): Monitor[] {
  const where = opts.publicOnly ? "WHERE is_public = 1" : "";
  return (db().prepare(`SELECT * FROM monitors ${where} ORDER BY name COLLATE NOCASE`).all() as Row[]).map(toMonitor);
}

export function getMonitor(id: number): Monitor | null {
  const r = db().prepare("SELECT * FROM monitors WHERE id = ?").get(id) as Row | undefined;
  return r ? toMonitor(r) : null;
}

export function createMonitor(input: MonitorInput): Monitor {
  const res = db()
    .prepare(
      `INSERT INTO monitors (name, type, target, interval_s, timeout_ms, expected_status, keyword, is_public, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(input.name, input.type, input.target, input.interval, input.timeoutMs, input.expectedStatus, input.keyword || null, input.isPublic ? 1 : 0, input.active ? 1 : 0, Date.now());
  return getMonitor(Number(res.lastInsertRowid))!;
}

export function updateMonitor(id: number, input: MonitorInput): Monitor | null {
  const res = db()
    .prepare(
      `UPDATE monitors SET name=?, type=?, target=?, interval_s=?, timeout_ms=?, expected_status=?, keyword=?, is_public=?, active=?,
         status = CASE WHEN target <> ? OR type <> ? THEN 'unknown' ELSE status END,
         consecutive_failures = CASE WHEN target <> ? OR type <> ? THEN 0 ELSE consecutive_failures END
       WHERE id = ?`,
    )
    .run(input.name, input.type, input.target, input.interval, input.timeoutMs, input.expectedStatus, input.keyword || null, input.isPublic ? 1 : 0, input.active ? 1 : 0, input.target, input.type, input.target, input.type, id);
  return res.changes ? getMonitor(id) : null;
}

export function deleteMonitor(id: number): boolean {
  return db().prepare("DELETE FROM monitors WHERE id = ?").run(id).changes > 0;
}

export function dueMonitors(now: number): Monitor[] {
  const rows = db()
    .prepare("SELECT * FROM monitors WHERE active = 1 AND (last_checked_at IS NULL OR last_checked_at + interval_s * 1000 <= ?)")
    .all(now) as Row[];
  return rows.map(toMonitor);
}

export function recordCheck(
  monitorId: number,
  ts: number,
  r: CheckRecord,
  next: { status: Monitor["status"]; consecutiveFailures: number },
) {
  const d = db();
  d.prepare("INSERT INTO checks (monitor_id, ts, ok, status_code, latency_ms, error) VALUES (?,?,?,?,?,?)").run(monitorId, ts, r.ok ? 1 : 0, r.statusCode, r.latencyMs, r.error);
  d.prepare("UPDATE monitors SET status=?, consecutive_failures=?, last_checked_at=?, last_latency_ms=?, last_error=? WHERE id=?").run(next.status, next.consecutiveFailures, ts, r.latencyMs, r.error, monitorId);
}

export function openIncident(monitorId: number, startedAt: number, reason: string | null) {
  db().prepare("INSERT INTO incidents (monitor_id, started_at, reason) VALUES (?,?,?)").run(monitorId, startedAt, reason);
}

export function openIncidentStart(monitorId: number): number | null {
  const r = db().prepare("SELECT started_at FROM incidents WHERE monitor_id = ? AND resolved_at IS NULL ORDER BY started_at DESC LIMIT 1").get(monitorId) as Row | undefined;
  return r ? (r.started_at as number) : null;
}

export function resolveIncident(monitorId: number, resolvedAt: number) {
  db().prepare("UPDATE incidents SET resolved_at=? WHERE monitor_id=? AND resolved_at IS NULL").run(resolvedAt, monitorId);
}

export function recentIncidents(limit: number, publicOnly: boolean): Incident[] {
  const rows = db()
    .prepare(
      `SELECT i.*, m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id = i.monitor_id
       ${publicOnly ? "WHERE m.is_public = 1" : ""} ORDER BY i.started_at DESC LIMIT ?`,
    )
    .all(limit) as Row[];
  return rows.map((r) => ({
    id: r.id as number,
    monitorId: r.monitor_id as number,
    monitorName: r.monitor_name as string,
    startedAt: r.started_at as number,
    resolvedAt: (r.resolved_at as number | null) ?? null,
    reason: (r.reason as string | null) ?? null,
  }));
}

export function dailyBuckets(monitorId: number, days: number): DayBucket[] {
  const since = Date.now() - days * 86400_000;
  const rows = db()
    .prepare(
      `SELECT strftime('%Y-%m-%d', ts/1000, 'unixepoch') AS day, COUNT(*) AS total, SUM(ok) AS ok
       FROM checks WHERE monitor_id = ? AND ts >= ? GROUP BY day ORDER BY day`,
    )
    .all(monitorId, since) as Row[];
  return fillDays(rows.map((r) => ({ day: r.day as string, total: r.total as number, ok: (r.ok as number) ?? 0 })), days);
}

export function windowUptime(monitorId: number, windowMs: number): { ok: number; total: number } {
  const r = db()
    .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(ok),0) AS ok FROM checks WHERE monitor_id = ? AND ts >= ?")
    .get(monitorId, Date.now() - windowMs) as Row;
  return { ok: r.ok as number, total: r.total as number };
}

export function recentLatency(monitorId: number, limit: number): { ts: number; ok: boolean; latencyMs: number | null }[] {
  const rows = db().prepare("SELECT ts, ok, latency_ms FROM checks WHERE monitor_id = ? ORDER BY ts DESC LIMIT ?").all(monitorId, limit) as Row[];
  return rows.reverse().map((r) => ({ ts: r.ts as number, ok: r.ok === 1, latencyMs: (r.latency_ms as number | null) ?? null }));
}

export function pruneChecks(retentionDays: number): number {
  return Number(db().prepare("DELETE FROM checks WHERE ts < ?").run(Date.now() - retentionDays * 86400_000).changes);
}

export function listChannels(): Channel[] {
  return (db().prepare("SELECT id, name, kind, url FROM channels ORDER BY id").all() as Row[]).map((r) => ({
    id: r.id as number,
    name: r.name as string,
    kind: r.kind as Channel["kind"],
    url: r.url as string,
  }));
}

export function createChannel(input: ChannelInput): Channel {
  const res = db().prepare("INSERT INTO channels (name, kind, url, created_at) VALUES (?,?,?,?)").run(input.name, input.kind, input.url, Date.now());
  return { id: Number(res.lastInsertRowid), ...input };
}

export function deleteChannel(id: number): boolean {
  return db().prepare("DELETE FROM channels WHERE id = ?").run(id).changes > 0;
}

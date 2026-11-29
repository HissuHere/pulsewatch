import { describe, it, expect, afterAll } from "vitest";

process.env.DB_PATH = ":memory:";

import { fillHours, latencyStats } from "@/lib/hours";
import { totalsOf, type MonitorSummary } from "@/lib/summary";
import { formatWhen, fmtPct, stateOf } from "@/lib/format";
import { noticeSchema } from "@/lib/validation";
import * as repo from "@/lib/repo";
import { getNotice, setNotice, hourlySeries, recentChecks, incidentsFor } from "@/lib/insights";
import { db, closeDb } from "@/lib/db";

afterAll(() => closeDb());

const HOUR = 3600_000;

describe("fillHours", () => {
  it("returns exactly N buckets ending at the current hour, filling gaps", () => {
    const now = Date.UTC(2026, 2, 11, 12, 30);
    const end = Math.floor(now / HOUR) * HOUR;
    const out = fillHours([{ ts: end - HOUR, total: 4, ok: 4, avgMs: 30, maxMs: 50 }], 4, now);
    expect(out.map((b) => b.ts)).toEqual([end - 3 * HOUR, end - 2 * HOUR, end - HOUR, end]);
    expect(out[2].total).toBe(4);
    expect(out[3].total).toBe(0);
  });
});

describe("latencyStats", () => {
  it("weights the average by number of successful checks", () => {
    const s = latencyStats([
      { ts: 0, total: 1, ok: 1, avgMs: 100, maxMs: 100 },
      { ts: 1, total: 3, ok: 3, avgMs: 20, maxMs: 40 },
      { ts: 2, total: 0, ok: 0, avgMs: null, maxMs: null },
    ]);
    expect(s).toEqual({ min: 20, avg: 40, max: 100 });
  });
  it("is empty without data", () => {
    expect(latencyStats([])).toEqual({ min: null, avg: null, max: null });
  });
});

describe("helpers", () => {
  it("formats times in UTC", () => {
    expect(formatWhen(Date.UTC(2026, 10, 29, 16, 5))).toBe("29 Nov, 16:05 UTC");
  });
  it("formats percentages", () => {
    expect(fmtPct(null)).toBe("No data");
    expect(fmtPct(100)).toBe("100%");
    expect(fmtPct(99.9)).toBe("99.90%");
  });
  it("maps inactive monitors to paused", () => {
    expect(stateOf({ status: "up", active: false })).toBe("paused");
    expect(stateOf({ status: "down", active: true })).toBe("down");
  });
  it("validates notices", () => {
    expect(noticeSchema.safeParse({ message: "x".repeat(501) }).success).toBe(false);
    expect(noticeSchema.parse({ message: "  Maintenance tonight  " })).toEqual({ message: "Maintenance tonight", tone: "info" });
  });
});

describe("totalsOf", () => {
  const mk = (status: "up" | "down" | "unknown", active: boolean, ok: number, total: number, avg: number | null) =>
    ({
      monitor: { id: 1, name: "x", type: "http", status, lastCheckedAt: null, lastLatencyMs: null, lastError: null, active },
      okChecks30d: ok,
      totalChecks30d: total,
      latency24h: { min: avg, avg, max: avg },
    }) as unknown as MonitorSummary;
  it("counts states and weights uptime by check volume", () => {
    const t = totalsOf([mk("up", true, 90, 100, 40), mk("down", true, 0, 100, null), mk("up", false, 10, 10, 20)]);
    expect(t).toMatchObject({ total: 3, running: 1, down: 1, paused: 1, waiting: 0 });
    expect(t.uptime30d).toBe(47.62);
    expect(t.avgMs).toBe(30);
  });
});

describe("notice and history queries", () => {
  it("stores, replaces and clears the status notice", () => {
    expect(getNotice()).toBeNull();
    setNotice({ message: "Maintenance tonight", tone: "maintenance" });
    expect(getNotice()).toEqual({ message: "Maintenance tonight", tone: "maintenance" });
    setNotice({ message: "Fixed", tone: "info" });
    expect(getNotice()?.message).toBe("Fixed");
    setNotice(null);
    expect(getNotice()).toBeNull();
  });

  it("builds hourly series, recent checks and per-monitor incidents", () => {
    const m = repo.createMonitor({
      name: "A", type: "http", target: "https://a.test", interval: 60, timeoutMs: 5000,
      expectedStatus: null, keyword: null, isPublic: true, active: true,
    });
    const now = Date.now();
    repo.recordCheck(m.id, now - 60_000, { ok: true, statusCode: 200, latencyMs: 40, error: null }, { status: "up", consecutiveFailures: 0 });
    repo.recordCheck(m.id, now - 30_000, { ok: true, statusCode: 200, latencyMs: 60, error: null }, { status: "up", consecutiveFailures: 0 });
    repo.recordCheck(m.id, now - 10_000, { ok: false, statusCode: 500, latencyMs: 30, error: "HTTP 500" }, { status: "up", consecutiveFailures: 1 });
    repo.openIncident(m.id, now - 10_000, "HTTP 500");

    const hours = hourlySeries(m.id, 24);
    expect(hours).toHaveLength(24);
    const total = hours.reduce((n, h) => n + h.total, 0);
    const ok = hours.reduce((n, h) => n + h.ok, 0);
    expect(total).toBe(3);
    expect(ok).toBe(2);
    const withAvg = hours.find((h) => h.avgMs !== null);
    expect(withAvg?.avgMs).toBe(50); // only the two successful checks are averaged

    const checks = recentChecks(m.id, 10);
    expect(checks[0].ok).toBe(false);
    expect(checks[0].error).toBe("HTTP 500");
    expect(incidentsFor(m.id, 5)).toHaveLength(1);
    expect(db().prepare("SELECT COUNT(*) AS n FROM settings").get()).toBeTruthy();
  });
});

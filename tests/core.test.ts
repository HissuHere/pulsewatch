import { describe, it, expect } from "vitest";
import { nextState } from "@/lib/state";
import { createSessionToken, verifySessionToken, safeEqual } from "@/lib/session";
import { monitorSchema, channelSchema } from "@/lib/validation";
import { uptimePercent, dayLevel, fillDays, formatDuration } from "@/lib/uptime";
import { buildTrace, mergeSeries } from "@/lib/trace";
import { buildPayload } from "@/lib/alerts";
import { hit, reset } from "@/lib/rate-limit";
import { overall } from "@/lib/summary";

describe("nextState", () => {
  const up = { status: "up", consecutiveFailures: 0 } as const;
  it("does not flip to down until the threshold is reached", () => {
    const a = nextState(up, { ok: false }, 2);
    expect(a.transition).toBe("none");
    expect(a.state).toEqual({ status: "up", consecutiveFailures: 1 });
    const b = nextState(a.state, { ok: false }, 2);
    expect(b.transition).toBe("went_down");
    expect(b.state.status).toBe("down");
  });
  it("alerts once while staying down", () => {
    const down = { status: "down", consecutiveFailures: 5 } as const;
    expect(nextState(down, { ok: false }, 2).transition).toBe("none");
  });
  it("recovers on the first success after down", () => {
    const r = nextState({ status: "down", consecutiveFailures: 3 }, { ok: true }, 2);
    expect(r.transition).toBe("recovered");
    expect(r.state).toEqual({ status: "up", consecutiveFailures: 0 });
  });
  it("first success from unknown is not a recovery", () => {
    expect(nextState({ status: "unknown", consecutiveFailures: 0 }, { ok: true }, 2).transition).toBe("none");
  });
  it("a blip resets the failure count", () => {
    const blip = nextState(up, { ok: false }, 3).state;
    expect(nextState(blip, { ok: true }, 3).state.consecutiveFailures).toBe(0);
  });
});

describe("session tokens", () => {
  it("round-trips", async () => {
    const t = await createSessionToken("secret");
    expect(await verifySessionToken("secret", t)).toBe(true);
  });
  it("rejects wrong secret, tampering, expiry and garbage", async () => {
    const t = await createSessionToken("secret", 1_000_000);
    expect(await verifySessionToken("other", t, 1_000_000)).toBe(false);
    expect(await verifySessionToken("secret", t.replace("v1.", "v1.9"), 1_000_000)).toBe(false);
    expect(await verifySessionToken("secret", t, 1_000_000 + 8 * 86400_000)).toBe(false);
    expect(await verifySessionToken("secret", "nope")).toBe(false);
    expect(await verifySessionToken("secret", undefined)).toBe(false);
  });
  it("compares in a length-safe way", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});

describe("validation", () => {
  const base = { name: "Site", interval: 60 };
  it("accepts an http monitor and applies defaults", () => {
    const m = monitorSchema.parse({ ...base, type: "http", target: "https://example.com" });
    expect(m.timeoutMs).toBe(10000);
    expect(m.isPublic).toBe(true);
    expect(m.keyword).toBeNull();
  });
  it("rejects non-http URLs and too-frequent checks", () => {
    expect(monitorSchema.safeParse({ ...base, type: "http", target: "ftp://example.com" }).success).toBe(false);
    expect(monitorSchema.safeParse({ ...base, interval: 5, type: "http", target: "https://example.com" }).success).toBe(false);
  });
  it("validates tcp targets", () => {
    expect(monitorSchema.safeParse({ ...base, type: "tcp", target: "db.example.com:5432" }).success).toBe(true);
    expect(monitorSchema.safeParse({ ...base, type: "tcp", target: "db.example.com" }).success).toBe(false);
    expect(monitorSchema.safeParse({ ...base, type: "tcp", target: "db:99999" }).success).toBe(false);
  });
  it("validates channels", () => {
    expect(channelSchema.safeParse({ name: "x", kind: "discord", url: "https://discord.com/api/webhooks/1/a" }).success).toBe(true);
    expect(channelSchema.safeParse({ name: "x", kind: "sms", url: "https://a.b" }).success).toBe(false);
  });
});

describe("uptime helpers", () => {
  it("computes percentages", () => {
    expect(uptimePercent(0, 0)).toBeNull();
    expect(uptimePercent(999, 1000)).toBe(99.9);
  });
  it("classifies days", () => {
    expect(dayLevel({ total: 0, ok: 0 })).toBe("none");
    expect(dayLevel({ total: 1000, ok: 1000 })).toBe("up");
    expect(dayLevel({ total: 100, ok: 95 })).toBe("partial");
    expect(dayLevel({ total: 100, ok: 50 })).toBe("down");
  });
  it("fills gaps to a fixed window ending today", () => {
    const days = fillDays([{ day: "2026-03-10", total: 4, ok: 4 }], 5, new Date("2026-03-11T12:00:00Z"));
    expect(days.map((d) => d.day)).toEqual(["2026-03-07", "2026-03-08", "2026-03-09", "2026-03-10", "2026-03-11"]);
    expect(days[3].total).toBe(4);
    expect(days[4].total).toBe(0);
  });
  it("formats durations", () => {
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(5 * 60_000)).toBe("5m");
    expect(formatDuration(3 * 3600_000 + 5 * 60_000)).toBe("3h 5m");
    expect(formatDuration(72 * 3600_000)).toBe("3d 0h");
  });
});

describe("trace", () => {
  it("draws one ok segment for healthy checks and starts with a move", () => {
    const segs = buildTrace(Array.from({ length: 5 }, () => ({ ok: true, latencyMs: 100 })), 500, 100);
    expect(segs).toHaveLength(1);
    expect(segs[0].ok).toBe(true);
    expect(segs[0].d.startsWith("M")).toBe(true);
    expect(segs[0].d).not.toMatch(/^ML/);
  });
  it("splits out failed checks as flat segments", () => {
    const segs = buildTrace([{ ok: true, latencyMs: 90 }, { ok: false, latencyMs: null }, { ok: true, latencyMs: 90 }], 300, 100);
    expect(segs.map((s) => s.ok)).toEqual([true, false, true]);
    for (const s of segs) expect(s.d).not.toMatch(/NaN|undefined/);
  });
  it("handles empty input", () => {
    expect(buildTrace([], 100, 50)).toHaveLength(1);
  });
  it("merges series: a column flatlines only when every monitor failed", () => {
    const partial = mergeSeries([[{ ok: true, latencyMs: 10 }], [{ ok: false, latencyMs: null }]], 3);
    expect(partial).toEqual([{ ok: true, latencyMs: 10 }]);
    const total = mergeSeries([[{ ok: false, latencyMs: null }], [{ ok: false, latencyMs: null }]], 3);
    expect(total[0].ok).toBe(false);
  });
});

describe("alerts payloads", () => {
  const down = { kind: "down", monitor: { id: 1, name: "API", target: "https://x.dev" }, reason: "HTTP 500", at: 0 } as const;
  it("builds discord, slack and webhook bodies", () => {
    expect(JSON.stringify(buildPayload("discord", down))).toContain("API is down");
    expect(JSON.stringify(buildPayload("slack", down))).toContain("HTTP 500");
    expect((buildPayload("webhook", down) as { event: string }).event).toBe("monitor.down");
  });
});

describe("rate limit", () => {
  it("blocks after the limit and resets", () => {
    reset("k");
    for (let i = 0; i < 3; i++) expect(hit("k", 3, 1000, 0)).toBe(0);
    expect(hit("k", 3, 1000, 10)).toBeGreaterThan(0);
    expect(hit("k", 3, 1000, 2000)).toBe(0);
  });
});

describe("overall", () => {
  it("summarises monitor states", () => {
    expect(overall([])).toBe("empty");
    expect(overall([{ status: "up", active: true }])).toBe("operational");
    expect(overall([{ status: "up", active: true }, { status: "down", active: true }])).toBe("degraded");
    expect(overall([{ status: "down", active: true }])).toBe("outage");
    expect(overall([{ status: "down", active: false }])).toBe("empty");
  });
});

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";

process.env.DB_PATH = ":memory:";

import { checkHttp, checkTcp } from "@/lib/checker";
import * as repo from "@/lib/repo";
import { checkAndRecord } from "@/lib/scheduler";
import { closeDb } from "@/lib/db";
import { monitorSchema } from "@/lib/validation";

let server: http.Server;
let port: number;
let mode: "ok" | "fail" = "ok";
const hooks: unknown[] = [];
let hookServer: http.Server;
let hookPort: number;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/slow") return void setTimeout(() => res.end("late"), 1500);
    if (req.url === "/teapot") return void res.writeHead(418).end("no");
    if (mode === "fail") return void res.writeHead(500).end("boom");
    res.end("hello pulsewatch");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;

  hookServer = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      hooks.push(JSON.parse(b));
      res.end("ok");
    });
  });
  await new Promise<void>((r) => hookServer.listen(0, "127.0.0.1", r));
  hookPort = (hookServer.address() as AddressInfo).port;
});

afterAll(() => {
  server.close();
  hookServer.close();
  closeDb();
});

const t = (over: object = {}) => ({ type: "http" as const, target: `http://127.0.0.1:${port}/`, timeoutMs: 1000, expectedStatus: null, keyword: null, ...over });

describe("checker", () => {
  it("passes on 200 and records latency", async () => {
    const r = await checkHttp(t());
    expect(r.ok).toBe(true);
    expect(r.statusCode).toBe(200);
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });
  it("fails on unexpected status and honours expectedStatus", async () => {
    expect((await checkHttp(t({ target: `http://127.0.0.1:${port}/teapot` }))).ok).toBe(false);
    expect((await checkHttp(t({ target: `http://127.0.0.1:${port}/teapot`, expectedStatus: 418 }))).ok).toBe(true);
  });
  it("checks keywords", async () => {
    expect((await checkHttp(t({ keyword: "pulsewatch" }))).ok).toBe(true);
    const miss = await checkHttp(t({ keyword: "absent" }));
    expect(miss.ok).toBe(false);
    expect(miss.error).toMatch(/not found/);
  });
  it("times out", async () => {
    const r = await checkHttp(t({ target: `http://127.0.0.1:${port}/slow`, timeoutMs: 300 }));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Timed out");
  });
  it("reports connection errors", async () => {
    const r = await checkHttp(t({ target: "http://127.0.0.1:1/" }));
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });
  it("checks tcp ports", async () => {
    const open = await checkTcp({ ...t(), type: "tcp", target: `127.0.0.1:${port}` });
    expect(open.ok).toBe(true);
    const free = await new Promise<number>((res) => {
      const s = net.createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => res(p));
      });
    });
    expect((await checkTcp({ ...t(), type: "tcp", target: `127.0.0.1:${free}` })).ok).toBe(false);
  });
});

describe("monitor lifecycle", () => {
  it("opens an incident and alerts once on down, then resolves and alerts on recovery", async () => {
    repo.createChannel({ name: "hook", kind: "webhook", url: `http://127.0.0.1:${hookPort}/` });
    const input = monitorSchema.parse({ name: "Local", type: "http", target: `http://127.0.0.1:${port}/`, interval: 15, timeoutMs: 1000 });
    const created = repo.createMonitor(input);

    mode = "fail";
    for (let i = 0; i < 4; i++) await checkAndRecord(repo.getMonitor(created.id)!);
    expect(repo.getMonitor(created.id)!.status).toBe("down");
    expect(hooks).toHaveLength(1); // threshold 2, then no repeat alerts
    expect((hooks[0] as { event: string }).event).toBe("monitor.down");
    expect(repo.recentIncidents(5, false)[0].resolvedAt).toBeNull();

    mode = "ok";
    await checkAndRecord(repo.getMonitor(created.id)!);
    expect(repo.getMonitor(created.id)!.status).toBe("up");
    expect(hooks).toHaveLength(2);
    expect((hooks[1] as { event: string }).event).toBe("monitor.recovered");
    expect(repo.recentIncidents(5, false)[0].resolvedAt).not.toBeNull();

    const w = repo.windowUptime(created.id, 86400_000);
    expect(w.total).toBe(5);
    expect(w.ok).toBe(1);
    expect(repo.dailyBuckets(created.id, 30)).toHaveLength(30);
  });

  it("prunes old checks and cascades deletes", () => {
    const [m] = repo.listMonitors();
    expect(repo.pruneChecks(30)).toBe(0);
    expect(repo.deleteMonitor(m.id)).toBe(true);
    expect(repo.recentIncidents(5, false)).toHaveLength(0);
  });
});

import net from "node:net";
import type { Monitor, CheckRecord } from "./repo";

export type Target = Pick<Monitor, "type" | "target" | "timeoutMs" | "expectedStatus" | "keyword">;

const MAX_BODY_BYTES = 512 * 1024;

function errorText(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return "Timed out";
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    return (cause?.code ?? cause?.message ?? e.message).slice(0, 200);
  }
  return "Unknown error";
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const dec = new TextDecoder();
  let out = "";
  let bytes = 0;
  while (bytes < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    out += dec.decode(value, { stream: true });
  }
  void reader.cancel().catch(() => undefined);
  return out;
}

export async function checkHttp(t: Target): Promise<CheckRecord> {
  const start = performance.now();
  try {
    const res = await fetch(t.target, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(t.timeoutMs),
      headers: { "user-agent": "Pulsewatch/1.0 (uptime monitor)" },
      cache: "no-store",
    });
    let body = "";
    if (t.keyword) body = await readCapped(res);
    else void res.body?.cancel().catch(() => undefined);
    const latencyMs = Math.round(performance.now() - start);
    const statusOk = t.expectedStatus ? res.status === t.expectedStatus : res.status >= 200 && res.status < 400;
    if (!statusOk) {
      const error = t.expectedStatus ? `Expected ${t.expectedStatus}, got ${res.status}` : `HTTP ${res.status}`;
      return { ok: false, statusCode: res.status, latencyMs, error };
    }
    if (t.keyword && !body.includes(t.keyword)) {
      return { ok: false, statusCode: res.status, latencyMs, error: `Keyword "${t.keyword}" not found` };
    }
    return { ok: true, statusCode: res.status, latencyMs, error: null };
  } catch (e) {
    return { ok: false, statusCode: null, latencyMs: Math.round(performance.now() - start), error: errorText(e) };
  }
}

export function checkTcp(t: Target): Promise<CheckRecord> {
  const idx = t.target.lastIndexOf(":");
  const host = t.target.slice(0, idx);
  const port = Number(t.target.slice(idx + 1));
  const start = performance.now();
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const done = (ok: boolean, error: string | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, statusCode: null, latencyMs: Math.round(performance.now() - start), error });
    };
    socket.setTimeout(t.timeoutMs, () => done(false, "Timed out"));
    socket.once("connect", () => done(true, null));
    socket.once("error", (e: NodeJS.ErrnoException) => done(false, e.code ?? e.message));
  });
}

export function runCheck(t: Target): Promise<CheckRecord> {
  return t.type === "tcp" ? checkTcp(t) : checkHttp(t);
}

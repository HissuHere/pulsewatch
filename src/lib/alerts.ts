import { listChannels, type Channel, type Monitor } from "./repo";
import { formatDuration } from "./uptime";

type MonitorRef = Pick<Monitor, "id" | "name" | "target">;

export type AlertEvent =
  | { kind: "down"; monitor: MonitorRef; reason: string | null; at: number }
  | { kind: "recovered"; monitor: MonitorRef; downForMs: number; at: number };

export function describe(e: AlertEvent): { title: string; text: string; color: number } {
  if (e.kind === "down") {
    return { title: `${e.monitor.name} is down`, text: `${e.monitor.target}${e.reason ? ` (${e.reason})` : ""}`, color: 0xc2185b };
  }
  return { title: `${e.monitor.name} is back up`, text: `${e.monitor.target} recovered after ${formatDuration(e.downForMs)}`, color: 0x0f7b66 };
}

export function buildPayload(kind: Channel["kind"], e: AlertEvent): unknown {
  const d = describe(e);
  switch (kind) {
    case "discord":
      return { embeds: [{ title: d.title, description: d.text, color: d.color, timestamp: new Date(e.at).toISOString() }] };
    case "slack":
      return { text: `*${d.title}*\n${d.text}` };
    default:
      return {
        event: e.kind === "down" ? "monitor.down" : "monitor.recovered",
        title: d.title,
        message: d.text,
        monitor: e.monitor,
        at: new Date(e.at).toISOString(),
      };
  }
}

export async function deliver(channel: Pick<Channel, "kind" | "url" | "name">, e: AlertEvent): Promise<void> {
  const res = await fetch(channel.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(buildPayload(channel.kind, e)),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${channel.name}: HTTP ${res.status}`);
}

export async function sendAlert(e: AlertEvent): Promise<void> {
  const results = await Promise.allSettled(listChannels().map((c) => deliver(c, e)));
  for (const r of results) if (r.status === "rejected") console.error("[pulsewatch] alert failed:", r.reason);
}

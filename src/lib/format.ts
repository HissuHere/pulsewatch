const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "29 Nov, 16:53 UTC". Always UTC so the server and the browser agree. */
export function formatWhen(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hh}:${mm} UTC`;
}

export function fmtPct(n: number | null): string {
  if (n === null) return "No data";
  return `${n.toFixed(n === 100 ? 0 : 2)}%`;
}

export function fmtMs(n: number | null): string {
  return n === null ? "No data" : `${n} ms`;
}

export function kindLabel(type: "http" | "tcp"): string {
  return type === "tcp" ? "Server port" : "Website or API";
}

export type StateKey = "up" | "down" | "paused" | "unknown";

export function stateOf(m: { status: "up" | "down" | "unknown"; active: boolean }): StateKey {
  return m.active ? m.status : "paused";
}

export const STATE_TEXT: Record<StateKey, string> = {
  up: "Running",
  down: "Down",
  paused: "Paused",
  unknown: "Waiting for first check",
};

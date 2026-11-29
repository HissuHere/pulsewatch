import { getMonitor, windowUptime } from "@/lib/repo";
import { uptimePercent } from "@/lib/uptime";
import { parseId } from "@/lib/api";

export const dynamic = "force-dynamic";

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function badgeSvg(label: string, value: string, color: string): string {
  const lw = 12 + label.length * 6.4;
  const vw = 12 + value.length * 6.4;
  const w = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(label)}: ${esc(value)}"><rect width="${lw}" height="20" fill="#13242B"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14">${esc(label)}</text><text x="${lw + vw / 2}" y="14">${esc(value)}</text></g></svg>`;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = parseId((await ctx.params).id.replace(/\.svg$/, ""));
  const m = id ? getMonitor(id) : null;
  const headers = { "content-type": "image/svg+xml", "cache-control": "public, max-age=60" };
  if (!m || !m.isPublic) return new Response(badgeSvg("uptime", "unknown", "#6b7c80"), { status: 404, headers });
  const w = windowUptime(m.id, 30 * 86400_000);
  const pct = uptimePercent(w.ok, w.total);
  const color = pct === null ? "#6b7c80" : pct >= 99.5 ? "#0F7B66" : pct >= 95 ? "#B7791F" : "#C2185B";
  return new Response(badgeSvg(m.name.slice(0, 24), pct === null ? "no data" : `${pct}%`, color), { headers });
}

import type { HourBucket } from "@/lib/hours";

/**
 * Response time over the last 24 hours, one point per hour.
 * The line shows how fast the service answered; pink bands mark hours with failed checks.
 */
export function LatencyChart({ hours, label }: { hours: HourBucket[]; label: string }) {
  const W = 600;
  const H = 140;
  const top = 10;
  const bottom = 4;
  const n = hours.length;
  const known = hours.map((h) => h.avgMs).filter((v): v is number => v !== null);
  const max = Math.max(100, ...known) * 1.2;
  const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const floor = H - bottom;

  const lines: string[] = [];
  const areas: string[] = [];
  let run: [number, number][] = [];
  const flush = () => {
    if (run.length === 1) run.push([run[0][0] + 0.6, run[0][1]]);
    if (run.length > 1) {
      const line = run.map(([px, py], k) => `${k ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
      lines.push(line);
      areas.push(`${line} L${run[run.length - 1][0].toFixed(1)} ${floor} L${run[0][0].toFixed(1)} ${floor} Z`);
    }
    run = [];
  };
  hours.forEach((h, i) => {
    if (h.avgMs !== null) run.push([x(i), y(h.avgMs)]);
    else flush();
  });
  flush();

  const band = W / Math.max(1, n - 1);
  return (
    <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={0} x2={W} y1={top + (H - top - bottom) * f} y2={top + (H - top - bottom) * f} className="chart-grid" />
      ))}
      {hours.map((h, i) =>
        h.total > 0 && h.ok < h.total ? (
          <rect key={h.ts} x={x(i) - band / 2} y={0} width={band} height={H} className="chart-bad" style={{ opacity: 0.25 + 0.55 * (1 - h.ok / h.total) }} />
        ) : null,
      )}
      {areas.map((d, i) => (
        <path key={`a${i}`} d={d} className="chart-area" />
      ))}
      {lines.map((d, i) => (
        <path key={`l${i}`} d={d} className="chart-line" />
      ))}
    </svg>
  );
}

/** A tiny trend line for list rows. Failed checks show as pink ticks. */
export function Spark({ points }: { points: { ok: boolean; latencyMs: number | null }[] }) {
  const W = 120;
  const H = 30;
  if (points.length < 2) return <span className="spark-empty">Not enough data</span>;
  const vals = points.map((p) => p.latencyMs ?? 0);
  const max = Math.max(1, ...vals);
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => 4 + (H - 8) * (1 - v / max);
  let d = "";
  let pen = false;
  points.forEach((p, i) => {
    if (!p.ok || p.latencyMs === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(p.latencyMs).toFixed(1)} `;
    pen = true;
  });
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Recent response times">
      {points.map((p, i) => (!p.ok ? <line key={i} x1={x(i)} x2={x(i)} y1={2} y2={H - 2} className="spark-bad" /> : null))}
      <path d={d} className="spark-line" />
    </svg>
  );
}

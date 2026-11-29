export interface BeatPoint {
  ok: boolean;
  latencyMs: number | null;
}

export interface TraceSegment {
  d: string;
  ok: boolean;
}

/**
 * Turns recent checks into a chart-recorder trace. Every check is one beat.
 * A healthy check draws an ECG-style beat (taller when the response was slower
 * than usual); a failed check draws a flat line, so an outage reads as a flatline.
 */
export function buildTrace(points: BeatPoint[], width: number, height: number): TraceSegment[] {
  if (points.length === 0) return [{ d: `M0 ${height / 2} L${width} ${height / 2}`, ok: true }];
  const slot = width / points.length;
  const base = height * 0.62;
  const lat = points.map((p) => p.latencyMs ?? 0).filter((n) => n > 0);
  const typical = lat.length ? [...lat].sort((a, b) => a - b)[Math.floor(lat.length / 2)] : 1;

  const segments: TraceSegment[] = [];
  let cur: TraceSegment | null = null;
  const push = (ok: boolean, cmd: string) => {
    if (!cur || cur.ok !== ok) {
      const last: string = cur ? cur.d.split(" ").slice(-2).join(" ").replace(/^[ML]/, "") : "";
      cur = { d: cur ? `M${last} ${cmd}` : `M${cmd}`, ok };
      segments.push(cur);
    } else {
      cur.d += ` ${cmd}`;
    }
  };

  points.forEach((p, i) => {
    const x0 = i * slot;
    const at = (f: number) => (x0 + f * slot).toFixed(1);
    if (!p.ok) {
      push(false, `L${at(0)} ${base.toFixed(1)}`);
      push(false, `L${at(1)} ${base.toFixed(1)}`);
      return;
    }
    const ratio = typical > 0 && p.latencyMs ? Math.min(2.2, Math.max(0.5, p.latencyMs / typical)) : 1;
    const peak = height * (0.14 + 0.12 * ratio); // distance from base to R peak
    const y = (dy: number) => (base + dy).toFixed(1);
    const steps: [number, number][] = [
      [0, 0], [0.12, 0], [0.2, -height * 0.07], [0.28, 0], [0.4, 0],
      [0.45, height * 0.05], [0.5, -peak], [0.56, height * 0.1], [0.6, 0],
      [0.72, 0], [0.8, -height * 0.09], [0.9, 0], [1, 0],
    ];
    for (const [f, dy] of steps) push(true, `L${at(f)} ${y(dy)}`);
  });
  // First command of the very first segment must be a move, not a line.
  if (segments[0]) segments[0].d = segments[0].d.replace(/^ML/, "M");
  return segments;
}

/** Collapse several monitors' recent checks into one series, newest last. */
export function mergeSeries(series: BeatPoint[][], length = 48): BeatPoint[] {
  const out: BeatPoint[] = [];
  for (let i = length; i >= 1; i--) {
    const column = series.map((s) => s[s.length - i]).filter((p): p is BeatPoint => !!p);
    if (column.length === 0) continue;
    const lats = column.map((p) => p.latencyMs).filter((n): n is number => n !== null);
    out.push({
      // A flatline means everything failed at once. Partial failures still show as beats
      // (the per-service strips and the headline carry that detail).
      ok: column.some((p) => p.ok),
      latencyMs: lats.length ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : null,
    });
  }
  return out;
}

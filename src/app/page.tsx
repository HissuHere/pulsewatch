import Link from "next/link";
import { config } from "@/lib/config";
import { summarize, type Overall } from "@/lib/summary";
import { buildTrace, mergeSeries } from "@/lib/trace";
import { dayLevel, formatDuration } from "@/lib/uptime";
import { AutoRefresh, RelativeTime } from "./live";

export const dynamic = "force-dynamic";

const VERDICT: Record<Overall, { text: string; bad: boolean }> = {
  operational: { text: "Everything is running", bad: false },
  degraded: { text: "Some services are down", bad: true },
  outage: { text: "Services are down", bad: true },
  empty: { text: "Nothing is being monitored yet", bad: false },
};

const STATE_LABEL = { up: "Running", down: "Down", unknown: "Waiting for first check" } as const;

export default function StatusPage() {
  const { monitors, incidents, overall } = summarize({ publicOnly: true });
  const verdict = VERDICT[overall];
  const trace = buildTrace(mergeSeries(monitors.map((m) => m.latency)), 720, 96);
  const lastCheck = monitors.reduce<number | null>((acc, m) => (m.monitor.lastCheckedAt && (!acc || m.monitor.lastCheckedAt > acc) ? m.monitor.lastCheckedAt : acc), null);

  return (
    <main className="wrap">
      <AutoRefresh seconds={30} />
      <header className="topbar">
        <Link href="/" className="brand">{config.siteName}</Link>
        <Link href="/admin" className="quiet">Admin</Link>
      </header>

      <section className="paper" aria-labelledby="verdict">
        <h1 id="verdict" className={`verdict${verdict.bad ? " bad" : ""}`}>{verdict.text}</h1>
        <p className="verdict-sub">
          {lastCheck ? <>Last check <RelativeTime ts={lastCheck} />.</> : "Checks start as soon as you add a monitor."}
        </p>
        <svg className="trace" viewBox="0 0 720 96" preserveAspectRatio="none" role="img" aria-label={verdict.bad ? "Heartbeat trace with flat segments where checks failed" : "Heartbeat trace of recent checks"}>
          {trace.map((s, i) => (
            <path key={i} d={s.d} pathLength={1} className={s.ok ? "t-ok" : "t-bad"} />
          ))}
        </svg>
      </section>

      <h2 className="section-title">Services</h2>
      {monitors.length === 0 && <p className="empty">No public services to show.</p>}
      {monitors.map(({ monitor, uptime24h, uptime30d, days }) => (
        <article className="row" key={monitor.id}>
          <div className="row-head">
            <h3 className="row-name">{monitor.name}</h3>
            <span className="state">
              <span className={`mark ${monitor.active ? monitor.status : "paused"}`} aria-hidden="true" />
              {monitor.active ? STATE_LABEL[monitor.status] : "Paused"}
            </span>
          </div>
          <div className="strip" role="img" aria-label={`Daily availability for the last 30 days. 30-day uptime ${uptime30d ?? "unknown"}%`}>
            {days.map((d) => (
              <i key={d.day} className={dayLevel(d)} title={`${d.day}: ${d.total ? `${((d.ok / d.total) * 100).toFixed(1)}% up` : "no data"}`} />
            ))}
          </div>
          <div className="row-meta">
            <span>30 days ago</span>
            <span>
              {uptime30d !== null ? `${uptime30d}% over 30 days` : "No data yet"}
              {uptime24h !== null ? `, ${uptime24h}% today` : ""}
              {monitor.lastLatencyMs !== null && monitor.status === "up" ? `, ${monitor.lastLatencyMs} ms` : ""}
            </span>
            <span>Today</span>
          </div>
        </article>
      ))}

      <h2 className="section-title">Recent incidents</h2>
      {incidents.length === 0 ? (
        <p className="empty">No incidents recorded.</p>
      ) : (
        <ul className="incidents">
          {incidents.map((i) => (
            <li key={i.id}>
              <span className="what">{i.monitorName} {i.resolvedAt ? "was down" : "is down"}</span>
              <span className="quiet">
                {new Date(i.startedAt).toUTCString().replace(" GMT", " UTC")}
                {i.resolvedAt ? `, resolved after ${formatDuration(i.resolvedAt - i.startedAt)}` : ", still ongoing"}
              </span>
              {i.reason && <span className="quiet">{i.reason}</span>}
            </li>
          ))}
        </ul>
      )}

      <footer className="foot">
        <span>Refreshes every 30 seconds</span>
        <a href="/api/status">JSON feed</a>
      </footer>
    </main>
  );
}

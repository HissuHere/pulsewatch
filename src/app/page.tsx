import Link from "next/link";
import { config } from "@/lib/config";
import { summarize, type Overall } from "@/lib/summary";
import { buildTrace, mergeSeries } from "@/lib/trace";
import { dayLevel, formatDuration } from "@/lib/uptime";
import { fmtMs, fmtPct, formatWhen, kindLabel, stateOf, STATE_TEXT } from "@/lib/format";
import { AutoRefresh, RelativeTime } from "./live";
import { LatencyChart } from "./charts";
import { ChevronDown, Logo, Megaphone, StateIcon } from "./icons";

export const dynamic = "force-dynamic";

function headline(overall: Overall, t: { total: number; paused: number; running: number; down: number }) {
  const live = t.total - t.paused; // paused services are not part of the verdict
  switch (overall) {
    case "operational":
      return { title: "All systems are working", sub: live === 1 ? "The service is up and responding normally." : `All ${live} services are up and responding normally.` };
    case "degraded":
      return { title: "Some services have problems", sub: `${t.down} of ${live} services ${t.down === 1 ? "is" : "are"} down. The rest are working normally.` };
    case "outage":
      return { title: "Services are down right now", sub: "We are aware of the problem. This page updates by itself." };
    default:
      return { title: "Nothing is being monitored yet", sub: "Sign in to the admin page and add your first service." };
  }
}

export default function StatusPage() {
  const { monitors, incidents, overall, totals, notice } = summarize({ publicOnly: true });
  const head = headline(overall, totals);
  const trace = buildTrace(mergeSeries(monitors.map((m) => m.latency)), 720, 96);
  const lastCheck = monitors.reduce<number | null>((acc, m) => (m.monitor.lastCheckedAt && (!acc || m.monitor.lastCheckedAt > acc) ? m.monitor.lastCheckedAt : acc), null);

  return (
    <main className="wrap">
      <AutoRefresh seconds={15} />
      <header className="topbar">
        <Link href="/" className="brand">
          <Logo />
          {config.siteName}
        </Link>
        <Link href="/admin" className="toplink">Admin</Link>
      </header>

      {notice && (
        <div className={`notice ${notice.tone}`} role="status">
          <Megaphone />
          <p>{notice.message}</p>
        </div>
      )}

      <section className={`hero ${overall}`} aria-labelledby="verdict">
        <div className="hero-top">
          <span className="badge">
            <span className="dot" aria-hidden="true" />
            {overall === "operational" ? "Operational" : overall === "empty" ? "Not set up" : overall === "degraded" ? "Partial outage" : "Major outage"}
          </span>
          <span className="hero-when">{lastCheck ? <>Checked <RelativeTime ts={lastCheck} /></> : "No checks yet"}</span>
        </div>
        <h1 id="verdict" className="verdict">{head.title}</h1>
        <p className="hero-sub">{head.sub}</p>

        {totals.total > 0 && (
          <dl className="hero-stats">
            <div>
              <dd>{fmtPct(totals.uptime30d)}</dd>
              <dt>Uptime over 30 days</dt>
            </div>
            <div>
              <dd>{fmtMs(totals.avgMs)}</dd>
              <dt>Average response</dt>
            </div>
            <div>
              <dd>{totals.running} of {totals.total - totals.paused}</dd>
              <dt>Services running</dt>
            </div>
          </dl>
        )}

        <svg className="trace" viewBox="0 0 720 96" preserveAspectRatio="none" role="img" aria-label="Heartbeat of recent checks. A flat line means every check failed.">
          <defs>
            <linearGradient id="traceGrad" gradientUnits="userSpaceOnUse" x1="0" x2="720" y1="0" y2="0">
              <stop offset="0" stopColor="var(--trace-a)" />
              <stop offset="1" stopColor="var(--trace-b)" />
            </linearGradient>
          </defs>
          {trace.map((s, i) => (
            <path key={i} d={s.d} pathLength={1} className={s.ok ? "t-ok" : "t-bad"} />
          ))}
        </svg>
        <p className="trace-note">Each beat is one check. A flat line means every service failed that check.</p>
      </section>

      <div className="section-head">
        <h2>Services</h2>
        <ul className="legend" aria-label="How to read the history bars">
          <li><i className="up" />No problems</li>
          <li><i className="partial" />Some downtime</li>
          <li><i className="down" />Mostly down</li>
          <li><i className="none" />No data</li>
        </ul>
      </div>

      {monitors.length === 0 && <p className="empty">No public services to show.</p>}
      {monitors.map((s) => {
        const state = stateOf(s.monitor);
        const mine = incidents.filter((i) => i.monitorId === s.monitor.id).slice(0, 3);
        return (
          <details className="svc" key={s.monitor.id}>
            <summary>
              <div className="svc-head">
                <div>
                  <h3 className="svc-name">{s.monitor.name}</h3>
                  <p className="svc-kind">{kindLabel(s.monitor.type)}</p>
                </div>
                <span className={`pill ${state}`}>
                  <StateIcon state={state} />
                  {STATE_TEXT[state]}
                  {state === "up" && s.monitor.lastLatencyMs !== null && <span className="pill-ms">{s.monitor.lastLatencyMs} ms</span>}
                </span>
              </div>
              <div className="strip" role="img" aria-label={`Daily history for the last 30 days. Uptime over 30 days: ${fmtPct(s.uptime30d)}`}>
                {s.days.map((d) => (
                  <i key={d.day} className={dayLevel(d)} title={`${d.day}: ${d.total ? `${((d.ok / d.total) * 100).toFixed(1)}% up` : "no data"}`} />
                ))}
              </div>
              <div className="svc-meta">
                <span>30 days ago</span>
                <span className="svc-uptime"><b>{fmtPct(s.uptime30d)}</b> uptime</span>
                <span className="svc-more">Details <ChevronDown /></span>
              </div>
            </summary>

            <div className="svc-body">
              <div className="triple">
                <div><b>{fmtPct(s.uptime24h)}</b><span>Last 24 hours</span></div>
                <div><b>{fmtPct(s.uptime7d)}</b><span>Last 7 days</span></div>
                <div><b>{fmtPct(s.uptime30d)}</b><span>Last 30 days</span></div>
              </div>
              <h4 className="mini-title">Response time, last 24 hours</h4>
              <LatencyChart hours={s.hours} label={`Response time of ${s.monitor.name} over the last 24 hours`} />
              <div className="chart-foot">
                <span>24 hours ago</span>
                <span>
                  fastest {fmtMs(s.latency24h.min)}, average {fmtMs(s.latency24h.avg)}, slowest {fmtMs(s.latency24h.max)}
                </span>
                <span>Now</span>
              </div>
              {state === "down" && s.monitor.lastError && <p className="why">Latest error: {s.monitor.lastError}</p>}
              {mine.length > 0 && (
                <>
                  <h4 className="mini-title">Past problems</h4>
                  <ul className="mini-list">
                    {mine.map((i) => (
                      <li key={i.id}>
                        <span>{formatWhen(i.startedAt)}</span>
                        <span>{i.resolvedAt ? `Fixed after ${formatDuration(i.resolvedAt - i.startedAt)}` : "Still ongoing"}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </details>
        );
      })}

      <div className="section-head"><h2>Incident history</h2></div>
      {incidents.length === 0 ? (
        <p className="empty">No incidents recorded. That is the goal.</p>
      ) : (
        <ol className="timeline">
          {incidents.map((i) => (
            <li key={i.id} className={i.resolvedAt ? "done" : "live"}>
              <div className="tl-top">
                <b>{i.monitorName} {i.resolvedAt ? "had an outage" : "is down"}</b>
                <span className={`tag ${i.resolvedAt ? "fixed" : "ongoing"}`}>{i.resolvedAt ? "Resolved" : "Ongoing"}</span>
              </div>
              <p>
                Started {formatWhen(i.startedAt)}
                {i.resolvedAt ? `. Lasted ${formatDuration(i.resolvedAt - i.startedAt)}.` : ". We are working on it."}
              </p>
              {i.reason && <p className="tl-why">Cause reported: {i.reason}</p>}
            </li>
          ))}
        </ol>
      )}

      <footer className="foot">
        <span>This page refreshes by itself every 15 seconds, and as soon as you return to this tab.</span>
        <a href="/api/status">JSON feed</a>
        <span>Powered by Pulsewatch</span>
      </footer>
    </main>
  );
}

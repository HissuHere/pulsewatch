"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RelativeTime } from "../live";
import { LatencyChart, Spark } from "../charts";
import { StateIcon } from "../icons";
import { fmtMs, fmtPct, formatWhen, stateOf, STATE_TEXT, type StateKey } from "@/lib/format";
import { formatDuration } from "@/lib/uptime";
import { RowsSkeleton, StatsSkeleton } from "./skeleton";

interface MonitorConfig {
  id: number; name: string; type: "http" | "tcp"; target: string; intervalS: number; timeoutMs: number;
  expectedStatus: number | null; keyword: string | null; isPublic: boolean; active: boolean;
  status: "unknown" | "up" | "down"; lastCheckedAt: number | null; lastLatencyMs: number | null; lastError: string | null;
}
interface Hour { ts: number; total: number; ok: number; avgMs: number | null; maxMs: number | null }
interface Row {
  monitor: { id: number };
  uptime24h: number | null; uptime7d: number | null; uptime30d: number | null;
  latency24h: { min: number | null; avg: number | null; max: number | null };
  hours: Hour[];
  latency: { ts: number; ok: boolean; latencyMs: number | null }[];
  config: MonitorConfig;
}
interface Totals { total: number; running: number; down: number; paused: number; waiting: number; uptime30d: number | null; avgMs: number | null }
interface Notice { message: string; tone: "info" | "maintenance" | "incident" }
interface Channel { id: number; name: string; kind: "discord" | "slack" | "webhook"; url: string }
interface Detail { id?: number;
  checks: { ts: number; ok: boolean; statusCode: number | null; latencyMs: number | null; error: string | null }[];
  incidents: { id: number; startedAt: number; resolvedAt: number | null; reason: string | null }[];
}

const blank = { name: "", type: "http" as "http" | "tcp", target: "", interval: 60, timeoutMs: 10000, expectedStatus: "", keyword: "", isPublic: true, active: true };
type Form = typeof blank;

const TEMPLATES: { label: string; f: Partial<Form> }[] = [
  { label: "Website", f: { type: "http", name: "My website", target: "https://", interval: 60, expectedStatus: "", keyword: "" } },
  { label: "API health check", f: { type: "http", name: "API", target: "https://api.example.com/health", interval: 30, expectedStatus: "200" } },
  { label: "Postgres database", f: { type: "tcp", name: "Database", target: "localhost:5432", interval: 60 } },
  { label: "Redis", f: { type: "tcp", name: "Redis", target: "localhost:6379", interval: 60 } },
  { label: "SSH server", f: { type: "tcp", name: "SSH", target: "my-server.com:22", interval: 120 } },
];

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

export function Dashboard() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [filter, setFilter] = useState<"all" | StateKey>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const [checkNote, setCheckNote] = useState<Record<number, string>>({});
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());
  const [removing, setRemoving] = useState<Set<number>>(new Set());
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const fails = useRef(0);
  const openRef = useRef<number | null>(null);
  openRef.current = openId;
  const rowsLoaded = useRef(false);
  rowsLoaded.current = rows !== null;
  const mark = (set: typeof setBusyIds, id: number, on: boolean) => set((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [m, c] = await Promise.all([call("/api/monitors", "GET"), call("/api/channels", "GET")]);
      if (m.status === 401) { router.replace("/login"); return; }
      if (!m.ok) throw new Error(m.data?.error ?? "Could not load your services.");
      setRows(m.data.monitors);
      setTotals(m.data.totals);
      setNotice(m.data.notice);
      if (c.ok) setChannels(c.data ?? []);
      setUpdatedAt(Date.now());
      fails.current = 0;
      setLoadError("");
    } catch (e) {
      fails.current += 1;
      // One missed poll is noise. Only say something once it keeps failing.
      if (fails.current >= 2 || !rowsLoaded.current) setLoadError(e instanceof Error ? e.message : "Could not load data.");
    } finally {
      setRefreshing(false);
    }
  }, [router]);

  const loadDetail = useCallback(async (id: number) => {
    const r = await call(`/api/monitors/${id}`, "GET");
    if (r.ok && openRef.current === id) setDetail({ ...r.data, id });
  }, []);

  useEffect(() => {
    void load();
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void load();
      if (openRef.current !== null) void loadDetail(openRef.current);
    };
    const id = setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, [load, loadDetail]);

  function toggleDetails(id: number) {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    openRef.current = id;
    setDetail(null);
    void loadDetail(id);
  }

  async function signOut() {
    await call("/api/auth/logout", "POST");
    router.replace("/login");
    router.refresh();
  }

  async function checkNow(c: MonitorConfig) {
    setChecking(c.id);
    const r = await call(`/api/monitors/${c.id}/check`, "POST");
    setChecking(null);
    setCheckNote((n) => ({
      ...n,
      [c.id]: !r.ok ? (r.data?.error ?? "Check failed") : r.data.status === "up" ? `Up, answered in ${r.data.latencyMs} ms` : r.data.status === "down" ? `Down: ${r.data.error ?? "no answer"}` : `Failed once (${r.data.error ?? "no answer"}). It counts as down after repeated failures.`,
    }));
    void load();
    if (openId === c.id) void loadDetail(c.id);
  }

  async function toggle(c: MonitorConfig) {
    const next = !c.active;
    mark(setBusyIds, c.id, true);
    // Show the change straight away, then let the server confirm it.
    setRows((p) => p && p.map((r) => (r.config.id === c.id ? { ...r, config: { ...r.config, active: next } } : r)));
    const r = await call(`/api/monitors/${c.id}`, "PUT", toPayload({ ...toForm(c), active: next }));
    mark(setBusyIds, c.id, false);
    if (!r.ok) setCheckNote((n) => ({ ...n, [c.id]: r.data?.error ?? `Could not ${next ? "resume" : "pause"} this service.` }));
    void load();
  }

  async function remove(c: MonitorConfig) {
    if (!confirm(`Delete "${c.name}" and all of its history? This cannot be undone.`)) return;
    mark(setBusyIds, c.id, true);
    const r = await call(`/api/monitors/${c.id}`, "DELETE");
    if (!r.ok) {
      mark(setBusyIds, c.id, false);
      setCheckNote((n) => ({ ...n, [c.id]: r.data?.error ?? "Could not delete this service." }));
      return;
    }
    mark(setRemoving, c.id, true);
    if (openId === c.id) setOpenId(null);
    setTimeout(() => {
      setRows((p) => p && p.filter((x) => x.config.id !== c.id));
      mark(setRemoving, c.id, false);
      mark(setBusyIds, c.id, false);
      void load();
    }, 200);
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows?.length ?? 0, up: 0, down: 0, paused: 0, unknown: 0 };
    for (const r of rows ?? []) c[stateOf(r.config)] += 1;
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => (filter === "all" || stateOf(r.config) === filter) && (!q || r.config.name.toLowerCase().includes(q) || r.config.target.toLowerCase().includes(q)));
  }, [rows, filter, query]);

  return (
    <>
      <div className="page-title">
        <div>
          <h1>Your services</h1>
          <p>Pulsewatch checks each one on a schedule and tells you when something stops answering.</p>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="btn" onClick={() => setEditing("new")}>Add a service</button>
          <button className="btn ghost" onClick={signOut}>Sign out</button>
        </div>
      </div>

      {loadError && <p className={`error${rows ? " soft" : ""}`} role="alert">{loadError} Retrying automatically.</p>}
      {rows === null && loadError && <p><button className="btn small" onClick={() => void load()}>Try again</button></p>}

      {rows !== null && (
        <div className="live-bar" role="status">
          <span className={`live-dot ${loadError ? "stale" : "on"}`} aria-hidden="true" />
          <span>{loadError ? "Showing the last data we got." : "Live."} Updated <RelativeTime ts={updatedAt} fallback="just now" /></span>
          <button onClick={() => void load()} disabled={refreshing}>{refreshing ? "Refreshing" : "Refresh now"}</button>
        </div>
      )}

      {rows === null && !loadError && <StatsSkeleton />}
      {totals && (
        <div className="stats">
          <div className="stat up"><b>{totals.running}</b><span>Running</span></div>
          <div className="stat down"><b>{totals.down}</b><span>Down</span></div>
          <div className="stat paused"><b>{totals.paused}</b><span>Paused</span></div>
          <div className="stat speed"><b>{fmtMs(totals.avgMs).replace("No data", "None yet")}</b><span>Average response, 24 h</span></div>
        </div>
      )}

      {editing === "new" && <MonitorForm initial={blank} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />}

      {rows?.length === 0 && editing !== "new" && (
        <div className="panel">
          <h3>Start here</h3>
          <p className="quiet">Add a website, API or server and you will see its status within a minute.</p>
          <div className="guide">
            <div><b>1. Add a service</b><span>Paste a web address, or a host and port for a server.</span></div>
            <div><b>2. We check it</b><span>Every 15 seconds or more, as often as you choose.</span></div>
            <div><b>3. Get alerted</b><span>Add a Discord or Slack link below to be told when it breaks.</span></div>
          </div>
          <div className="actions"><button className="btn" onClick={() => setEditing("new")}>Add your first service</button></div>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="toolbar">
          <input type="search" placeholder="Search by name or address" aria-label="Search services" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips" role="group" aria-label="Filter by state">
            {([["all", "All"], ["up", "Running"], ["down", "Down"], ["paused", "Paused"]] as const).map(([k, label]) => (
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} ({counts[k]})</button>
            ))}
          </div>
        </div>
      )}

      {rows === null && !loadError && <RowsSkeleton />}
      {rows && rows.length > 0 && visible.length === 0 && <p className="empty">Nothing matches. Clear the search or pick another filter.</p>}

      {visible.map((r) => {
        const c = r.config;
        const state = stateOf(c);
        return editing === c.id ? (
          <MonitorForm key={c.id} id={c.id} initial={toForm(c)} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />
        ) : (
          <article className={`mon ${state}${removing.has(c.id) ? " removing" : ""}`} key={c.id} aria-busy={busyIds.has(c.id) || undefined}>
            <div className="mon-main">
              <div>
                <h3 className="mon-name">
                  {c.name}
                  <span className={`pill ${state}`}><StateIcon state={state} />{STATE_TEXT[state]}</span>
                </h3>
                <p className="mon-target">{c.type === "tcp" ? "Port check" : "Web check"}: {c.target} every {c.intervalS}s{c.isPublic ? "" : ", hidden from the status page"}</p>
              </div>
              <Spark points={r.latency} />
              <div className="mon-nums">
                <span><b>{fmtPct(r.uptime30d)}</b>30-day uptime</span>
                <span><b>{c.status === "up" && c.lastLatencyMs !== null ? `${c.lastLatencyMs} ms` : "None"}</b>Last response</span>
                <span><b><RelativeTime ts={c.lastCheckedAt} fallback="Not yet" /></b>Last checked</span>
              </div>
            </div>
            {c.status === "down" && c.lastError && <p className="mon-error">Latest error: {c.lastError}</p>}
            {checkNote[c.id] && <p className="quiet" role="status" style={{ marginTop: 8 }}>{checkNote[c.id]}</p>}
            <div className="actions">
              <button className="btn small" disabled={checking === c.id} onClick={() => checkNow(c)}>{checking === c.id ? <><span className="spin-ico spin" aria-hidden="true" />Checking</> : "Check now"}</button>
              <button className="btn ghost small" aria-expanded={openId === c.id} onClick={() => toggleDetails(c.id)}>{openId === c.id ? "Hide details" : "Details"}</button>
              <button className="btn ghost small" onClick={() => setEditing(c.id)}>Edit</button>
              <button className="btn ghost small" disabled={busyIds.has(c.id)} onClick={() => toggle(c)}>{c.active ? "Pause" : "Resume"}</button>
              <button className="btn danger small" disabled={busyIds.has(c.id)} onClick={() => remove(c)}>{busyIds.has(c.id) ? "Deleting" : "Delete"}</button>
            </div>

            {openId === c.id && (
              <div className="detail">
                <div className="detail-cols">
                  <div>
                    <h4 className="mini-title" style={{ marginTop: 0 }}>Response time, last 24 hours</h4>
                    <LatencyChart hours={r.hours} label={`Response time of ${c.name} over the last 24 hours`} />
                    <div className="chart-foot">
                      <span>24 hours ago</span>
                      <span>fastest {fmtMs(r.latency24h.min)}, average {fmtMs(r.latency24h.avg)}, slowest {fmtMs(r.latency24h.max)}</span>
                      <span>Now</span>
                    </div>
                    <p className="quiet" style={{ marginTop: 10 }}>Uptime: {fmtPct(r.uptime24h)} today, {fmtPct(r.uptime7d)} this week, {fmtPct(r.uptime30d)} this month.</p>
                  </div>
                  <div>
                    <h4 className="mini-title" style={{ marginTop: 0 }}>Latest checks</h4>
                    {!detail || detail.id !== c.id ? <div role="status" aria-label="Loading checks"><span className="skel skel-line" /><span className="skel skel-line w80" /><span className="skel skel-line w60" /><span className="skel skel-line w80" /></div> : detail.checks.length === 0 ? <p className="quiet">No checks yet.</p> : (
                      <table className="table">
                        <thead><tr><th>When</th><th>Result</th><th>Time</th></tr></thead>
                        <tbody>
                          {detail.checks.slice(0, 8).map((k) => (
                            <tr key={k.ts}>
                              <td>{formatWhen(k.ts).replace(" UTC", "")}</td>
                              <td><span className={`res ${k.ok ? "ok" : "bad"}`}>{k.ok ? "Up" : (k.error ?? "Failed")}</span></td>
                              <td>{k.latencyMs !== null ? `${k.latencyMs} ms` : "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
                {detail && detail.id === c.id && detail.incidents.length > 0 && (
                  <>
                    <h4 className="mini-title">Past outages</h4>
                    <ul className="mini-list">
                      {detail.incidents.slice(0, 5).map((i) => (
                        <li key={i.id}>
                          <span>{formatWhen(i.startedAt)}{i.reason ? `, ${i.reason}` : ""}</span>
                          <span>{i.resolvedAt ? `Lasted ${formatDuration(i.resolvedAt - i.startedAt)}` : "Still down"}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}

      <NoticeEditor current={notice} onSaved={(n) => { setNotice(n); }} />

      <h2 className="section-head" style={{ fontSize: "1.35rem", fontWeight: 800 }}>Alert channels</h2>
      <p className="quiet" style={{ marginTop: -4 }}>When a service goes down, and again when it comes back, Pulsewatch posts to every channel below.</p>
      <ChannelList channels={channels} reload={load} />
    </>
  );
}

function toForm(c: MonitorConfig): Form {
  return { name: c.name, type: c.type, target: c.target, interval: c.intervalS, timeoutMs: c.timeoutMs, expectedStatus: c.expectedStatus?.toString() ?? "", keyword: c.keyword ?? "", isPublic: c.isPublic, active: c.active };
}

function toPayload(f: Form) {
  return {
    name: f.name, type: f.type, target: f.target, interval: Number(f.interval), timeoutMs: Number(f.timeoutMs), isPublic: f.isPublic, active: f.active,
    expectedStatus: f.type === "http" && f.expectedStatus !== "" ? Number(f.expectedStatus) : null,
    keyword: f.type === "http" && f.keyword.trim() ? f.keyword.trim() : null,
  };
}

function MonitorForm({ id, initial, onDone, onCancel }: { id?: number; initial: Form; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState<Form>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await call(id ? `/api/monitors/${id}` : "/api/monitors", id ? "PUT" : "POST", toPayload(f));
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.data?.error ?? "Could not save this service");
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h3>{id ? "Edit service" : "Add a service"}</h3>
      <p className="quiet">{f.type === "http" ? "Pulsewatch opens this address like a browser would. A response from 200 to 399 counts as up." : "Pulsewatch tries to open a connection to this port. If it connects, the server is up."}</p>
      {!id && (
        <div className="tmpls">
          <span className="quiet">Start from:</span>
          {TEMPLATES.map((t) => (
            <button type="button" key={t.label} className="chip" aria-pressed={false} onClick={() => setF((p) => ({ ...p, ...t.f }))}>{t.label}</button>
          ))}
        </div>
      )}
      <div className="grid2">
        <div className="field">
          <label htmlFor="m-name">Name</label>
          <input id="m-name" type="text" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="Marketing site" />
          <span className="hint">Shown on the status page.</span>
        </div>
        <div className="field">
          <label htmlFor="m-type">What to check</label>
          <select id="m-type" value={f.type} onChange={(e) => set("type", e.target.value as Form["type"])}>
            <option value="http">A web page or API</option>
            <option value="tcp">A server port</option>
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="m-target">{f.type === "http" ? "Web address" : "Host and port"}</label>
        <input id="m-target" type="text" value={f.target} onChange={(e) => set("target", e.target.value)} required placeholder={f.type === "http" ? "https://example.com/health" : "db.example.com:5432"} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="m-int">Check every (seconds)</label>
          <input id="m-int" type="number" min={15} max={86400} value={f.interval} onChange={(e) => set("interval", Number(e.target.value))} required />
          <span className="hint">15 is the fastest. 60 suits most sites.</span>
        </div>
        <div className="field">
          <label htmlFor="m-to">Give up after (milliseconds)</label>
          <input id="m-to" type="number" min={1000} max={60000} step={500} value={f.timeoutMs} onChange={(e) => set("timeoutMs", Number(e.target.value))} required />
          <span className="hint">10000 means 10 seconds.</span>
        </div>
      </div>
      {f.type === "http" && (
        <div className="grid2">
          <div className="field">
            <label htmlFor="m-status">Required status code (optional)</label>
            <input id="m-status" type="number" min={100} max={599} value={f.expectedStatus} onChange={(e) => set("expectedStatus", e.target.value)} placeholder="Any 200 to 399" />
          </div>
          <div className="field">
            <label htmlFor="m-kw">Page must contain (optional)</label>
            <input id="m-kw" type="text" value={f.keyword} onChange={(e) => set("keyword", e.target.value)} placeholder="Some text on the page" maxLength={200} />
          </div>
        </div>
      )}
      <div className="field">
        <label className="check"><input type="checkbox" checked={f.isPublic} onChange={(e) => set("isPublic", e.target.checked)} /> Show this on the public status page</label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" disabled={busy}>{busy ? "Saving" : id ? "Save changes" : "Add service"}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function NoticeEditor({ current, onSaved }: { current: Notice | null; onSaved: (n: Notice | null) => void }) {
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<Notice["tone"]>("info");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "clear">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  // Follow the server (another tab, another admin) until the user starts typing.
  useEffect(() => {
    if (!dirty) {
      setMessage(current?.message ?? "");
      setTone(current?.tone ?? "info");
    }
  }, [current, dirty]);

  async function save(clear: boolean) {
    setNote("");
    setError("");
    setBusy(clear ? "clear" : "save");
    const r = await call("/api/settings", "PUT", { message: clear ? "" : message, tone });
    setBusy("");
    if (r.ok) {
      setDirty(false);
      onSaved(r.data.notice);
      if (clear) setMessage("");
      setNote(clear ? "Notice removed from the status page." : "Notice is now showing on the status page.");
    } else setError(r.data?.error ?? "Could not save the notice");
  }

  return (
    <div className="panel">
      <h3>Message on the status page</h3>
      <p className="quiet">Use this for planned maintenance or to say you are looking into a problem. It appears at the top of the public page until you remove it.</p>
      <div className="field">
        <label htmlFor="n-msg">Message</label>
        <textarea id="n-msg" value={message} onChange={(e) => { setDirty(true); setMessage(e.target.value); }} maxLength={500} placeholder="Example: We are upgrading our database tonight from 22:00 to 23:00 UTC. Short interruptions are expected." />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="n-tone">Style</label>
          <select id="n-tone" value={tone} onChange={(e) => { setDirty(true); setTone(e.target.value as Notice["tone"]); }}>
            <option value="info">Information (blue)</option>
            <option value="maintenance">Planned maintenance (amber)</option>
            <option value="incident">Problem we are fixing (red)</option>
          </select>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {note && <p className="ok-note" role="status">{note}</p>}
      <div className="actions">
        <button className="btn" onClick={() => save(false)} disabled={!message.trim() || busy !== ""}>{busy === "save" ? "Publishing" : "Show on status page"}</button>
        {current && <button className="btn ghost" onClick={() => save(true)} disabled={busy !== ""}>{busy === "clear" ? "Removing" : "Remove message"}</button>}
        {current && !dirty && <span className="quiet">Live on the status page now.</span>}
      </div>
    </div>
  );
}

function ChannelList({ channels, reload }: { channels: Channel[] | null; reload: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Channel["kind"]>("discord");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<Record<number, "test" | "remove">>({});
  const work = (id: number, v: "test" | "remove" | null) => setWorking((p) => { const n = { ...p }; if (v) n[id] = v; else delete n[id]; return n; });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await call("/api/channels", "POST", { name, kind, url });
    setBusy(false);
    if (r.ok) { setName(""); setUrl(""); reload(); } else setError(r.data?.error ?? "Could not add the channel");
  }

  async function test(c: Channel) {
    setNote("");
    setError("");
    work(c.id, "test");
    const r = await call(`/api/channels/${c.id}`, "POST");
    work(c.id, null);
    if (r.ok) setNote(`Test message sent to ${c.name}. Check the channel to confirm it arrived.`); else setError(`Test failed: ${r.data?.error ?? "no response"}`);
  }

  async function remove(c: Channel) {
    if (!confirm(`Remove the channel "${c.name}"?`)) return;
    work(c.id, "remove");
    const r = await call(`/api/channels/${c.id}`, "DELETE");
    work(c.id, null);
    if (!r.ok) setError(r.data?.error ?? "Could not remove the channel.");
    reload();
  }

  return (
    <>
      {channels === null && <div role="status" aria-label="Loading channels">{[0, 1].map((i) => <div className="channel" key={i}><span className="skel skel-line w40" /><span className="skel skel-btn" /></div>)}</div>}
      {channels?.length === 0 && <p className="empty">No channels yet, so nobody is alerted. Add a Discord, Slack or webhook link below.</p>}
      {(channels ?? []).map((c) => (
        <div className={`channel${working[c.id] ? " dim" : ""}`} key={c.id}>
          <div><span className="kind">{c.kind}</span><b>{c.name}</b> <span className="quiet">{c.url}</span></div>
          <div className="actions" style={{ marginTop: 0 }}>
            <button className="btn ghost small" disabled={!!working[c.id]} onClick={() => test(c)}>{working[c.id] === "test" ? "Sending" : "Send test message"}</button>
            <button className="btn danger small" disabled={!!working[c.id]} onClick={() => remove(c)}>{working[c.id] === "remove" ? "Removing" : "Remove"}</button>
          </div>
        </div>
      ))}
      {note && <p className="ok-note" role="status">{note}</p>}
      <form className="panel" onSubmit={add}>
        <h3>Add an alert channel</h3>
        <div className="grid2">
          <div className="field">
            <label htmlFor="c-name">Name</label>
            <input id="c-name" type="text" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="Team alerts" />
          </div>
          <div className="field">
            <label htmlFor="c-kind">Where</label>
            <select id="c-kind" value={kind} onChange={(e) => setKind(e.target.value as Channel["kind"])}>
              <option value="discord">Discord</option>
              <option value="slack">Slack</option>
              <option value="webhook">Any other app (JSON webhook)</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="c-url">Webhook link</label>
          <input id="c-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder={kind === "discord" ? "https://discord.com/api/webhooks/..." : kind === "slack" ? "https://hooks.slack.com/services/..." : "https://your-app.com/hooks/pulsewatch"} />
          <span className="hint">{kind === "discord" ? "In Discord: channel settings, Integrations, Webhooks, New Webhook, Copy URL." : kind === "slack" ? "Create an Incoming Webhook in your Slack app settings and paste its URL." : "Pulsewatch sends a JSON message to this address."} The link is stored on your server and is shown here with its path hidden.</span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? "Adding" : "Add channel"}</button>
      </form>
    </>
  );
}

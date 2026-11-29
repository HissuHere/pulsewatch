"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RelativeTime } from "../live";

interface MonitorConfig {
  id: number; name: string; type: "http" | "tcp"; target: string; intervalS: number; timeoutMs: number;
  expectedStatus: number | null; keyword: string | null; isPublic: boolean; active: boolean;
  status: "unknown" | "up" | "down"; lastCheckedAt: number | null; lastLatencyMs: number | null; lastError: string | null;
}
interface Row { monitor: { id: number }; uptime30d: number | null; config: MonitorConfig }
interface Channel { id: number; name: string; kind: "discord" | "slack" | "webhook"; url: string }

const blank = { name: "", type: "http" as "http" | "tcp", target: "", interval: 60, timeoutMs: 10000, expectedStatus: "", keyword: "", isPublic: true, active: true };
type Form = typeof blank;

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, data };
}

export function Dashboard() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<number | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([call("/api/monitors", "GET"), call("/api/channels", "GET")]);
      if (!m.ok) throw new Error(m.data?.error ?? "Could not load monitors");
      setRows(m.data.monitors);
      setChannels(c.data ?? []);
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load data");
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 10000);
    return () => clearInterval(id);
  }, [load]);

  async function signOut() {
    await call("/api/auth/logout", "POST");
    router.replace("/login");
    router.refresh();
  }

  async function toggle(c: MonitorConfig) {
    await call(`/api/monitors/${c.id}`, "PUT", toPayload({ ...toForm(c), active: !c.active }));
    void load();
  }

  async function remove(c: MonitorConfig) {
    if (!confirm(`Delete "${c.name}" and its history? This cannot be undone.`)) return;
    await call(`/api/monitors/${c.id}`, "DELETE");
    void load();
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: "2rem" }}>Monitors</h1>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="btn" onClick={() => setEditing("new")}>Add monitor</button>
          <button className="btn ghost" onClick={signOut}>Sign out</button>
        </div>
      </div>

      {loadError && <p className="error" role="alert">{loadError}</p>}
      {editing === "new" && <MonitorForm initial={blank} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />}

      {rows === null && !loadError && <p className="empty">Loading monitors</p>}
      {rows?.length === 0 && editing !== "new" && <p className="empty">No monitors yet. Add one to start checking a URL or a TCP port.</p>}
      {rows?.map(({ config: c, uptime30d }) =>
        editing === c.id ? (
          <MonitorForm key={c.id} id={c.id} initial={toForm(c)} onDone={() => { setEditing(null); void load(); }} onCancel={() => setEditing(null)} />
        ) : (
          <article className="row" key={c.id}>
            <div className="row-head">
              <h3 className="row-name">{c.name}</h3>
              <span className="state">
                <span className={`mark ${c.active ? c.status : "paused"}`} aria-hidden="true" />
                {c.active ? (c.status === "up" ? "Running" : c.status === "down" ? "Down" : "Waiting") : "Paused"}
              </span>
            </div>
            <div className="row-meta">
              <span>{c.target}</span>
              <span>
                Every {c.intervalS}s{c.isPublic ? "" : ", hidden from status page"}
              </span>
            </div>
            <div className="row-meta">
              <span>
                Checked <RelativeTime ts={c.lastCheckedAt} fallback="not yet" />
                {c.lastLatencyMs !== null && c.status === "up" ? `, ${c.lastLatencyMs} ms` : ""}
                {uptime30d !== null ? `, ${uptime30d}% over 30 days` : ""}
              </span>
              {c.status === "down" && c.lastError && <span className="err-detail">{c.lastError}</span>}
            </div>
            <div className="actions">
              <button className="btn ghost small" onClick={() => setEditing(c.id)}>Edit</button>
              <button className="btn ghost small" onClick={() => toggle(c)}>{c.active ? "Pause" : "Resume"}</button>
              <button className="btn danger small" onClick={() => remove(c)}>Delete</button>
            </div>
          </article>
        ),
      )}

      <h2 className="section-title">Alert channels</h2>
      <p className="quiet" style={{ marginTop: 0 }}>Pulsewatch posts to every channel when a monitor goes down and when it recovers.</p>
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
    else setError(r.data?.error ?? "Could not save the monitor");
  }

  return (
    <form className="panel" onSubmit={submit}>
      <div className="grid2">
        <div className="field">
          <label htmlFor="m-name">Name</label>
          <input id="m-name" type="text" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="Marketing site" />
        </div>
        <div className="field">
          <label htmlFor="m-type">Check type</label>
          <select id="m-type" value={f.type} onChange={(e) => set("type", e.target.value as Form["type"])}>
            <option value="http">Web page or API (HTTP)</option>
            <option value="tcp">Port (TCP)</option>
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="m-target">{f.type === "http" ? "URL" : "Host and port"}</label>
        <input id="m-target" type="text" value={f.target} onChange={(e) => set("target", e.target.value)} required placeholder={f.type === "http" ? "https://example.com/health" : "db.example.com:5432"} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="m-int">Check every (seconds)</label>
          <input id="m-int" type="number" min={15} max={86400} value={f.interval} onChange={(e) => set("interval", Number(e.target.value))} required />
        </div>
        <div className="field">
          <label htmlFor="m-to">Give up after (milliseconds)</label>
          <input id="m-to" type="number" min={1000} max={60000} step={500} value={f.timeoutMs} onChange={(e) => set("timeoutMs", Number(e.target.value))} required />
        </div>
      </div>
      {f.type === "http" && (
        <div className="grid2">
          <div className="field">
            <label htmlFor="m-status">Expected status code</label>
            <input id="m-status" type="number" min={100} max={599} value={f.expectedStatus} onChange={(e) => set("expectedStatus", e.target.value)} placeholder="Any 2xx or 3xx" />
          </div>
          <div className="field">
            <label htmlFor="m-kw">Page must contain</label>
            <input id="m-kw" type="text" value={f.keyword} onChange={(e) => set("keyword", e.target.value)} placeholder="Optional text" maxLength={200} />
          </div>
        </div>
      )}
      <div className="field">
        <label className="check"><input type="checkbox" checked={f.isPublic} onChange={(e) => set("isPublic", e.target.checked)} /> Show on the public status page</label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" disabled={busy}>{busy ? "Saving" : id ? "Save changes" : "Add monitor"}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ChannelList({ channels, reload }: { channels: Channel[]; reload: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Channel["kind"]>("discord");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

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
    const r = await call(`/api/channels/${c.id}`, "POST");
    if (r.ok) setNote(`Test message sent to ${c.name}.`); else setError(`Test failed: ${r.data?.error ?? "no response"}`);
  }

  async function remove(c: Channel) {
    if (!confirm(`Remove the channel "${c.name}"?`)) return;
    await call(`/api/channels/${c.id}`, "DELETE");
    reload();
  }

  return (
    <>
      {channels.length === 0 && <p className="empty">No channels yet. Add a Discord, Slack or webhook URL to get alerts.</p>}
      {channels.map((c) => (
        <div className="row" key={c.id}>
          <div className="row-head">
            <span className="row-name">{c.name}</span>
            <span className="quiet">{c.kind} at {c.url}</span>
          </div>
          <div className="actions">
            <button className="btn ghost small" onClick={() => test(c)}>Send test message</button>
            <button className="btn danger small" onClick={() => remove(c)}>Remove</button>
          </div>
        </div>
      ))}
      {note && <p className="ok-note" role="status">{note}</p>}
      <form className="panel" onSubmit={add}>
        <div className="grid2">
          <div className="field">
            <label htmlFor="c-name">Channel name</label>
            <input id="c-name" type="text" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="Ops alerts" />
          </div>
          <div className="field">
            <label htmlFor="c-kind">Type</label>
            <select id="c-kind" value={kind} onChange={(e) => setKind(e.target.value as Channel["kind"])}>
              <option value="discord">Discord</option>
              <option value="slack">Slack</option>
              <option value="webhook">Generic webhook (JSON)</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="c-url">Webhook URL</label>
          <input id="c-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://discord.com/api/webhooks/…" />
          <span className="hint">The URL is stored on your server and only shown here with its path hidden.</span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? "Adding" : "Add channel"}</button>
      </form>
    </>
  );
}

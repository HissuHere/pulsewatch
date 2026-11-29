"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "../icons";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) {
        router.replace("/admin");
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not sign in");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <form className="login" onSubmit={submit}>
        <Logo size={32} />
        <h1>Sign in</h1>
        <p className="quiet">Enter the admin password you set in <code>ADMIN_PASSWORD</code>.</p>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
        <p className="quiet" style={{ marginTop: 22 }}><a href="/">Back to the status page</a></p>
      </form>
    </main>
  );
}

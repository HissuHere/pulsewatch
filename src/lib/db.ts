import type { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";

// node:sqlite is loaded through process.getBuiltinModule so the bundler never resolves it.
// The handle is kept on globalThis so hot reloads in development reuse one connection.
// __pwSchema remembers which table definitions that connection has already applied.
const g = globalThis as unknown as { __pwDb?: DatabaseSync; __pwSchema?: string };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS monitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('http','tcp')),
  target TEXT NOT NULL,
  interval_s INTEGER NOT NULL,
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  expected_status INTEGER,
  keyword TEXT,
  is_public INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'unknown',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_checked_at INTEGER,
  last_latency_ms INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  status_code INTEGER,
  latency_ms INTEGER,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_checks_monitor_ts ON checks(monitor_id, ts);
CREATE INDEX IF NOT EXISTS idx_checks_ts ON checks(ts);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  resolved_at INTEGER,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_incidents_monitor ON incidents(monitor_id, started_at);
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('discord','slack','webhook')),
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function db(): DatabaseSync {
  if (g.__pwDb) {
    // A long-running dev server can hold a connection that was opened before the schema
    // changed. Applying the (idempotent) schema again adds any new tables.
    if (g.__pwSchema !== SCHEMA) {
      g.__pwDb.exec(SCHEMA);
      g.__pwSchema = SCHEMA;
    }
    return g.__pwDb;
  }
  const { DatabaseSync: Ctor } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const dir = path.resolve(config.dataDir);
  const memory = process.env.DB_PATH === ":memory:";
  if (!memory) fs.mkdirSync(dir, { recursive: true });
  const handle = new Ctor(memory ? ":memory:" : path.join(dir, "pulsewatch.db"));
  handle.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  handle.exec(SCHEMA);
  g.__pwDb = handle;
  g.__pwSchema = SCHEMA;
  return handle;
}

export function closeDb() {
  g.__pwDb?.close();
  g.__pwDb = undefined;
  g.__pwSchema = undefined;
}

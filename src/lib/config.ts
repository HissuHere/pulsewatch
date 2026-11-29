function int(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  const n = raw === undefined || raw === "" ? fallback : Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export const config = {
  get siteName() {
    return process.env.SITE_NAME?.trim() || "Pulsewatch";
  },
  get dataDir() {
    return process.env.DATA_DIR || "./data";
  },
  get failureThreshold() {
    return int("FAILURE_THRESHOLD", 2, 1, 10);
  },
  get retentionDays() {
    return int("RETENTION_DAYS", 30, 1, 365);
  },
  get maxConcurrency() {
    return int("MAX_CONCURRENCY", 10, 1, 100);
  },
  get adminPassword() {
    return process.env.ADMIN_PASSWORD ?? "";
  },
  get sessionSecret() {
    // Falls back to a value derived from the admin password so a missing secret
    // never means an empty HMAC key. Set SESSION_SECRET explicitly in production.
    return process.env.SESSION_SECRET || `pulsewatch:${process.env.ADMIN_PASSWORD ?? ""}`;
  },
};

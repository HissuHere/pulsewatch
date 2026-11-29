import { config } from "./config";
import { runCheck } from "./checker";
import { dueMonitors, recordCheck, openIncident, openIncidentStart, resolveIncident, pruneChecks, getMonitor, type Monitor } from "./repo";
import { nextState } from "./state";
import { sendAlert } from "./alerts";

const TICK_MS = 5000;

interface SchedulerState {
  timer: NodeJS.Timeout;
  running: Set<number>;
  lastPrune: number;
}
const g = globalThis as unknown as { __pwScheduler?: SchedulerState };

export async function checkAndRecord(m: Monitor): Promise<void> {
  const result = await runCheck(m);
  const ts = Date.now();
  // Re-read so edits or deletes made while the check was in flight are respected.
  const fresh = getMonitor(m.id);
  if (!fresh) return;
  const { state, transition } = nextState(
    { status: fresh.status, consecutiveFailures: fresh.consecutiveFailures },
    result,
    config.failureThreshold,
  );
  recordCheck(m.id, ts, result, state);
  if (transition === "went_down") {
    openIncident(m.id, ts, result.error);
    await sendAlert({ kind: "down", monitor: fresh, reason: result.error, at: ts });
  } else if (transition === "recovered") {
    const started = openIncidentStart(m.id);
    resolveIncident(m.id, ts);
    await sendAlert({ kind: "recovered", monitor: fresh, downForMs: started ? ts - started : 0, at: ts });
  }
}

async function tick() {
  const s = g.__pwScheduler;
  if (!s) return;
  try {
    const now = Date.now();
    const due = dueMonitors(now).filter((m) => !s.running.has(m.id));
    const slots = Math.max(0, config.maxConcurrency - s.running.size);
    for (const m of due.slice(0, slots)) {
      s.running.add(m.id);
      checkAndRecord(m)
        .catch((e) => console.error("[pulsewatch] check failed:", e))
        .finally(() => s.running.delete(m.id));
    }
    if (now - s.lastPrune > 6 * 3600_000) {
      s.lastPrune = now;
      const n = pruneChecks(config.retentionDays);
      if (n) console.log(`[pulsewatch] pruned ${n} old checks`);
    }
  } catch (e) {
    console.error("[pulsewatch] tick error:", e);
  }
}

export function startScheduler() {
  if (g.__pwScheduler) return;
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  g.__pwScheduler = { timer, running: new Set(), lastPrune: 0 };
  void tick();
  console.log("[pulsewatch] scheduler started");
}

export function stopScheduler() {
  if (g.__pwScheduler) clearInterval(g.__pwScheduler.timer);
  g.__pwScheduler = undefined;
}

import { startScheduler } from "./lib/scheduler";

export function startNode() {
  if (!process.env.ADMIN_PASSWORD) {
    console.warn("[pulsewatch] ADMIN_PASSWORD is not set, so the admin dashboard stays locked until you set it.");
  }
  startScheduler();
}

export type Status = "unknown" | "up" | "down";

export interface CheckOutcome {
  ok: boolean;
}

export interface MonitorState {
  status: Status;
  consecutiveFailures: number;
}

export type Transition = "none" | "went_down" | "recovered";

/**
 * Pure state machine. A monitor only flips to "down" after `threshold`
 * consecutive failures, which keeps one dropped packet from paging anyone.
 * The first successful check after "unknown" is not a recovery.
 */
export function nextState(prev: MonitorState, outcome: CheckOutcome, threshold: number): { state: MonitorState; transition: Transition } {
  if (outcome.ok) {
    const transition: Transition = prev.status === "down" ? "recovered" : "none";
    return { state: { status: "up", consecutiveFailures: 0 }, transition };
  }
  const failures = prev.consecutiveFailures + 1;
  if (failures >= threshold) {
    const transition: Transition = prev.status === "down" ? "none" : "went_down";
    return { state: { status: "down", consecutiveFailures: failures }, transition };
  }
  return { state: { status: prev.status, consecutiveFailures: failures }, transition: "none" };
}

import { DashboardSkeleton } from "./skeleton";

export default function Loading() {
  return (
    <main className="wrap wide" aria-busy="true" aria-label="Loading admin">
      <div className="topbar"><span className="skel" style={{ height: 28, width: 160 }} /></div>
      <DashboardSkeleton />
    </main>
  );
}

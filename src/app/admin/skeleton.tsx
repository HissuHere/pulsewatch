export function StatsSkeleton() {
  return (
    <div className="stats" aria-hidden="true">
      {["up", "down", "paused", "speed"].map((k) => (
        <div className={`stat ${k}`} key={k}><span className="skel skel-num" /><span className="skel skel-line w60" /></div>
      ))}
    </div>
  );
}

export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading your services">
      {Array.from({ length: count }, (_, i) => (
        <article className="mon skeleton" key={i} aria-hidden="true">
          <div className="mon-main">
            <div><span className="skel skel-line w60" style={{ height: 18 }} /><span className="skel skel-line w80" /></div>
            <span className="skel skel-spark" />
            <div className="mon-nums"><span className="skel skel-line" style={{ width: 70 }} /><span className="skel skel-line" style={{ width: 70 }} /><span className="skel skel-line" style={{ width: 70 }} /></div>
          </div>
          <div className="actions"><span className="skel skel-btn" /><span className="skel skel-btn" /><span className="skel skel-btn" /></div>
        </article>
      ))}
      <span className="sr">Loading your services</span>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <div className="page-title">
        <div><h1>Your services</h1><p>Pulsewatch checks each one on a schedule and tells you when something stops answering.</p></div>
      </div>
      <StatsSkeleton />
      <RowsSkeleton />
    </>
  );
}

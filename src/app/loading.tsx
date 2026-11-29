export default function Loading() {
  return (
    <main className="wrap" aria-busy="true" aria-label="Loading status">
      <div className="topbar"><span className="skel skel-line w40" style={{ height: 28, width: 160 }} /></div>
      <section className="panel" style={{ padding: 28 }}>
        <span className="skel skel-line" style={{ width: 120 }} />
        <span className="skel" style={{ height: 44, width: "min(520px, 80%)", margin: "14px 0" }} />
        <span className="skel skel-line w60" />
        <span className="skel skel-chart" style={{ marginTop: 18, height: 96 }} />
      </section>
      {[0, 1, 2].map((i) => (
        <div className="panel" key={i}>
          <span className="skel skel-line w40" />
          <span className="skel skel-line w80" />
        </div>
      ))}
    </main>
  );
}

export default function SalesLoading() {
  return (
    <main className="sx" aria-busy="true">
      <p className="sx-muted" role="status">Loading sales…</p>
      <div className="sx-skel" aria-hidden="true">
        <div className="bar" style={{ width: 'min(320px, 70%)', minHeight: 34 }} />
        <div className="bar" style={{ width: 'min(480px, 90%)' }} />
        <div className="sx-kpis">
          <div className="card" /><div className="card" /><div className="card" /><div className="card" />
        </div>
        <div className="card" style={{ minHeight: 260 }} />
      </div>
    </main>
  );
}

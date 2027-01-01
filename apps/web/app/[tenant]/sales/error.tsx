'use client';

export default function SalesError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="sx">
      <div className="sx-card sx-empty" role="alert">
        <h1>Sales did not load</h1>
        <p>Something went wrong reading this business. Your records are unchanged.</p>
        <p><button className="sx-btn primary" onClick={reset}>Try again</button></p>
      </div>
    </main>
  );
}

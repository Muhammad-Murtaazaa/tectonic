import s from '../../components/workspace.module.css';

/** Shown instantly on any navigation inside a workspace while the page renders. */
export default function Loading() {
  return (
    <div className={s.page} style={{ maxWidth: 'none' }} aria-busy="true" aria-label="Loading">
      <div className={s.skelTitle} />
      <div className={s.skelKpis}>{[0, 1, 2, 3].map((i) => <div key={i} className={s.skelKpi} />)}</div>
      <div className={s.skelRows}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className={s.skelRow} />)}</div>
    </div>
  );
}

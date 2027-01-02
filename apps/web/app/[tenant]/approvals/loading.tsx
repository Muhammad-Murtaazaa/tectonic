import s from '../../../components/workspace.module.css';

export default function Loading() {
  return (
    <main className={s.page} aria-busy="true" aria-label="Loading approvals">
      <div className={s.skelTitle} />
      <div className={s.skelRows}>{[0, 1, 2, 3].map((i) => <div key={i} className={s.skelRow} />)}</div>
    </main>
  );
}

'use client';
import { useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { act } from '../../../../lib/api';
import { useDrawer } from './use-drawer';
import { TYPE_LABELS, fmtDate, fmtPKR } from './format';

export interface TbRow {
  accountId: string; code: string; name: string; type: string;
  debitMinor: number; creditMinor: number; balanceMinor: number;
}

export default function TrialBalanceClient({ tenant, rows, totalDebitMinor, totalCreditMinor }: {
  tenant: string; rows: TbRow[]; totalDebitMinor: number; totalCreditMinor: number;
}) {
  const [showZero, setShowZero] = useState(false);
  const [ledger, setLedger] = useState<any>(null);
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');
  const drawerRef = useDrawer(!!ledger, () => setLedger(null));
  const visible = rows.filter((r) => showZero || r.debitMinor > 0 || r.creditMinor > 0);
  const diff = totalDebitMinor - totalCreditMinor;

  async function openLedger(row: TbRow) {
    setLoading(row.accountId); setError('');
    try { setLedger(await act('finance.getLedger', { accountId: row.accountId })); }
    catch (e: any) { setError(e?.message || 'Could not load the ledger'); }
    finally { setLoading(''); }
  }
  function exportCsv() {
    // Quote every text cell and neutralise spreadsheet formulas (=, +, -, @).
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const csv = [
      'Code,Account,Type,Debits (PKR),Credits (PKR),Balance (PKR)',
      ...visible.map((r) => [cell(r.code), cell(r.name), cell(r.type), r.debitMinor / 100, r.creditMinor / 100, r.balanceMinor / 100].join(',')),
      `,,Totals,${totalDebitMinor / 100},${totalCreditMinor / 100},${diff / 100}`,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'trial-balance.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <section className="fin-grid3" aria-label="Trial balance totals">
        <div className="fin-card"><p className="fin-kpi-label">Total debits</p><p className="fin-kpi">{fmtPKR(totalDebitMinor)}</p></div>
        <div className="fin-card"><p className="fin-kpi-label">Total credits</p><p className="fin-kpi">{fmtPKR(totalCreditMinor)}</p></div>
        <div className="fin-card">
          <p className="fin-kpi-label">Difference</p>
          <p className={`fin-kpi ${diff === 0 ? 'fin-pos' : 'fin-neg'}`}>{diff === 0 ? 'Balanced' : fmtPKR(Math.abs(diff))}</p>
          <p className="fin-kpi-note">{visible.length} accounts with balances</p>
        </div>
      </section>

      {diff !== 0 ? (
        <div className="fin-error-banner" role="alert">
          Debits and credits differ by {fmtPKR(Math.abs(diff))}. Find the one-sided entry, correct or reverse it, then re-run the trial balance.
        </div>
      ) : null}
      {error ? <div className="fin-error-banner" role="alert">{error}</div> : null}

      <div className="fin-toolbar">
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" className="fin-check" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} />
          Show zero-balance accounts
        </label>
        <span style={{ flex: 1 }} />
        <button className="fin-btn" onClick={exportCsv}><Download size={15} strokeWidth={1.5} aria-hidden /> Export CSV</button>
        <button className="fin-btn" onClick={() => window.print()}><Printer size={15} strokeWidth={1.5} aria-hidden /> Print</button>
      </div>

      <span className="fin-sr-only" role="status">{loading ? 'Loading ledger…' : ''}</span>
      <div className="fin-tablewrap" tabIndex={0} role="region" aria-label="Trial balance table">
        <table className="fin-table">
          <thead><tr><th scope="col">Account</th><th scope="col">Type</th><th scope="col" className="fin-num">Debits</th><th scope="col" className="fin-num">Credits</th><th scope="col" className="fin-num">Closing debit</th><th scope="col" className="fin-num">Closing credit</th></tr></thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.accountId} className="fin-clickable" onClick={() => openLedger(r)}
                title="Open ledger">
                <td><button type="button" className="fin-rowbtn" aria-label={`Open ledger for ${r.code} ${r.name}`}
                    aria-busy={loading === r.accountId}
                    onClick={(e) => { e.stopPropagation(); openLedger(r); }}>
                    <span className="fin-mono fin-muted">{r.code}</span> <strong style={{ fontWeight: 550 }}>{r.name}</strong>
                  </button>
                  {loading === r.accountId ? <span className="fin-muted" aria-hidden> · loading…</span> : null}</td>
                <td className="fin-muted">{TYPE_LABELS[r.type] ?? r.type}</td>
                <td className="fin-num">{r.debitMinor ? fmtPKR(r.debitMinor) : '—'}</td>
                <td className="fin-num">{r.creditMinor ? fmtPKR(r.creditMinor) : '—'}</td>
                <td className="fin-num">{r.balanceMinor > 0 ? fmtPKR(r.balanceMinor) : '—'}</td>
                <td className="fin-num">{r.balanceMinor < 0 ? fmtPKR(-r.balanceMinor) : '—'}</td>
              </tr>
            ))}
            <tr className="fin-totalrow">
              <td colSpan={2}>Totals · {visible.length} accounts</td>
              <td className="fin-num">{fmtPKR(totalDebitMinor)}</td>
              <td className="fin-num">{fmtPKR(totalCreditMinor)}</td>
              <td className="fin-num">{fmtPKR(rows.filter((r) => r.balanceMinor > 0).reduce((a, r) => a + r.balanceMinor, 0))}</td>
              <td className="fin-num">{fmtPKR(-rows.filter((r) => r.balanceMinor < 0).reduce((a, r) => a + r.balanceMinor, 0))}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="fin-muted" style={{ fontSize: 13 }}>Select an account to open its ledger.</p>

      {ledger ? (
        <div className="fin-scrim" onClick={() => setLedger(null)}>
          <aside ref={drawerRef} tabIndex={-1} className="fin-drawer" role="dialog" aria-modal="true" aria-label={`Ledger for ${ledger.account.name}`}
            onClick={(e) => e.stopPropagation()}>
            <div className="fin-drawer-head">
              <div>
                <h2><span className="fin-mono fin-muted">{ledger.account.code}</span> {ledger.account.name}</h2>
                <p className="fin-muted" style={{ margin: '4px 0 0' }}>
                  Ledger · {ledger.rows.length} posted lines · closing {fmtPKR(ledger.closingBalanceMinor)}
                </p>
              </div>
              <button className="fin-iconbtn" aria-label="Close ledger" onClick={() => setLedger(null)}><X size={17} aria-hidden /></button>
            </div>
            {ledger.rows.length === 0 ? (
              <div className="fin-state"><h2>No postings yet</h2><p>Lines appear here as soon as an entry posts to this account.</p></div>
            ) : (
              <div className="fin-tablewrap" tabIndex={0} role="region" aria-label={`Ledger lines for ${ledger.account.name}`}>
                <table className="fin-table" style={{ minWidth: 0 }}>
                  <thead><tr><th scope="col">Date</th><th scope="col">Entry · memo</th><th scope="col" className="fin-num">Debit</th><th scope="col" className="fin-num">Credit</th><th scope="col" className="fin-num">Balance</th></tr></thead>
                  <tbody>
                    {ledger.rows.map((r: any) => (
                      <tr key={r.id}>
                        <td>{fmtDate(r.date)}</td>
                        <td><a className="fin-mono" aria-label={`Open journal entry ${r.number}`} href={`/${tenant}/finance/journals?entry=${r.entryId}`}>{r.number}</a>
                          <div className="fin-muted">{r.description || r.memo || '—'}</div></td>
                        <td className="fin-num">{r.debitMinor ? fmtPKR(r.debitMinor) : '—'}</td>
                        <td className="fin-num">{r.creditMinor ? fmtPKR(r.creditMinor) : '—'}</td>
                        <td className="fin-num">{fmtPKR(r.balanceMinor)}</td>
                      </tr>
                    ))}
                    <tr className="fin-totalrow">
                      <td colSpan={4}>Closing balance</td>
                      <td className="fin-num">{fmtPKR(ledger.closingBalanceMinor)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </aside>
        </div>
      ) : null}
    </>
  );
}

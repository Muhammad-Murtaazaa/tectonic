'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, ChevronDown, ChevronRight, Plus, Search, X } from 'lucide-react';
import { act } from '../../../../lib/api';
import { useDrawer } from './use-drawer';
import { STATUS_LABELS, TYPE_LABELS, fmtPKR } from './format';

export interface AccountRow {
  id: string; code: string; name: string; type: string; subtype: string | null;
  parentCode: string | null; currency: string; isPostable: boolean; isActive: boolean;
  balanceMinor: number; hasPostings: boolean;
}

const TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];

function depthOf(a: AccountRow, byCode: Map<string, AccountRow>): number {
  let d = 0; let cur: AccountRow | undefined = a; const seen = new Set<string>();
  while (cur?.parentCode && !seen.has(cur.code)) { seen.add(cur.code); cur = byCode.get(cur.parentCode); if (cur) d++; }
  return Math.min(d, 4);
}

export default function AccountsClient({ accounts, canCreate, canEdit, openNew }: { accounts: AccountRow[]; canCreate: boolean; canEdit: boolean; openNew?: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [drawer, setDrawer] = useState<AccountRow | 'new' | null>(null);
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const drawerRef = useDrawer(!!drawer, () => setDrawer(null));

  const byCode = useMemo(() => new Map(accounts.map((a) => [a.code, a])), [accounts]);
  const q = query.trim().toLowerCase();
  const visible = accounts.filter((a) => !q || `${a.code} ${a.name} ${a.subtype ?? ''} ${TYPE_LABELS[a.type] ?? a.type}`.toLowerCase().includes(q));

  function openNewAccount(parent?: AccountRow) {
    // A sub-account inherits its parent's type; defaulting to asset silently
    // misfiled expense/liability children.
    setForm({ code: '', name: '', type: parent?.type ?? 'asset', subtype: '', parentCode: parent?.code ?? '', currency: 'PKR', isPostable: true });
    setError(''); setConfirmArchive(false); setDrawer('new');
  }
  useEffect(() => { if (openNew && canCreate) openNewAccount(); /* eslint-disable-next-line */ }, [openNew]);
  function openEdit(a: AccountRow) {
    setForm({ id: a.id, code: a.code, name: a.name, type: a.type, subtype: a.subtype ?? '', parentCode: a.parentCode ?? '', currency: a.currency || 'PKR', isPostable: a.isPostable });
    setError(''); setConfirmArchive(false); setDrawer(a);
  }
  async function run(fn: () => Promise<any>, doneMsg: string) {
    setBusy(true); setError('');
    try { await fn(); setDrawer(null); setConfirmArchive(false); setNotice(doneMsg); router.refresh(); }
    catch (e: any) { setError(e?.message || 'Something went wrong'); }
    finally { setBusy(false); }
  }
  // Send explicit nulls so clearing parent/subtype actually clears them
  // (undefined meant "unchanged" and the save silently kept the old value).
  const save = () => run(() => act(drawer === 'new' ? 'finance.createAccount' : 'finance.updateAccount', {
    ...form, subtype: form.subtype || null, parentCode: form.parentCode || null,
  }), drawer === 'new' ? `Account ${form.code} ${form.name} created.` : `Account ${form.code} saved.`);
  const drawerWritable = drawer === 'new' ? canCreate : canEdit;

  return (
    <>
      <div aria-live="polite">{notice ? <div className="fin-ok-banner">{notice}</div> : null}</div>
      {!canCreate && !canEdit ? (
        <div className="fin-warn-banner" role="status">You can view the chart of accounts, but your role cannot create or edit accounts. Ask the owner for Finance edit access.</div>
      ) : null}
      <div className="fin-toolbar">
        <div className="fin-search">
          <Search size={16} strokeWidth={1.5} aria-hidden />
          <input className="fin-input" placeholder="Search code or account name…" value={query}
            onChange={(e) => setQuery(e.target.value)} aria-label="Search accounts" type="search" autoComplete="off" />
        </div>
        <span className="fin-muted" role="status">{visible.length} of {accounts.length} accounts</span>
        <span style={{ flex: 1 }} />
        {canCreate ? (
          <button className="fin-btn fin-btn-primary" onClick={() => openNewAccount()}>
            <Plus size={16} strokeWidth={1.5} aria-hidden /> New account
          </button>
        ) : null}
      </div>

      {accounts.length === 0 ? (
        <div className="fin-state">
          <h2>Start your chart of accounts</h2>
          <p>No accounts yet for this business. Create cash, bank, receivables and payables first — then entries can start posting.</p>
          {canCreate ? <button className="fin-btn fin-btn-primary" onClick={() => openNewAccount()}>Create first account</button> : null}
        </div>
      ) : visible.length === 0 ? (
        <div className="fin-state">
          <h2>No accounts match “{query}”</h2>
          <p>Clear the search to see the full chart again.</p>
          <button className="fin-btn" onClick={() => setQuery('')}>Clear search</button>
        </div>
      ) : (
        <div className="fin-tablewrap" tabIndex={0} role="region" aria-label="Chart of accounts table">
          <table className="fin-table">
            <thead><tr><th scope="col">Code · account</th><th scope="col">Type</th><th scope="col">Ccy</th><th scope="col" className="fin-num">Balance</th><th scope="col">Status</th><th scope="col"><span className="fin-sr-only">Actions</span></th></tr></thead>
            <tbody>
              {TYPES.map((type) => {
                const rows = visible.filter((a) => a.type === type);
                if (!rows.length) return null;
                const isCollapsed = !!collapsed[type] && !q;
                const groupBalance = accounts.filter((a) => a.type === type).reduce((s, a) => s + a.balanceMinor, 0);
                return [
                  <tr key={`${type}-head`} className="fin-grouprow">
                    <td colSpan={3}>
                      <button className="fin-iconbtn" style={{ width: 32, height: 32, marginRight: 8, verticalAlign: 'middle' }}
                        aria-expanded={!isCollapsed}
                        aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${TYPE_LABELS[type]} accounts`}
                        onClick={() => setCollapsed((c) => ({ ...c, [type]: !c[type] }))}>
                        {isCollapsed ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                      </button>
                      {TYPE_LABELS[type]} · {rows.length}
                    </td>
                    <td className="fin-num">{fmtPKR(groupBalance)}</td>
                    <td colSpan={2} />
                  </tr>,
                  ...(isCollapsed ? [] : rows.map((a) => (
                    <tr key={a.id} className="fin-clickable" onClick={() => openEdit(a)}
                      style={{ opacity: a.isActive ? 1 : 0.55 }}>
                      <td style={{ paddingLeft: 16 + depthOf(a, byCode) * 22 }}>
                        <button type="button" className="fin-rowbtn" aria-label={`Open account ${a.code} ${a.name}`}
                          onClick={(e) => { e.stopPropagation(); openEdit(a); }}>
                          <span className="fin-mono fin-muted">{a.code}</span>{' '}
                          <strong style={{ fontWeight: a.isPostable ? 500 : 650 }}>{a.name}</strong>
                        </button>
                        {a.subtype ? <span className="fin-muted"> · {a.subtype}</span> : null}
                        {!a.isPostable ? <span className="fin-muted"> · heading</span> : null}
                      </td>
                      <td className="fin-muted">{TYPE_LABELS[a.type] ?? a.type}</td>
                      <td className="fin-muted">{a.currency || 'PKR'}</td>
                      <td className="fin-num">{a.balanceMinor ? fmtPKR(a.balanceMinor) : '—'}</td>
                      <td><span className={`fin-chip fin-chip-${a.isActive ? 'posted' : 'archived'}`}>{STATUS_LABELS[a.isActive ? 'active' : 'archived']}</span></td>
                      <td className="fin-num">
                        {canCreate && a.isActive ? (
                          <button className="fin-btn fin-btn-sm" onClick={(e) => { e.stopPropagation(); openNewAccount(a); }}>
                            <Plus size={13} aria-hidden /> Sub-account
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      {drawer ? (
        <div className="fin-scrim" onClick={() => setDrawer(null)}>
          <aside ref={drawerRef} tabIndex={-1} className="fin-drawer" role="dialog" aria-modal="true" aria-label={drawer === 'new' ? 'New account' : 'Edit account'}
            onClick={(e) => e.stopPropagation()}>
            <div className="fin-drawer-head">
              <div>
                <h2>{drawer === 'new' ? 'New account' : 'Edit account'}</h2>
                {drawer !== 'new' ? (
                  <p className="fin-hint fin-muted" style={{ margin: '4px 0 0' }}>
                    <span className="fin-mono">{drawer.code}</span> · balance {fmtPKR(drawer.balanceMinor)}
                    {drawer.hasPostings ? ' · code, type and currency locked (has postings)' : ''}
                  </p>
                ) : null}
              </div>
              <button className="fin-iconbtn" aria-label="Close account" onClick={() => setDrawer(null)}><X size={17} aria-hidden /></button>
            </div>
            {error ? <div className="fin-error-banner" role="alert">{error}</div> : null}
            {!drawerWritable ? <div className="fin-warn-banner" role="status">Read-only: your role cannot {drawer === 'new' ? 'create' : 'edit'} accounts.</div> : null}
            {drawer !== 'new' && !drawer.isActive ? <div className="fin-warn-banner" role="status">This account is archived. Entries cannot post to it; reactivate it to use it again.</div> : null}
            <div className="fin-row2">
              <div className="fin-field">
                <label htmlFor="acc-code">Code</label>
                <input id="acc-code" className="fin-input fin-mono" value={form.code ?? ''} required aria-required="true" autoComplete="off" spellCheck={false}
                  disabled={!drawerWritable || (drawer !== 'new' && drawer.hasPostings)}
                  onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. 6150" />
              </div>
              <div className="fin-field">
                <label htmlFor="acc-type">Account type</label>
                <select id="acc-type" className="fin-select" value={form.type}
                  disabled={!drawerWritable || (drawer !== 'new' && drawer.hasPostings)}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
                </select>
              </div>
            </div>
            <div className="fin-field">
              <label htmlFor="acc-name">Name</label>
              <input id="acc-name" className="fin-input" value={form.name ?? ''} required aria-required="true" disabled={!drawerWritable}
                onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Transport" />
            </div>
            <div className="fin-row2">
              <div className="fin-field">
                <label htmlFor="acc-parent">Parent account</label>
                <select id="acc-parent" className="fin-select" value={form.parentCode ?? ''} disabled={!drawerWritable}
                  onChange={(e) => setForm({ ...form, parentCode: e.target.value })}>
                  <option value="">No parent</option>
                  {accounts.filter((a) => (drawer === 'new' || a.id !== drawer.id) && a.isActive && a.type === form.type).map((a) => (
                    <option key={a.id} value={a.code}>{a.code} · {a.name}</option>
                  ))}
                </select>
              </div>
              <div className="fin-field">
                <label htmlFor="acc-ccy">Currency</label>
                <input id="acc-ccy" className="fin-input" value={form.currency ?? 'PKR'} maxLength={3}
                  disabled={!drawerWritable || (drawer !== 'new' && drawer.hasPostings)}
                  onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
              </div>
            </div>
            <div className="fin-field">
              <label htmlFor="acc-subtype">Subtype (optional)</label>
              <input id="acc-subtype" className="fin-input" value={form.subtype ?? ''} disabled={!drawerWritable}
                onChange={(e) => setForm({ ...form, subtype: e.target.value })}
                placeholder="cash, bank, ar, ap, inventory, sales, cogs…" />
              <p className="fin-help">Subtypes let other modules find this account for auto-posting.</p>
            </div>
            <div className="fin-field">
              <label style={{ display: 'flex', gap: 9, alignItems: 'center', textTransform: 'none', letterSpacing: 0, fontSize: 13, color: 'var(--ink)' }}>
                <input type="checkbox" className="fin-check" checked={!!form.isPostable} disabled={!drawerWritable}
                  onChange={(e) => setForm({ ...form, isPostable: e.target.checked })} />
                Postable — entries can post directly to this account
              </label>
            </div>
            {drawerWritable && (!form.code || !form.name) ? (
              <p className="fin-help fin-muted" id="acc-required-hint">Code and name are required before you can save.</p>
            ) : null}
            <div className="fin-drawer-foot">
              {drawer !== 'new' && canEdit && drawer.isActive ? (
                confirmArchive ? (
                  <>
                    <span className="fin-muted" style={{ marginRight: 'auto' }}>Archive {drawer.code}? It must have a zero balance.</span>
                    <button className="fin-btn" autoFocus onClick={() => setConfirmArchive(false)}>Keep account</button>
                    <button className="fin-btn fin-btn-danger" disabled={busy}
                      onClick={() => run(() => act('finance.archiveAccount', { id: drawer.id }), `Account ${drawer.code} archived.`)}>
                      <Archive size={15} strokeWidth={1.5} aria-hidden /> Archive account
                    </button>
                  </>
                ) : (
                  <button className="fin-btn fin-btn-danger" style={{ marginRight: 'auto' }} disabled={busy}
                    onClick={() => setConfirmArchive(true)}>
                    <Archive size={15} strokeWidth={1.5} aria-hidden /> Archive account
                  </button>
                )
              ) : null}
              {drawer !== 'new' && canEdit && !drawer.isActive ? (
                <button className="fin-btn" style={{ marginRight: 'auto' }} disabled={busy}
                  onClick={() => run(() => act('finance.updateAccount', { id: drawer.id, isActive: true }), `Account ${drawer.code} reactivated.`)}>
                  Reactivate account
                </button>
              ) : null}
              <button className="fin-btn" onClick={() => setDrawer(null)}>{drawerWritable ? 'Cancel' : 'Close'}</button>
              {drawerWritable ? (
                <button className="fin-btn fin-btn-primary" disabled={busy || !form.code || !form.name}
                  aria-describedby={!form.code || !form.name ? 'acc-required-hint' : undefined} onClick={save}>
                  {busy ? 'Saving…' : drawer === 'new' ? 'Create account' : 'Save changes'}
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

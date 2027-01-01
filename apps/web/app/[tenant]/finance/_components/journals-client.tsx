'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDrawer } from './use-drawer';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Plus, RotateCcw, Search, Send, Trash2, X } from 'lucide-react';
import { act } from '../../../../lib/api';
import { STATUS_LABELS, fmtDate, fmtPKR, minorToInput, parseRupees } from './format';

export interface JournalLineRow {
  id?: string; accountId: string; accountCode: string; debitMinor: number; creditMinor: number; description: string;
}
export interface JournalRow {
  id: string; number: string; date: string; journal: string; memo: string; reference: string;
  status: string; totalMinor: number; sourceType: string | null; createdByName: string;
  lines: JournalLineRow[];
}
export interface AccountOption { id: string; code: string; name: string; type: string; isActive?: boolean; isPostable?: boolean }

interface DraftLine { accountId: string; accountLabel: string; description: string; debit: string; credit: string }
const blankLine = (): DraftLine => ({ accountId: '', accountLabel: '', description: '', debit: '', credit: '' });
const STATUSES = ['all', 'draft', 'pending_approval', 'approved', 'posted', 'reversed'];

function AccountCombobox({ accounts, line, lineIndex, disabled, onPick }: {
  accounts: AccountOption[]; line: DraftLine; lineIndex: number; disabled: boolean;
  onPick: (a: AccountOption | null, label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const q = line.accountLabel.toLowerCase();
  const matches = accounts
    .filter((a) => a.isActive !== false && a.isPostable !== false)
    .filter((a) => !q || `${a.code} ${a.name}`.toLowerCase().includes(q))
    .slice(0, 8);
  const pick = (a: AccountOption) => { onPick(a, `${a.code} \u00b7 ${a.name}`); setOpen(false); setActive(-1); };
  return (
    <div className="fin-combo">
      <input className="fin-input" value={line.accountLabel} disabled={disabled}
        placeholder="Type code or account\u2026" autoComplete="off" spellCheck={false}
        role="combobox" aria-expanded={open && !disabled} aria-controls={listId}
        aria-autocomplete="list" aria-label={`Line ${lineIndex + 1} account`}
        aria-activedescendant={open && active >= 0 && matches[active] ? `${listId}-${matches[active].id}` : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => { setOpen(false); setActive(-1); }, 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault(); setOpen(true);
            setActive((i) => {
              const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
              return matches.length ? (next + matches.length) % matches.length : -1;
            });
          } else if (e.key === 'Enter' && open && active >= 0 && matches[active]) {
            e.preventDefault(); pick(matches[active]);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault(); setOpen(false); setActive(-1);
          } else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0); }
          else if (e.key === 'End' && open) { e.preventDefault(); setActive(matches.length - 1); }
        }}
        onChange={(e) => { onPick(null, e.target.value); setOpen(true); setActive(-1); }} />
      {open && !disabled ? (
        <>
          <span className="fin-sr-only" role="status">
            {matches.length ? `${matches.length} account${matches.length === 1 ? '' : 's'} match. Use arrow keys, then Enter.` : 'No account matches.'}
          </span>
          <div className="fin-combo-list" role="listbox" id={listId} aria-label={`Accounts for line ${lineIndex + 1}`}>
            {matches.length === 0 ? <div className="fin-combo-opt fin-muted">No account matches</div> : null}
            {matches.map((a, i) => (
              <div key={a.id} id={`${listId}-${a.id}`} role="option" aria-selected={line.accountId === a.id}
                className={`fin-combo-opt${i === active ? ' fin-on' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(a); }}>
                <span className="fin-mono fin-muted">{a.code}</span> {a.name}
                <span className="fin-muted"> · {a.type}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function JournalsClient({ tenant, entries, accounts, canCreate, canEdit, canApprove, openNew, openEntryId }: {
  tenant: string; entries: JournalRow[]; accounts: AccountOption[];
  canCreate: boolean; canEdit: boolean; canApprove: boolean; openNew: boolean; openEntryId?: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState<JournalRow | 'new' | null>(null);
  const [head, setHead] = useState<any>({});
  const [lines, setLines] = useState<DraftLine[]>([blankLine(), blankLine()]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmReverse, setConfirmReverse] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [balanceMsg, setBalanceMsg] = useState('');
  const drawerRef = useDrawer(!!drawer, () => setDrawer(null));
  const addLineRef = useRef<HTMLButtonElement>(null);
  const focusNewLine = useRef(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: entries.length };
    for (const e of entries) c[e.status] = (c[e.status] ?? 0) + 1;
    return c;
  }, [entries]);
  const q = query.trim().toLowerCase();
  const visible = entries.filter((e) =>
    (status === 'all' || e.status === status) &&
    (!q || `${e.number} ${e.memo} ${e.reference}`.toLowerCase().includes(q)));

  const accountLabel = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} · ${a.name}` : '';
  };

  function openNewDrawer() {
    setHead({ date: new Date().toISOString().slice(0, 10), journal: 'GJ', memo: '', reference: '' });
    setLines([blankLine(), blankLine()]); setError(''); setConfirmReverse(false); setConfirmDelete(false); setDrawer('new');
  }
  function openEntry(e: JournalRow) {
    setHead({ id: e.id, date: e.date, journal: e.journal || 'GJ', memo: e.memo, reference: e.reference });
    setLines(e.lines.length ? e.lines.map((l) => ({
      accountId: l.accountId, accountLabel: accountLabel(l.accountId) || l.accountCode,
      description: l.description, debit: minorToInput(l.debitMinor), credit: minorToInput(l.creditMinor),
    })) : [blankLine(), blankLine()]);
    setError(''); setConfirmReverse(false); setConfirmDelete(false); setDrawer(e);
  }
  useEffect(() => {
    if (openEntryId) {
      const e = entries.find((x) => x.id === openEntryId);
      if (e) openEntry(e);
    } else if (openNew && (canCreate || canEdit)) {
      openNewDrawer();
      // Strip ?new=1 so a refresh does not reopen a blank drawer over saved work.
      router.replace(`/${tenant}/finance/journals`);
    }
    /* eslint-disable-next-line */
  }, [openNew, openEntryId]);

  const debitTotal = lines.reduce((a, l) => a + parseRupees(l.debit), 0);
  const creditTotal = lines.reduce((a, l) => a + parseRupees(l.credit), 0);
  const diff = debitTotal - creditTotal;
  const balanced = diff === 0 && debitTotal > 0;
  const entryStatus = drawer === 'new' || !drawer ? 'draft' : drawer.status;
  const wasBalanced = useRef<boolean | null>(null);
  useEffect(() => {
    if (!drawer) { wasBalanced.current = null; return; }
    const state = balanced ? true : (debitTotal > 0 || creditTotal > 0 ? false : null);
    if (state !== null && ((wasBalanced.current === null && state === false) || (wasBalanced.current !== null && state !== wasBalanced.current))) {
      setBalanceMsg(state ? 'Entry is balanced. You can submit or post it.'
        : `Entry is not balanced. ${diff > 0 ? 'Debits exceed credits' : 'Credits exceed debits'} by ${fmtPKR(Math.abs(diff))}.`);
    }
    if (state !== null) wasBalanced.current = state;
  }, [balanced, debitTotal, creditTotal, diff, drawer]);
  useEffect(() => {
    if (!focusNewLine.current) return;
    focusNewLine.current = false;
    const inputs = drawerRef.current?.querySelectorAll<HTMLInputElement>('.fin-combo input');
    inputs?.[inputs.length - 1]?.focus();
  }, [lines.length, drawerRef]);
  const canWrite = drawer === 'new' ? (canCreate || canEdit) : canEdit;
  const readOnly = !canWrite || entryStatus === 'posted' || entryStatus === 'reversed';
  // Unsaved edits vs the stored entry. Approve/Post send only the id, so
  // without this guard they would act on the OLD amounts while the drawer
  // shows new ones.
  const dirty = drawer !== 'new' && !!drawer && (
    head.date !== drawer.date || head.journal !== (drawer.journal || 'GJ') ||
    head.memo !== drawer.memo || head.reference !== drawer.reference ||
    JSON.stringify(lines.map((l) => [l.accountId, parseRupees(l.debit), parseRupees(l.credit), l.description])) !==
    JSON.stringify(drawer.lines.map((l) => [l.accountId, l.debitMinor, l.creditMinor, l.description]))
  );

  const payload = () => ({
    ...(head.id ? { id: head.id } : {}),
    date: head.date, journal: head.journal, memo: head.memo, reference: head.reference,
    lines: lines
      .filter((l) => l.accountId || parseRupees(l.debit) || parseRupees(l.credit))
      .map((l) => ({
        accountId: l.accountId || undefined,
        debitMinor: parseRupees(l.debit), creditMinor: parseRupees(l.credit),
        description: l.description || undefined,
      })),
  });

  function validateLines(): string {
    for (const [i, l] of lines.entries()) {
      for (const [label, v] of [['debit', l.debit], ['credit', l.credit]] as const) {
        const t = v.trim().replace(/,/g, '');
        if (t && !/^\d+(\.\d{1,2})?$/.test(t)) {
          return `Line ${i + 1} ${label} “${v}” is not a valid amount. Use rupees with up to two decimals, no minus sign.`;
        }
      }
      const touched = l.accountLabel.trim() || l.description.trim() || parseRupees(l.debit) || parseRupees(l.credit);
      if (touched && !l.accountId) return `Line ${i + 1}: pick an account from the list — typed text alone does not select one.`;
    }
    return '';
  }

  async function run(action: string, input: any, doneMsg: string) {
    if (Array.isArray(input?.lines)) {
      const problem = validateLines();
      if (problem) { setError(problem); return; }
    }
    setBusy(action); setError('');
    try {
      const result = await act(action, input);
      setNotice(doneMsg);
      if (action === 'finance.saveJournalDraft' && result?.id) {
        setHead((h: any) => ({ ...h, id: result.id }));
        setDrawer((d) => ({
          ...(d === 'new' || !d ? {} : d), ...result,
          createdByName: d === 'new' || !d ? '' : d.createdByName,
          lines: (result.lines ?? []).map((l: any) => ({
            id: l.id, accountId: l.accountId, accountCode: String(l.accountCode ?? ''),
            debitMinor: l.debitMinor || 0, creditMinor: l.creditMinor || 0, description: l.description || '',
          })),
        }));
      } else {
        setDrawer(null);
      }
      router.refresh();
    } catch (e: any) { setError(e?.message || 'Something went wrong'); }
    finally { setBusy(''); }
  }

  const setLine = (i: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <>
      <div aria-live="polite">{notice ? <div className="fin-ok-banner">{notice}</div> : null}</div>
      <div className="fin-toolbar">
        <div className="fin-filterchips" role="group" aria-label="Filter by status">
          {STATUSES.map((s) => (
            <button key={s} aria-pressed={status === s}
              className={`fin-fchip${status === s ? ' fin-on' : ''}`} onClick={() => setStatus(s)}>
              {s === 'all' ? 'All' : STATUS_LABELS[s]} · {counts[s] ?? 0}
            </button>
          ))}
        </div>
        <div className="fin-search">
          <Search size={16} strokeWidth={1.5} aria-hidden />
          <input className="fin-input" placeholder="Search number, memo, reference…" value={query}
            onChange={(e) => setQuery(e.target.value)} aria-label="Search journal entries" type="search" autoComplete="off" />
        </div>
        <span style={{ flex: 1 }} />
        {canCreate || canEdit ? (
          <button className="fin-btn fin-btn-primary" onClick={openNewDrawer}>
            <Plus size={16} strokeWidth={1.5} aria-hidden /> New entry
          </button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="fin-state">
          <h2>No entries match</h2>
          <p>{entries.length === 0
            ? 'No journal entries yet. Post your first entry and it will show up here.'
            : 'Widen the status filter or clear the search to see all entries.'}</p>
          {entries.length ? <button className="fin-btn" onClick={() => { setStatus('all'); setQuery(''); }}>Clear filters</button> : null}
        </div>
      ) : (
        <div className="fin-tablewrap" tabIndex={0} role="region" aria-label="Journal entries table">
          <table className="fin-table">
            <thead><tr><th scope="col">Entry</th><th scope="col">Date</th><th scope="col">Jnl</th><th scope="col">Memo</th><th scope="col">Source</th><th scope="col" className="fin-num">Amount</th><th scope="col">Status</th><th scope="col">By</th></tr></thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.id} className="fin-clickable" onClick={() => openEntry(e)}>
                  <td className="fin-mono"><button type="button" className="fin-rowbtn" aria-label={`Open journal entry ${e.number}`} onClick={(ev) => { ev.stopPropagation(); openEntry(e); }}>{e.number}</button></td>
                  <td>{fmtDate(e.date)}</td>
                  <td className="fin-muted">{e.journal}</td>
                  <td>{e.memo || <span className="fin-muted">—</span>}</td>
                  <td className="fin-muted">{e.sourceType ?? 'manual'}</td>
                  <td className="fin-num">{fmtPKR(e.totalMinor)}</td>
                  <td><span className={`fin-chip fin-chip-${e.status}`}>{STATUS_LABELS[e.status] ?? e.status}</span></td>
                  <td className="fin-muted">{e.createdByName || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {drawer ? (
        <div className="fin-scrim" onClick={() => setDrawer(null)}>
          <aside ref={drawerRef} tabIndex={-1} className="fin-drawer" role="dialog" aria-modal="true" aria-label="Journal entry" onClick={(e) => e.stopPropagation()}>
            <div className="fin-drawer-head">
              <div>
                <h2>{drawer === 'new' ? 'New journal entry' : drawer.number}</h2>
                <p className="fin-muted" style={{ margin: '4px 0 0' }}>
                  <span className={`fin-chip fin-chip-${entryStatus}`}>{STATUS_LABELS[entryStatus]}</span>
                  {readOnly && entryStatus === 'posted' ? ' Posted entries are immutable — reverse to correct.' : ''}
                  {entryStatus === 'reversed' ? ' This entry was reversed.' : ''}
                </p>
              </div>
              <button className="fin-iconbtn" aria-label="Close journal entry" onClick={() => setDrawer(null)}><X size={17} aria-hidden /></button>
            </div>

            {error ? <div className="fin-error-banner" role="alert"><AlertTriangle size={16} aria-hidden />{error}</div> : null}
            <span className="fin-sr-only" role="status">{balanceMsg}</span>
            {dirty && (entryStatus === 'pending_approval' || entryStatus === 'approved') ? (
              <div className="fin-warn-banner" role="alert">
                <AlertTriangle size={16} aria-hidden />
                You have unsaved edits. Approve and Post act on the saved entry, not these edits —
                save as a draft first (that returns it to draft for re-approval), or close without saving.
              </div>
            ) : null}
            {entryStatus === 'pending_approval' && !canApprove ? (
              <div className="fin-warn-banner" role="status">
                Waiting for approval. An approver must approve this entry before it can post; you can still save edits as a draft.
              </div>
            ) : null}
            {!canWrite && entryStatus !== 'posted' && entryStatus !== 'reversed' ? (
              <div className="fin-warn-banner" role="status">Read-only: your role cannot edit journal entries{canApprove ? ', but you can approve below' : ''}.</div>
            ) : null}
            {!balanced && (debitTotal > 0 || creditTotal > 0) ? (
              <div className="fin-warn-banner" id="je-balance-msg">
                <AlertTriangle size={16} aria-hidden />
                {diff > 0
                  ? `Debits exceed credits by ${fmtPKR(diff)}. Add a credit line or fix an amount before submitting.`
                  : `Credits exceed debits by ${fmtPKR(-diff)}. Add a debit line or fix an amount before submitting.`}
              </div>
            ) : null}

            <div className="fin-row2">
              <div className="fin-field">
                <label htmlFor="je-date">Posting date</label>
                <input id="je-date" type="date" className="fin-input" value={head.date ?? ''} disabled={readOnly}
                  onChange={(e) => setHead({ ...head, date: e.target.value })} />
              </div>
              <div className="fin-field">
                <label htmlFor="je-journal">Journal</label>
                <select id="je-journal" className="fin-select" value={head.journal ?? 'GJ'} disabled={readOnly}
                  onChange={(e) => setHead({ ...head, journal: e.target.value })}>
                  {head.journal && !['GJ', 'SJ', 'PJ', 'BJ', 'CJ'].includes(head.journal)
                    ? <option value={head.journal}>{head.journal}</option> : null}
                  <option value="GJ">General journal</option>
                  <option value="SJ">Sales journal</option>
                  <option value="PJ">Purchase journal</option>
                  <option value="BJ">Bank journal</option>
                  <option value="CJ">Cash journal</option>
                </select>
              </div>
            </div>
            <div className="fin-field">
              <label htmlFor="je-ref">Reference</label>
              <input id="je-ref" className="fin-input" value={head.reference ?? ''} disabled={readOnly}
                placeholder="Optional — e.g. supplier bill or cheque number"
                onChange={(e) => setHead({ ...head, reference: e.target.value })} />
            </div>
            <div className="fin-field">
              <label htmlFor="je-memo">Memo</label>
              <input id="je-memo" className="fin-input" value={head.memo ?? ''} disabled={readOnly}
                placeholder="e.g. Accrue October audit fee"
                onChange={(e) => setHead({ ...head, memo: e.target.value })} />
            </div>

            <div className="fin-field" role="group" aria-label={`Journal lines, ${lines.length}`}>
              <p className="fin-field-label" aria-hidden>Lines · {lines.length}</p>
              <div className="fin-linegrid">
                <div className="fin-linehead"><span>Account · description</span><span style={{ textAlign: 'right' }}>Debit (PKR)</span><span style={{ textAlign: 'right' }}>Credit (PKR)</span><span /></div>
                {lines.map((l, i) => (
                  <div className="fin-linerow" key={i}>
                    <div>
                      <AccountCombobox accounts={accounts} line={l} lineIndex={i} disabled={readOnly}
                        onPick={(a, label) => setLine(i, { accountId: a?.id ?? '', accountLabel: label })} />
                      <input className="fin-input" style={{ marginTop: 6 }} value={l.description} disabled={readOnly}
                        placeholder="Line description (optional)" aria-label={`Line ${i + 1} description`}
                        onChange={(e) => setLine(i, { description: e.target.value })} />
                    </div>
                    <input className="fin-input fin-amt" inputMode="decimal" value={l.debit} disabled={readOnly}
                      placeholder="0" aria-label={`Line ${i + 1} debit`}
                      onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} />
                    <input className="fin-input fin-amt" inputMode="decimal" value={l.credit} disabled={readOnly}
                      placeholder="0" aria-label={`Line ${i + 1} credit`}
                      onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} />
                    {!readOnly && lines.length > 2 ? (
                      <button className="fin-iconbtn" aria-label={`Remove line ${i + 1}`}
                        onClick={() => { setLines((ls) => ls.filter((_, j) => j !== i)); requestAnimationFrame(() => addLineRef.current?.focus()); }}>
                        <Trash2 size={15} aria-hidden />
                      </button>
                    ) : <span />}
                  </div>
                ))}
              </div>
              {!readOnly ? (
                <button ref={addLineRef} className="fin-btn fin-btn-sm" style={{ marginTop: 10 }}
                  onClick={() => { focusNewLine.current = true; setLines((ls) => [...ls, blankLine()]); }}>
                  <Plus size={14} aria-hidden /> Add line
                </button>
              ) : null}
            </div>

            <div className="fin-totals">
              <div className="fin-card"><p className="fin-kpi-label">Total debits</p><p className="fin-kpi" style={{ fontSize: 18 }}>{fmtPKR(debitTotal)}</p></div>
              <div className="fin-card"><p className="fin-kpi-label">Total credits</p><p className="fin-kpi" style={{ fontSize: 18 }}>{fmtPKR(creditTotal)}</p></div>
              <div className="fin-card">
                <p className="fin-kpi-label">Difference</p>
                <p className={`fin-kpi ${balanced ? 'fin-pos' : 'fin-neg'}`} style={{ fontSize: 18 }}>
                  {balanced ? 'Balanced' : fmtPKR(Math.abs(diff))}
                </p>
              </div>
            </div>

            <div className="fin-drawer-foot">
              <button className="fin-btn" onClick={() => setDrawer(null)}>Close</button>
              {canEdit && entryStatus === 'posted' ? (
                confirmReverse ? (
                  <>
                    <span className="fin-muted">Post a reversing entry dated today?</span>
                    <button className="fin-btn" autoFocus onClick={() => setConfirmReverse(false)}>Keep entry</button>
                    <button className="fin-btn fin-btn-danger" disabled={!!busy}
                      onClick={() => run('finance.reverseJournal', { id: (drawer as JournalRow).id }, 'Reversal posted. The original is now marked reversed.')}>
                      <RotateCcw size={15} strokeWidth={1.5} /> Reverse entry
                    </button>
                  </>
                ) : (
                  <button className="fin-btn fin-btn-danger" disabled={!!busy} onClick={() => setConfirmReverse(true)}>
                    <RotateCcw size={15} strokeWidth={1.5} /> Reverse entry
                  </button>
                )
              ) : null}
              {canEdit && drawer !== 'new' && entryStatus === 'draft' ? (
                confirmDelete ? (
                  <>
                    <span className="fin-muted">Delete this draft?</span>
                    <button className="fin-btn" autoFocus onClick={() => setConfirmDelete(false)}>Keep draft</button>
                    <button className="fin-btn fin-btn-danger" disabled={!!busy}
                      onClick={() => run('finance.deleteJournalDraft', { id: head.id }, 'Draft deleted.')}>
                      <Trash2 size={15} strokeWidth={1.5} /> Delete draft
                    </button>
                  </>
                ) : (
                  <button className="fin-btn fin-btn-danger" disabled={!!busy} onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={15} strokeWidth={1.5} /> Delete draft
                  </button>
                )
              ) : null}
              {!readOnly ? (
                <>
                  <button className="fin-btn" disabled={!!busy}
                    onClick={() => run('finance.saveJournalDraft', payload(),
                      entryStatus === 'pending_approval' || entryStatus === 'approved'
                        ? 'Saved as draft. It needs approval again before posting.' : 'Draft saved.')}>
                    {busy === 'finance.saveJournalDraft' ? 'Saving…'
                      : entryStatus === 'pending_approval' || entryStatus === 'approved' ? 'Save as draft' : 'Save draft'}
                  </button>
                  {entryStatus === 'draft' && canEdit ? (
                    <button className="fin-btn" disabled={!!busy || !balanced}
                      aria-describedby={!balanced && (debitTotal > 0 || creditTotal > 0) ? 'je-balance-msg' : undefined}
                      title={balanced ? undefined : 'Balance the entry before submitting'}
                      onClick={() => run('finance.submitJournal', payload(), 'Submitted for approval.')}>
                      <Send size={15} strokeWidth={1.5} /> Submit for approval
                    </button>
                  ) : null}
                </>
              ) : null}
              {entryStatus === 'pending_approval' && canApprove ? (
                <button className="fin-btn" disabled={!!busy || dirty}
                  title={dirty ? 'Save as draft or discard edits before approving' : undefined}
                  onClick={() => run('finance.approveJournal', { id: head.id }, 'Entry approved. It can now be posted.')}>
                  <Check size={15} strokeWidth={1.5} /> Approve
                </button>
              ) : null}
              {canEdit && entryStatus !== 'posted' && entryStatus !== 'reversed' ? (
                <button className="fin-btn fin-btn-primary"
                  aria-describedby={!balanced && (debitTotal > 0 || creditTotal > 0) ? 'je-balance-msg' : undefined}
                  disabled={!!busy || !balanced || dirty && entryStatus !== 'draft' ||
                    (entryStatus === 'pending_approval' && !canApprove)}
                  title={entryStatus === 'pending_approval' && !canApprove
                    ? 'Waiting for approval — an approver must approve before posting'
                    : dirty && entryStatus !== 'draft' ? 'Save as draft or discard edits before posting'
                    : balanced ? undefined : 'Balance the entry before posting'}
                  onClick={() => run('finance.postJournal',
                    entryStatus === 'pending_approval' || entryStatus === 'approved' ? { id: head.id } : payload(),
                    'Entry posted to the ledger.')}>
                  {busy === 'finance.postJournal' ? 'Posting…' : 'Post entry'}
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

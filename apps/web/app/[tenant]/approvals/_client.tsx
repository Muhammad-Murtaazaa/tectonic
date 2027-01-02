'use client';
import { Blobby, BlobbyIcon } from '@tectonic/ui';
import { BookOpenCheck, Check, ClipboardList, ExternalLink, ShoppingCart, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { typingIn } from '../../../components/Shortcuts';
import s from '../../../components/workspace.module.css';
import { act } from '../../../lib/api';
import { toast } from '../../../lib/toast';

interface Item {
  kind: 'agent' | 'journal' | 'po' | 'requisition'; id: string; title: string; subtitle: string;
  amountMinor?: number; createdAt: string; by?: string; href: string;
  approve: { action: string; input: any }; reject?: { action: string; input: any };
}
const KIND: Record<Item['kind'], { label: string; Icon: any }> = {
  agent: { label: 'Agent drafts', Icon: null },
  po: { label: 'Purchase orders', Icon: ShoppingCart },
  requisition: { label: 'Requisitions', Icon: ClipboardList },
  journal: { label: 'Journals', Icon: BookOpenCheck },
};
const pkr = (m?: number) => (m ? `PKR ${(m / 100).toLocaleString('en-PK', { maximumFractionDigits: 0 })}` : '');
const age = (iso: string) => {
  const h = (Date.now() - new Date(iso).getTime()) / 3.6e6;
  return h < 1 ? 'just now' : h < 24 ? `${Math.floor(h)} h waiting` : `${Math.floor(h / 24)} d waiting`;
};

export default function ApprovalsInbox({ slug }: { slug: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'all' | Item['kind']>('all');
  const [focus, setFocus] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    act<{ items: Item[] }>('approvals.inbox', { slug }).then((d) => setItems(d.items)).catch((e) => setError(e.message));
  }, [slug]);
  useEffect(load, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length || 0 };
    for (const i of items || []) c[i.kind] = (c[i.kind] || 0) + 1;
    return c;
  }, [items]);
  const shown = useMemo(() => (items || []).filter((i) => tab === 'all' || i.kind === tab), [items, tab]);

  const decide = useCallback(async (it: Item, yes: boolean) => {
    const call = yes ? it.approve : it.reject;
    if (!call || busy) return;
    setBusy(it.id);
    const before = items;
    setItems((xs) => (xs || []).filter((x) => x.id !== it.id)); // optimistic
    try {
      await act(call.action, call.input);
      toast.success(yes ? `Approved: ${it.title}` : `Rejected: ${it.title}`, { body: yes ? 'Saved and recorded in the audit log.' : 'Nothing was posted.' });
      router.refresh();
    } catch (e: any) {
      setItems(before);
      toast.error(`Could not ${yes ? 'approve' : 'reject'} ${it.title}`, { body: e.message });
    } finally { setBusy(null); }
  }, [busy, items, router]);

  useEffect(() => { setFocus((f) => Math.min(f, Math.max(0, shown.length - 1))); }, [shown.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target) || !shown.length) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || e.key === 'ArrowDown') { e.preventDefault(); setFocus((f) => Math.min(shown.length - 1, f + 1)); }
      else if (k === 'k' || e.key === 'ArrowUp') { e.preventDefault(); setFocus((f) => Math.max(0, f - 1)); }
      else if (k === 'a') { e.preventDefault(); decide(shown[focus]!, true); }
      else if (k === 'r' && shown[focus]?.reject) { e.preventDefault(); decide(shown[focus]!, false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, focus, decide]);
  useEffect(() => { document.getElementById(`appr-${focus}`)?.scrollIntoView({ block: 'nearest' }); }, [focus]);

  return (
    <main className={s.page}>
      <header className={s.pageHead}>
        <div>
          <h1>Approvals</h1>
          <p className={s.muted}>Everything waiting on a person. Agents and staff draft; you decide. <kbd>A</kbd> approve · <kbd>R</kbd> reject · <kbd>J</kbd>/<kbd>K</kbd> move</p>
        </div>
      </header>

      <div className={s.tabs} role="tablist" aria-label="Filter approvals">
        {(['all', 'agent', 'po', 'requisition', 'journal'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={s.tab} onClick={() => { setTab(k); setFocus(0); }}>
            {k === 'all' ? 'All' : KIND[k].label}<span className={s.tabCount}>{counts[k] || 0}</span>
          </button>
        ))}
      </div>

      {error ? <p className={s.muted}>{error}</p>
        : !items ? <div className={s.skelRows} aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className={s.skelRow} />)}</div>
        : shown.length === 0 ? (
          <div className={s.emptyState}>
            <Blobby mood="happy" size={88} decorative />
            <h2>All clear</h2>
            <p className={s.muted}>Nothing is waiting for you{tab !== 'all' ? ' here' : ''}. New drafts from the agent and your team will land in this inbox.</p>
          </div>
        ) : (
          <ul className={s.approvals} role="list">
            {shown.map((it, i) => {
              const K = KIND[it.kind];
              return (
                <li key={`${it.kind}-${it.id}`} id={`appr-${i}`} className={s.approval} data-focus={i === focus || undefined}
                  onMouseEnter={() => setFocus(i)} data-busy={busy === it.id || undefined}>
                  <span className={s.approvalIcon} aria-hidden>{K.Icon ? <K.Icon size={18} strokeWidth={1.6} /> : <BlobbyIcon mood="happy" size={24} />}</span>
                  <div className={s.approvalText}>
                    <div className={s.approvalTitle}>{it.title}{it.amountMinor ? <span className={s.amount}>{pkr(it.amountMinor)}</span> : null}</div>
                    <div className={s.muted}>{it.subtitle}</div>
                    <div className={s.approvalMeta}>{K.label.replace(/s$/, '')} · {it.by || 'A team member'} · {age(it.createdAt)}</div>
                  </div>
                  <div className={s.approvalActions}>
                    <Link href={it.href} className={s.ghostBtn} aria-label={`Open ${it.title}`}><ExternalLink size={15} /></Link>
                    {it.reject && (
                      <button type="button" className={s.ghostBtn} onClick={() => decide(it, false)} disabled={!!busy}>
                        <X size={15} /> Reject
                      </button>
                    )}
                    <button type="button" className={s.primaryBtn} onClick={() => decide(it, true)} disabled={!!busy}>
                      <Check size={15} /> Approve
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </main>
  );
}

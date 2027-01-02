'use client';
import { BlobbyIcon } from '@tectonic/ui';
import { Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { act } from '../lib/api';
import s from './workspace.module.css';

interface Row {
  id: string; at: string; action: string; actorType: string; actorName: string; approvedBy?: string | null;
  kind: 'created' | 'changed' | 'deleted'; changes: { field: string; from: string; to: string }[];
}

const FIELD: Record<string, string> = {
  creditLimitMinor: 'credit limit', paymentTermsDays: 'payment terms', totalMinor: 'total', paidMinor: 'paid',
  reorderPoint: 'reorder point', salePriceMinor: 'sale price', costMinor: 'cost', dueDate: 'due date', issueDate: 'issue date',
};
const fieldLabel = (f: string) => FIELD[f] || f.replace(/Minor$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const money = (f: string, v: string) => (/Minor$/.test(f) && /^-?\d+$/.test(v) ? `PKR ${(Number(v) / 100).toLocaleString('en-PK')}` : v);
const verb = (a: string) => {
  const last = a.split('.').pop() || a;
  return ({ create: 'created this', update: 'updated', upsert: 'updated', approve: 'approved this', reject: 'rejected this', issue: 'issued this',
    post: 'posted this', void: 'voided this', submit: 'sent this for approval', delete: 'deleted this', queueReminder: 'queued a payment reminder',
    recordPayment: 'recorded a payment', cancel: 'cancelled this' } as Record<string, string>)[last] || last.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
};
function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Who changed what on one record, newest first, read from the audit log. */
export default function ActivityTimeline({ id, title = 'Activity' }: { id: string; title?: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    act<Row[]>('audit.forRecord', { id }).then((r) => { if (live) setRows(r); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id]);
  const shown = rows ? (all ? rows : rows.slice(0, 6)) : [];
  return (
    <section className={s.timeline} aria-labelledby={`tl-${id}`}>
      <h2 id={`tl-${id}`}>{title}</h2>
      {failed ? <p className={s.muted}>Activity is not available for your role.</p>
        : !rows ? <div className={s.tlSkel} aria-busy="true"><span /><span /><span /></div>
        : rows.length === 0 ? <p className={s.muted}>No changes recorded yet.</p>
        : (
          <ol>
            {shown.map((r) => {
              const Icon = r.kind === 'created' ? Plus : r.kind === 'deleted' ? Trash2 : Pencil;
              return (
                <li key={r.id} className={s.tlItem}>
                  <span className={s.tlDot} data-kind={r.kind} aria-hidden>
                    {r.actorType === 'agent' ? <BlobbyIcon mood="happy" size={18} /> : <Icon size={12} />}
                  </span>
                  <div className={s.tlBody}>
                    <div className={s.tlLine}>
                      <strong>{r.actorName || (r.actorType === 'user' ? 'Someone' : r.actorType)}</strong> {verb(r.action)}
                      <time dateTime={r.at} title={new Date(r.at).toLocaleString()}>{ago(r.at)}</time>
                    </div>
                    {r.changes.length > 0 && r.kind === 'changed' && (
                      <ul className={s.tlChanges}>
                        {r.changes.map((c) => (
                          <li key={c.field}><span>{fieldLabel(c.field)}</span> <del>{money(c.field, c.from)}</del> → <ins>{money(c.field, c.to)}</ins></li>
                        ))}
                      </ul>
                    )}
                    {r.approvedBy && <div className={s.tlApproved}><UserRound size={12} aria-hidden /> approved by a person</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      {rows && rows.length > 6 && (
        <button type="button" className={s.linkBtn} onClick={() => setAll((v) => !v)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>
      )}
    </section>
  );
}

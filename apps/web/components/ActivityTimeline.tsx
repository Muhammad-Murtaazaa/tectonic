'use client';
import { BlobbyIcon } from '@tectonic/ui';
import { AtSign, MessageSquare, Pencil, Plus, Send, Trash2, UserRound } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { act } from '../lib/api';
import { toast } from '../lib/toast';
import s from './workspace.module.css';

interface Change { field: string; from: string; to: string }
interface AuditRow { id: string; at: string; action: string; actorType: string; actorName: string; approvedBy?: string | null; kind: 'created' | 'changed' | 'deleted'; changes: Change[] }
interface Comment { id: string; body: string; authorName: string; createdAt: string; mine: boolean }
interface Person { id: string; name: string; role: string }
type Item = { type: 'audit'; at: string; row: AuditRow } | { type: 'comment'; at: string; row: Comment };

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
    record: 'recorded a payment', cancel: 'cancelled this', add: 'commented' } as Record<string, string>)[last] || last.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
};
function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
/** Show @[Name](id) tokens as mention chips. */
function renderBody(body: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(/@\[([^\]]{1,80})\]\(([\w-]{1,64})\)/g)) {
    out.push(body.slice(last, m.index));
    out.push(<span key={m.index} className={s.mention}>@{m[1]}</span>);
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(body.slice(last));
  return out;
}

/**
 * One thread per record: comments with @mentions, interleaved with the
 * audit history (who changed which field, from what to what).
 */
export default function ActivityTimeline({ id, entity, label, title = 'Activity & comments' }: { id: string; entity?: string; label?: string; title?: string }) {
  const pathname = usePathname();
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [text, setText] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [picker, setPicker] = useState<{ q: string; at: number; sel: number } | null>(null);
  const [sending, setSending] = useState(false);
  const chosen = useRef(new Map<string, string>());
  const ta = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  // Put the caret after an inserted mention once React has written the new text.
  useLayoutEffect(() => {
    if (caret.current === null || !ta.current) return;
    ta.current.focus(); ta.current.setSelectionRange(caret.current, caret.current); caret.current = null;
  }, [text]);

  const loadComments = () => entity && act<Comment[]>('comments.list', { entity, id }).then(setComments).catch(() => {});
  useEffect(() => {
    let live = true;
    act<AuditRow[]>('audit.forRecord', { id }).then((r) => { if (live) setAudit(r); }).catch(() => { if (live) setFailed(true); });
    loadComments();
    if (entity) act<Person[]>('people.mentionable', {}).then(setPeople).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, entity]);

  const items: Item[] = useMemo(() => {
    const a: Item[] = (audit || []).filter((r) => !/^comments\./.test(r.action)).map((row) => ({ type: 'audit', at: row.at, row }));
    const c: Item[] = comments.map((row) => ({ type: 'comment', at: row.createdAt, row }));
    return [...a, ...c].sort((x, y) => String(y.at).localeCompare(String(x.at)));
  }, [audit, comments]);
  const shown = all ? items : items.slice(0, 8);
  const matches = picker ? people.filter((p) => p.name.toLowerCase().includes(picker.q.toLowerCase())).slice(0, 6) : [];

  const onType = (v: string, caret: number) => {
    setText(v);
    const m = /(^|\s)@([\w ]{0,20})$/.exec(v.slice(0, caret));
    setPicker(m ? { q: m[2]!, at: caret - m[2]!.length - 1, sel: 0 } : null);
  };
  const pick = (p: Person) => {
    if (!picker) return;
    const before = text.slice(0, picker.at), after = text.slice(picker.at + 1 + picker.q.length);
    const next = `${before}@${p.name} ${after}`;
    chosen.current.set(p.name, p.id);
    caret.current = before.length + p.name.length + 2;
    setText(next); setPicker(null);
  };
  const send = async () => {
    const raw = text.trim();
    if (!raw || !entity || sending) return;
    // Turn the names picked from the list into mention tokens.
    let body = raw;
    for (const [name, uid] of chosen.current) body = body.split(`@${name}`).join(`@[${name}](${uid})`);
    setSending(true);
    try {
      const r = await act<{ notified: number }>('comments.add', { entity, id, body, href: pathname, label: label || 'a record' });
      setText(''); chosen.current.clear();
      await loadComments();
      toast.success('Comment posted', r.notified ? { body: `${r.notified} ${r.notified === 1 ? 'person was' : 'people were'} notified.` } : {});
    } catch (e: any) { toast.error('Could not post the comment', { body: e.message }); }
    finally { setSending(false); }
  };
  const remove = async (c: Comment) => {
    try { await act('comments.delete', { id: c.id }); setComments((xs) => xs.filter((x) => x.id !== c.id)); toast('Comment deleted'); }
    catch (e: any) { toast.error('Could not delete', { body: e.message }); }
  };

  return (
    <section className={s.timeline} aria-labelledby={`tl-${id}`}>
      <h2 id={`tl-${id}`}>{title}</h2>
      {entity && (
        <div className={s.composer}>
          <div className={s.composerBox}>
            <textarea ref={ta} value={text} rows={2} placeholder="Write a comment. Type @ to mention someone." aria-label="Comment"
              onChange={(e) => onType(e.target.value, e.target.selectionStart)}
              onKeyDown={(e) => {
                if (picker && matches.length) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setPicker({ ...picker, sel: (picker.sel + 1) % matches.length }); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setPicker({ ...picker, sel: (picker.sel - 1 + matches.length) % matches.length }); return; }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[picker.sel]!); return; }
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPicker(null); return; }
                }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
              }} />
            {picker && matches.length > 0 && (
              <ul className={s.mentionList} role="listbox" aria-label="People to mention">
                {matches.map((p, k) => (
                  <li key={p.id} role="option" aria-selected={k === picker.sel}>
                    <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(p); }}>
                      <span className={s.avatar} aria-hidden>{p.name.slice(0, 1)}</span>{p.name}<em>{p.role}</em>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className={s.composerFoot}>
              <span><AtSign size={12} /> mention · Ctrl+Enter to send</span>
              <button type="button" className={s.primaryBtn} onClick={send} disabled={!text.trim() || sending}><Send size={14} /> Comment</button>
            </div>
          </div>
        </div>
      )}
      {failed ? <p className={s.muted}>Activity is not available for your role.</p>
        : !audit ? <div className={s.tlSkel} aria-busy="true"><span /><span /><span /></div>
        : items.length === 0 ? <p className={s.muted}>No activity yet. Start the conversation above.</p>
        : (
          <ol>
            {shown.map((it) => {
              if (it.type === 'comment') {
                const c = it.row;
                return (
                  <li key={`c-${c.id}`} className={`${s.tlItem} ${s.tlComment}`}>
                    <span className={s.tlDot} data-kind="comment" aria-hidden><MessageSquare size={12} /></span>
                    <div className={s.tlBody}>
                      <div className={s.tlLine}><strong>{c.authorName}</strong> commented<time dateTime={c.createdAt}>{ago(c.createdAt)}</time>
                        {c.mine && <button type="button" className={s.tlDel} aria-label="Delete comment" onClick={() => remove(c)}><Trash2 size={12} /></button>}
                      </div>
                      <p className={s.commentBody}>{renderBody(c.body)}</p>
                    </div>
                  </li>
                );
              }
              const r = it.row;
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
      {items.length > 8 && (
        <button type="button" className={s.linkBtn} onClick={() => setAll((v) => !v)}>{all ? 'Show less' : `Show all ${items.length}`}</button>
      )}
    </section>
  );
}

'use client';
import { useState } from 'react';
import { act } from '../../../../lib/api';

type Msg = { role: 'user' | 'agent'; text: string; citations?: any[]; steps?: string[]; error?: boolean;
  cards?: any[] };
const SUGGESTIONS = [
  'Which customers owe us the most right now?',
  'What is overdue over 90 days?',
  'How did profit this month compare with last month?',
  'Which products sold best this quarter?',
];

function citationRows(citations: any[]) {
  return citations.map((c) => (typeof c === 'string' ? { source: c } : c));
}

export default function AskClient() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [cardBusy, setCardBusy] = useState('');

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput(''); setBusy(true);
    const history = msgs.map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    try {
      const data: any = await act('agent.chat', { message: q, question: q, context: 'reports', history, conversationId });
      if (data?.conversationId) setConversationId(data.conversationId);
      const text = data?.answer || data?.text || data?.message || data?.reply
        || (typeof data === 'string' ? data : 'I could not form an answer from the response I received.');
      const citations = citationRows(data?.citations || data?.sources || []);
      const steps = data?.steps || data?.toolSteps || undefined;
      const cards = Array.isArray(data?.actionCards) ? data.actionCards.filter((c: any) => c?.id) : [];
      setMsgs((m) => [...m, { role: 'agent', text: String(text), citations, steps, cards }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'agent', error: true,
        text: `I could not answer that just now: ${e?.message || 'the assistant is unavailable'}. Your reports in the catalogue still show the live numbers.` }]);
    } finally { setBusy(false); }
  }

  async function decideCard(msgIndex: number, card: any, approve: boolean) {
    setCardBusy(card.id);
    try {
      await act(approve ? 'agent.approveAction' : 'agent.dismissAction', { actionCardId: card.id });
      setMsgs((m) => m.map((msg, i) => i === msgIndex
        ? { ...msg, cards: (msg.cards || []).map((c: any) => c.id === card.id
            ? { ...c, status: approve ? 'approved' : 'dismissed' } : c) }
        : msg));
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'agent', error: true,
        text: `I could not ${approve ? 'approve' : 'dismiss'} that card: ${e?.message || 'the assistant is unavailable'}.` }]);
    } finally { setCardBusy(''); }
  }

  const hasPendingCard = msgs.some((m) => (m.cards || []).some((c: any) => !c.status || c.status === 'pending'));
  return (
    <>
      <p className="rpt-sr-only" role="status">{busy ? 'Reading your data' : ''}</p>
      <div className="chat" role="log" aria-label="Conversation">
        {msgs.length === 0 && (
          <div className="msg agent"><div className="who">Tectonic agent</div>
            Ask me about sales, stock, cash or who owes you money. I answer from your live data and show where each number comes from.</div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            <div className="who">{m.role === 'user' ? 'You' : 'Tectonic agent'}</div>
            {m.text}
            {m.steps && m.steps.length > 0 && (
              <ul>{m.steps.map((s: any, j: number) => <li key={j}>{String(s?.label || s)}</li>)}</ul>
            )}
            {m.cards && m.cards.length > 0 && (
              <div style={{ marginTop: 12 }}>
                {m.cards.map((c: any) => (
                  <div key={c.id} className="alert info" role="group" aria-label={c.title || 'Proposed action'}>
                    <strong>{c.title || 'Proposed action'}</strong>
                    {c.summary && c.summary !== c.title ? <div>{c.summary}</div> : null}
                    {(!c.status || c.status === 'pending') ? (
                      <div className="rpt-no-print" style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                        <button type="button" className="btn primary" disabled={cardBusy === c.id}
                          aria-label={`Approve: ${c.title || 'proposed action'}`}
                          onClick={() => decideCard(i, c, true)}>Approve</button>
                        <button type="button" className="btn" disabled={cardBusy === c.id}
                          aria-label={`Dismiss: ${c.title || 'proposed action'}`}
                          onClick={() => decideCard(i, c, false)}>Dismiss</button>
                      </div>
                    ) : <div className="note">{c.status === 'approved' ? 'Approved and done.' : 'Dismissed. Nothing was changed.'}</div>}
                  </div>
                ))}
              </div>
            )}
            {m.role === 'agent' && !m.error && (
              m.citations && m.citations.length > 0 ? (
                <div className="rpt-table-wrap" role="region" aria-label="Answer sources" tabIndex={0} style={{ marginTop: 12 }}>
                  <table>
                    <caption className="rpt-sr-only">Sources for this answer</caption>
                    <thead><tr><th scope="col">Source</th><th scope="col">Record</th><th scope="col">Reference</th></tr></thead>
                    <tbody>{m.citations.map((c: any, j: number) => (
                      <tr key={j}>
                        <th scope="row">{String(c.entity || c.source || 'Record')}</th>
                        <td className="wrap">{String(c.label || c.title || c.name || '—')}</td>
                        <td>{String(c.number || c.reference || c.ref || c.id || '—')}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="note">No citations were returned with this answer, so treat the numbers as unverified and check the catalogue report.</p>
            )}
          </div>
        ))}
        {busy && <div className="msg agent" aria-hidden="true"><div className="who">Tectonic agent</div>Reading your data…</div>}
      </div>
      <div className="chips rpt-no-print" role="group" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => <button key={s} type="button" className="chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
      </div>
      <form className="toolbar rpt-no-print" aria-label="Ask a question" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <label className="field" style={{ flex: 1, minWidth: 'min(260px, 100%)' }}>Your question
          <input value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about sales, stock, cash, people…" autoComplete="off" />
        </label>
        <button className={hasPendingCard ? 'btn' : 'btn primary'} type="submit" disabled={busy || !input.trim()}>Ask</button>
        <button className="btn" type="button" onClick={() => { setMsgs([]); setConversationId(undefined); }} disabled={busy}>New chat</button>
      </form>
      <p className="note">Answers use live data you have access to. If a number matters, open the matching catalogue report — it is computed from the same posted records.</p>
    </>
  );
}

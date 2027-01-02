'use client';
import { Blobby } from '@tectonic/ui';
import { Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { act } from '../lib/api';
import { startTour } from '../lib/engage';
import { toast } from '../lib/toast';

export interface SetupStep { key: string; title: string; body: string; done: boolean; href?: string; action?: 'tour' | 'agent' | 'customize'; cta: string }

/** The first-week launchpad: each step is checked from real data, so it can't drift from what the team has done. */
export default function SetupGuide({ steps, collapsed: initialCollapsed }: { steps: SetupStep[]; collapsed?: boolean }) {
  const [hidden, setHidden] = useState(false);
  const [collapsed, setCollapsed] = useState(!!initialCollapsed);
  const done = steps.filter((s) => s.done).length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 100;
  const next = steps.find((s) => !s.done);
  if (hidden || !steps.length || done === steps.length) return null;

  const R = 26, C = 2 * Math.PI * R;
  const run = (s: SetupStep) => {
    if (s.action === 'tour') startTour();
    if (s.action === 'agent') window.dispatchEvent(new Event('tectonic:agent-mode'));
    if (s.action === 'customize') document.querySelector<HTMLButtonElement>('.tx-dash-head .tx-btn')?.click();
  };
  const dismiss = () => {
    setHidden(true);
    act('onboarding.set', { key: 'setupDismissedAt' }).catch(() => {});
    toast({ title: 'Setup guide hidden', body: 'Bring it back from your account menu any time.', action: { label: 'Undo', run: () => { setHidden(false); act('onboarding.set', { key: 'setupDismissedAt', value: null }).catch(() => {}); } } });
  };
  const toggle = () => {
    setCollapsed((c) => !c);
    act('onboarding.set', { key: 'setupCollapsed', value: collapsed ? null : new Date().toISOString() }).catch(() => {});
  };

  return (
    <section className={`tx-setup ${collapsed ? 'is-collapsed' : ''}`} aria-labelledby="setup-title">
      <div className="tx-setup-head">
        <div className="tx-setup-ring" role="img" aria-label={`${done} of ${steps.length} steps done`}>
          <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden>
            <circle cx="32" cy="32" r={R} className="tx-ring-track" />
            <circle cx="32" cy="32" r={R} className="tx-ring-fill" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} />
          </svg>
          <span>{pct}%</span>
        </div>
        <div className="tx-setup-titles">
          <h2 id="setup-title">Get Tectonic working for you</h2>
          <p>{done} of {steps.length} done{next ? <> · next: <strong>{next.title}</strong></> : null}</p>
        </div>
        <Blobby size={48} mood={pct >= 75 ? 'love' : 'happy'} decorative className="tx-setup-blob" />
        <div className="tx-setup-tools">
          <button type="button" className="tx-icon-btn" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Show steps' : 'Hide steps'}>
            {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
          <button type="button" className="tx-icon-btn" onClick={dismiss} aria-label="Dismiss setup guide"><X size={16} /></button>
        </div>
      </div>
      {!collapsed && (
        <ol className="tx-setup-steps">
          {steps.map((s, k) => (
            <li key={s.key} className={`tx-step ${s.done ? 'is-done' : ''} ${s === next ? 'is-next' : ''}`} style={{ animationDelay: `${k * 40}ms` }}>
              <span className="tx-step-check" aria-hidden>{s.done ? <Check size={13} strokeWidth={3} /> : k + 1}</span>
              <span className="tx-step-text">
                <strong>{s.title}</strong>
                <span>{s.body}</span>
              </span>
              {!s.done && (s.href
                ? <Link href={s.href} className="tx-step-cta">{s.cta}</Link>
                : <button type="button" className="tx-step-cta" onClick={() => run(s)}>{s.cta}</button>)}
              {s.done && <span className="tx-step-donelabel">Done</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

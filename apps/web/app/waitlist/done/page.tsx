'use client';

import '../../landing.css';
import { ThemeToggle } from '../../landing-theme';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, Copy } from 'lucide-react';
import { Blobby } from '@tectonic/ui';

const NEXT = [
  { n: '01', title: 'Watch your inbox', text: 'Your invite comes to the email you joined with, in cohort order.' },
  { n: '02', title: 'Founding cohort', text: 'Small groups are onboarded first, so your modules are ready on day one.' },
  { n: '03', title: 'Public launch', text: 'Your founding price, 30% off for life, applies from your first plan.' },
];

function Confirmed() {
  const params = useSearchParams();
  const name = params.get('name') || '';
  const firstName = name.trim().split(/\s+/)[0] || '';
  const email = params.get('email') || '';
  const position = params.get('position') || '';
  const ref = params.get('ref') || '';
  const already = params.get('already') === '1';
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [link, setLink] = useState('');

  useEffect(() => {
    setLink(`${window.location.origin}/waitlist${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`);
  }, [ref]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      (document.getElementById('wl-ref-link') as HTMLInputElement|null)?.select();
    }
  };

  return (
    <div className="wl">
      <a className="ld-skip" href="#main">Skip to main content</a>
      <header className="wl-top">
        <div className="ld-wrap wl-top-in">
          <Link href="/" className="ld-brand" aria-label="Tectonic home">
            <img className="ld-logo-dark" src="/brand/logo-dark.svg" alt="" width={34} height={34} />
            <img className="ld-logo-light" src="/brand/logo-light.svg" alt="" width={34} height={34} />
            <span>Tectonic</span>
          </Link>
          <Link href="/" className="wl-back"><ArrowLeft aria-hidden="true" focusable="false" size={16} strokeWidth={2} />Back to site</Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="wl-done" id="main" tabIndex={-1}>
        <Blobby size={120} mood="success" autoTricks label="Blobby celebrating" />
        <p className="wl-step">Step 2 of 2 · you are in</p>
        <h1 className="wl-h1">
          {already
            ? `You are already on the list${firstName ? `, ${firstName}` : ''}.`
            : `You are on the list${firstName ? `, ${firstName}` : ''}.`}
        </h1>
        <p className="wl-lede" style={{ marginInline: 'auto' }}>
          {email
            ? <>Your spot is saved for <b>{email}</b>. Keep that inbox handy: your founding invite
              arrives there when your cohort opens.</>
            : 'Your spot is saved. Your founding invite arrives by email when your cohort opens.'}
        </p>

        {position ? (
          <div className="wl-place">
            <span>Your place</span>
            <b>#{Number(position).toLocaleString('en-US')}</b>
          </div>
        ) : null}

        <section className="wl-ref" aria-label="Share your referral link">
          <h2>Bring another business with you</h2>
          <p>
            Share your link with a business that still runs on registers and spreadsheets. Every
            business that joins with it helps the next cohort open sooner.
          </p>
          <div className="wl-ref-row">
            <label htmlFor="wl-ref-link" className="ld-sr">Your referral link</label>
            <input id="wl-ref-link" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button type="button" className="ld-btn ld-btn-lime" onClick={copy}>
              {copied ? <Check aria-hidden="true" focusable="false" size={17} strokeWidth={2.5} /> : <Copy aria-hidden="true" focusable="false" size={17} strokeWidth={2} />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="wl-copy-status" role="status">
            {copied ? 'Referral link copied.' : copyFailed ? 'Copy did not work. The link is selected, so copy it with your keyboard.' : ''}
          </p>
        </section>

        <ol className="wl-next">
          {NEXT.map((s) => (
            <li key={s.n}>
              <span className="n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>

        <div className="wl-done-cta">
          <Link href="/" className="ld-btn ld-btn-ghost">Back to the site</Link>
          <Link href="/sign-in" className="ld-btn ld-btn-lime">Sign in to the demo</Link>
        </div>
      </main>
    </div>
  );
}

export default function WaitlistDonePage() {
  return (
    <Suspense fallback={<div className="wl" />}>
      <Confirmed />
    </Suspense>
  );
}

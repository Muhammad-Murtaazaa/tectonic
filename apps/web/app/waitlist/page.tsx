'use client';

import '../landing.css';
import { ThemeToggle } from '../landing-theme';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock, Layers, MessagesSquare, Tag } from 'lucide-react';
import { act } from '../../lib/api';
import { Blobby } from '@tectonic/ui';

const BUSINESS_TYPES = [
  'Textile manufacturing',
  'Other manufacturing',
  'Trading & distribution',
  'Retail shop',
  'Pharmacy',
  'Garments & apparel',
  'Food & beverages',
  'Services',
  'Export',
  'Something else',
];

const PERKS = [
  { icon: Tag, title: '30% off for life', text: 'On any paid plan, for as long as you stay subscribed.' },
  { icon: Clock, title: 'Access before everyone else', text: 'Founding businesses are invited first, in small cohorts.' },
  { icon: Layers, title: 'Help moving your data in', text: 'Bring products, customers and balances from Excel or your current software.' },
  { icon: MessagesSquare, title: 'A say in the roadmap', text: 'Founders vote on the next modules to be built.' },
];

interface JoinResult {
  name: string;
  email: string;
  position: number;
  referralCode: string;
  alreadyJoined: boolean;
}

function WaitlistForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(params.get('email') || '');
  const [businessType, setBusinessType] = useState('');
  const [city, setCity] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) errs.email = 'Enter a valid work email.';
    if (!businessType) errs.businessType = 'Pick what your business does.';
    if (city.trim().length < 2) errs.city = 'Enter your city.';
    setErrors(errs);
    setFormError('');
    const firstBad = (['name', 'email', 'businessType', 'city'] as const).find((k) => errs[k]);
    if (firstBad) {
      const ids = { name: 'wl-name', email: 'wl-email', businessType: 'wl-type', city: 'wl-city' };
      document.getElementById(ids[firstBad])?.focus();
      return;
    }

    setBusy(true);
    try {
      const r = await act<JoinResult>('waitlist.join', {
        name: name.trim(),
        email: email.trim(),
        businessType,
        city: city.trim(),
        ref: params.get('ref') || undefined,
      });
      const q = new URLSearchParams({
        name: r.name,
        email: r.email,
        position: String(r.position),
        ref: r.referralCode || '',
        already: r.alreadyJoined ? '1' : '0',
      });
      router.push(`/waitlist/done?${q.toString()}`);
    } catch (err: any) {
      // Server validation comes back as per-field messages (ApiError.fields);
      // show those on the inputs and focus the first one, like client checks.
      const fieldErrors: Record<string, string> =
        err?.fields && typeof err.fields === 'object' ? err.fields : {};
      const known = (['name', 'email', 'businessType', 'city'] as const).filter((k) => fieldErrors[k]);
      if (known.length > 0) {
        setErrors((prev) => ({ ...prev, ...fieldErrors }));
        const ids = { name: 'wl-name', email: 'wl-email', businessType: 'wl-type', city: 'wl-city' };
        document.getElementById(ids[known[0]])?.focus();
      } else {
        setFormError(err?.message || 'Something went wrong. Check your connection and try again.');
      }
      setBusy(false);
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

      <main className="ld-wrap wl-grid" id="main" tabIndex={-1}>
        <section>
          <p className="wl-step">Step 1 of 2 · reserve your spot</p>
          <h1 className="wl-h1">Join the founding cohort</h1>
          <p className="wl-lede">
            Takes under a minute. Your details are only used to plan your access and to build the modules
            businesses like yours ask for first.
          </p>

          <form className="wl-form" onSubmit={submit} noValidate>
            {formError ? <div className="wl-form-error" role="alert">{formError}</div> : null}

            <div className="wl-field">
              <label htmlFor="wl-name">Your name</label>
              <input id="wl-name" autoComplete="name" placeholder="Ayesha Raza" value={name}
                required aria-invalid={!!errors.name} aria-describedby={errors.name ? 'wl-name-error' : undefined} onChange={(e) => setName(e.target.value)} />
              {errors.name ? <p className="wl-err" id="wl-name-error">{errors.name}</p> : null}
            </div>

            <div className="wl-field">
              <label htmlFor="wl-email">Work email</label>
              <input id="wl-email" type="email" inputMode="email" autoComplete="email"
                placeholder="you@company.com" value={email}
                required aria-invalid={!!errors.email} aria-describedby={errors.email ? 'wl-email-error' : undefined} onChange={(e) => setEmail(e.target.value)} />
              {errors.email ? <p className="wl-err" id="wl-email-error">{errors.email}</p> : null}
            </div>

            <div className="wl-field">
              <label htmlFor="wl-type">Business type</label>
              <select id="wl-type" value={businessType} required aria-invalid={!!errors.businessType} aria-describedby={errors.businessType ? 'wl-type-error' : undefined}
                onChange={(e) => setBusinessType(e.target.value)}>
                <option value="" disabled>Pick one, e.g. pharmacy, garments, distributor</option>
                {BUSINESS_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              {errors.businessType ? <p className="wl-err" id="wl-type-error">{errors.businessType}</p> : null}
            </div>

            <div className="wl-field">
              <label htmlFor="wl-city">City</label>
              <input id="wl-city" autoComplete="address-level2" placeholder="Faisalabad" value={city}
                required aria-invalid={!!errors.city} aria-describedby={errors.city ? 'wl-city-error' : undefined} onChange={(e) => setCity(e.target.value)} />
              {errors.city ? <p className="wl-err" id="wl-city-error">{errors.city}</p> : null}
            </div>

            <button type="submit" className="ld-btn ld-btn-lime" disabled={busy}>
              {busy ? 'Reserving your spot…' : 'Reserve my spot'}
              {!busy ? <ArrowRight aria-hidden="true" focusable="false" size={17} strokeWidth={2} /> : null}
            </button>
            <p className="wl-fine">
              Free to join, no card. Your details are never shared, and one email holds one place
              in line, however many times you join.
            </p>
          </form>
        </section>

        <aside className="wl-perks" aria-label="What founding members get">
          <Blobby size={84} mood="happy" label="Blobby" />
          <h2>What founding members get</h2>
          {PERKS.map(({ icon: Icon, title, text }) => (
            <div className="wl-perk" key={title}>
              <Icon aria-hidden="true" focusable="false" size={21} strokeWidth={1.5} />
              <div><h3>{title}</h3><p>{text}</p></div>
            </div>
          ))}
        </aside>
      </main>
    </div>
  );
}

export default function WaitlistPage() {
  return (
    <Suspense fallback={<div className="wl" />}>
      <WaitlistForm />
    </Suspense>
  );
}

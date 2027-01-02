'use client';

import './landing.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { ThemeToggle } from './landing-theme';
import { Blobby, type BlobbyHandle } from '@tectonic/ui';
import {
  ArrowRight, Briefcase, Building2, Calculator, ChartColumn, Check, ChevronDown,
  CircleCheck, Factory, Globe, Headset, History, Languages, Lock, MessagesSquare,
  Menu, Package, Receipt, RotateCcw, ShieldCheck, ShoppingCart, Sparkles, SquareKanban,
  Truck, Users, Wallet, Workflow, X,
} from 'lucide-react';

function Brand() {
  return (
    <Link href="/" className="ld-brand" aria-label="Tectonic home">
      <img className="ld-logo-dark" src="/brand/logo-dark.svg" alt="" width={34} height={34} />
      <img className="ld-logo-light" src="/brand/logo-light.svg" alt="" width={34} height={34} />
      <span>Tectonic</span>
    </Link>
  );
}

function EmailCapture({ id, cta }: { id: string; cta: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const go = (e: FormEvent) => {
    e.preventDefault();
    const q = email.trim() ? `?email=${encodeURIComponent(email.trim())}` : '';
    router.push(`/onboarding${q}`);
  };
  return (
    <form className="ld-hero-form" onSubmit={go}>
      <label htmlFor={id} className="ld-sr">Work email</label>
      <input id={id} className="ld-input" type="email" inputMode="email" autoComplete="email"
        placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button type="submit" className="ld-btn ld-btn-lime">{cta}<ArrowRight aria-hidden="true" focusable="false" size={17} strokeWidth={2} /></button>
    </form>
  );
}

const INDUSTRIES = [
  { icon: Factory, label: 'Make' },
  { icon: Truck, label: 'Distribute' },
  { icon: ShoppingCart, label: 'Sell in store' },
  { icon: Globe, label: 'Export' },
  { icon: Briefcase, label: 'Run services' },
  { icon: Building2, label: 'Run several branches' },
];

const OLD_WAY = [
  'Months of setup, and a consultant for every change',
  'Hundreds of screens nobody on your team opens',
  'Your process reshaped to match the software',
  'Priced per seat, per module, per year',
];
const NEW_WAY = [
  'Working modules in minutes, from a description',
  'Only the screens your team actually uses',
  'Change anything by asking the agent',
  'One price per company, in PKR or USD',
];

const BUILD_STEPS = [
  { label: 'Sales & invoicing', status: 'Ready', tone: 'done' },
  { label: 'Inventory · 3 warehouses', status: 'Ready', tone: 'done' },
  { label: 'Purchasing & approvals', status: 'Testing', tone: 'running' },
  { label: 'Finance & ledger', status: 'Queued', tone: 'todo' },
] as const;

type StepTone = 'done' | 'running' | 'todo';
const STEP_LABEL: Record<StepTone, string> = { done: 'Ready', running: 'Testing', todo: 'Queued' };
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The hero card builds an ERP on a loop: each module goes Queued → Testing → Ready, then Blobby celebrates. */
function LiveBuild() {
  // tick 0..8: module i is testing at tick 2i+1 and ready from 2i+2; 8 = all ready
  const [tick, setTick] = useState(5); // first paint matches the old still: two ready, one testing
  const blobby = useRef<BlobbyHandle>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    const iv = setInterval(() => setTick((t) => (t >= 10 ? 0 : t + 1)), 1100);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => { if (tick === 8) blobby.current?.trick('backflip'); }, [tick]);
  const tone = (i: number): StepTone => (Math.min(tick, 8) >= 2 * i + 2 ? 'done' : Math.min(tick, 8) === 2 * i + 1 ? 'running' : 'todo');
  const done = tick >= 8;
  return (
    <div className="ld-build" role="group" aria-label="Example live build">
      <div className="ld-build-head">
        <Blobby ref={blobby} size={56} mood={done ? 'success' : 'working'} interactive={false} followPointer={false}
          sleepAfterMs={null} label={done ? 'Blobby: your ERP is ready' : 'Blobby building an ERP'} />
        <div>
          <b>{done ? 'Your ERP is ready' : 'Building your ERP'}</b>
          <span>{done ? 'Four modules, tested and connected' : 'From your description, step by step'}</span>
        </div>
        <span className="ld-live"><i />Live build</span>
      </div>
      <ul className="ld-steps">
        {BUILD_STEPS.map((s, i) => {
          const t = tone(i);
          return (
            <li key={s.label} className={`is-${t}`}>
              <span className={`ld-step-ic ${t === 'done' ? 'is-done' : t === 'running' ? 'is-running' : ''}`}>
                {t === 'done'
                  ? <Check aria-hidden="true" focusable="false" size={14} strokeWidth={2.5} />
                  : t === 'running'
                    ? <Workflow aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
                    : <span aria-hidden="true">·</span>}
              </span>
              {s.label}
              <span className={`st ${t}`}>{STEP_LABEL[t]}</span>
            </li>
          );
        })}
      </ul>
      <div className="ld-build-foot">
        <ShieldCheck aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />
        Every module passes schema, rule and dry-run checks before it goes live.
      </div>
    </div>
  );
}

const MODULES = [
  { icon: Receipt, name: 'Sales & invoicing', text: 'Quotes, orders, deliveries, invoices and receipts.', tag: 'At launch' },
  { icon: Users, name: 'CRM', text: 'Customers, contacts, pipeline and follow-ups.', tag: 'At launch' },
  { icon: Package, name: 'Inventory', text: 'Stock across warehouses, batches, lots and transfers.', tag: 'At launch' },
  { icon: Truck, name: 'Purchasing', text: 'Requisitions, purchase orders, goods receipts and supplier bills.', tag: 'At launch' },
  { icon: Calculator, name: 'Finance & ledger', text: 'Journals, trial balance, tax accounts and period close.', tag: 'At launch' },
  { icon: ShoppingCart, name: 'Point of sale', text: 'Fast checkout for shops and counters, day end to the ledger.', tag: 'At launch' },
  { icon: ChartColumn, name: 'Reports', text: 'P&L, ageing, stock valuation, and dashboards built from a question.', tag: 'At launch' },
  { icon: Factory, name: 'Manufacturing', text: 'Bill of materials, work orders and costing.', tag: 'Next' },
  { icon: Briefcase, name: 'Payroll & HR', text: 'Attendance, wages and payslips.', tag: 'Next' },
  { icon: SquareKanban, name: 'Projects', text: 'Tasks, timesheets and billing.', tag: 'Next' },
  { icon: Headset, name: 'Service desk', text: 'Tickets, warranties and field visits.', tag: 'Next' },
];

const AGENT_POINTS = [
  { icon: MessagesSquare, title: 'I answer from live data', text: 'Ask about sales, stock, cash or staff in plain words. I show the records behind every answer.' },
  { icon: Workflow, title: 'I do the work', text: 'I draft entries, send reminders and prepare reorders, through the same services your team uses.' },
  { icon: CircleCheck, title: 'I ask before I act', text: 'Anything that moves money or cannot be undone waits for your approval first. I never apply it on my own.' },
];

const PIPELINE = [
  { n: '01', title: 'Schema check', text: 'Every proposed change must match the module specification exactly, or it is refused.' },
  { n: '02', title: 'Rule guard', text: 'Business rules run next: balanced books, stock limits, permissions, locked periods.' },
  { n: '03', title: 'Dry run', text: 'The change is rehearsed on a copy of your data, so you see the effect before it lands.' },
  { n: '04', title: 'Your approval', text: 'You read a plain-language diff and press approve. Nothing applies without you.' },
  { n: '05', title: 'Versioned commit', text: 'The change is saved as a new version with a full audit row. Undo restores the last one.' },
];

/* Plans and limits: PRD section 11. Founding price is 30% off for life. */
const PLANS = [
  {
    name: 'Starter', who: 'Try one part of your business.', was: { PKR: '', USD: '' },
    price: { PKR: 'PKR 0', USD: '$0' }, per: 'Free forever', badge: '',
    features: ['1 module', '2 users', '100 agent actions / month'], cta: 'Join free', hero: false,
  },
  {
    name: 'Growth', who: 'A small business going digital.', was: { PKR: 'PKR 4,999', USD: '$39' },
    price: { PKR: 'PKR 3,499', USD: '$27' }, per: 'per month · founding price', badge: '−30%',
    features: ['Up to 5 modules', '5 users · 1 location', '1,000 agent actions / month', 'Your logo and colours'],
    cta: 'Reserve this price', hero: false,
  },
  {
    name: 'Business', who: 'The whole business on Tectonic.', was: { PKR: 'PKR 12,999', USD: '$99' },
    price: { PKR: 'PKR 9,099', USD: '$69' }, per: 'per month · founding price', badge: '−30%',
    features: ['All modules', '15 users · 3 locations', '5,000 agent actions / month', 'Voice, approvals, API'],
    cta: 'Reserve this price', hero: true,
  },
  {
    name: 'Enterprise', who: 'Manufacturers and groups.', was: { PKR: 'from PKR 35,000', USD: 'from $299' },
    price: { PKR: 'PKR 24,500', USD: '$209' }, per: 'per month and up · founding price', badge: '−30%',
    features: ['All modules, multi-site', 'Custom user count', 'Dedicated database', 'White-label'],
    cta: 'Ask about Enterprise', hero: false,
  },
];

const FAQ = [
  {
    q: 'When does Tectonic launch?',
    a: 'Founding members get access first, in small cohorts, before public launch. Join the waitlist and invites go out in order, starting with the businesses whose modules are ready first.',
  },
  {
    q: 'Do I need a developer or a consultant?',
    a: 'No. You describe what you need in plain words, in English, Urdu or Roman Urdu. The agent builds and tests it, then asks you to approve before anything goes live.',
  },
  {
    q: 'Can it handle PKR, USD and sales tax?',
    a: 'Yes. Multi-currency is built in, money is kept exact to the paisa, and the Pakistan template includes sales-tax and withholding accounts with a July to June fiscal year.',
  },
  {
    q: 'Where is my data kept?',
    a: 'Every company runs in its own isolated space, with role-based permissions per module and location. Your team only sees what their role allows, and the agent answers under the same permissions.',
  },
  {
    q: 'What happens to the founding discount?',
    a: '30% off the plan you choose at launch, for as long as you stay subscribed. It applies to the founding cohort that activates first, so reserving a spot now is what locks it in.',
  },
  {
    q: 'What if the agent proposes a change I do not like?',
    a: 'Nothing applies without your approval. Every change is checked, dry-run on a copy, shown as a plain-language diff, and saved as a version you can undo in one click.',
  },
];

export default function LandingPage() {
  const [cur, setCur] = useState<'PKR' | 'USD'>('PKR');
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Sections fade up as they scroll into view. Content stays visible without JS or with reduced motion.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion() || !('IntersectionObserver' in window)) return;
    const els = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
    root.classList.add('ld-js');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  return (
    <div className="ld" ref={rootRef}>
      <a className="ld-skip" href="#main">Skip to main content</a>
      <div className="ld-announce">
        <span>Founding access opens in small cohorts. Founding businesses keep 30% off for life.</span>
        <Link href="/waitlist">Reserve a spot</Link>
      </div>

      <header className="ld-nav">
        <div className="ld-wrap ld-nav-in">
          <Brand />
          <nav className="ld-nav-links" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#modules">Modules</a>
            <a href="#agent">The agent</a>
            <a href="#safety">Safety</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="ld-nav-cta">
            <ThemeToggle />
            <Link href="/sign-in" className="ld-signin">Sign in</Link>
            <Link href="/onboarding" className="ld-btn ld-btn-ghost ld-btn-sm">Start building</Link>
            <button type="button" className="ld-menu-btn" aria-expanded={menuOpen} aria-controls="ld-menu"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen((o) => !o)}>
              {menuOpen ? <X aria-hidden="true" focusable="false" size={20} strokeWidth={1.75} /> : <Menu aria-hidden="true" focusable="false" size={20} strokeWidth={1.75} />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav id="ld-menu" className="ld-menu" aria-label="Menu" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setMenuOpen(false); }}>
            <a href="#how">How it works</a>
            <a href="#modules">Modules</a>
            <a href="#agent">The agent</a>
            <a href="#safety">Safety</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link href="/sign-in" className="ld-menu-signin">Sign in</Link>
          </nav>
        )}
      </header>

      <main id="main" tabIndex={-1}>
        {/* Hero */}
        <section className="ld-hero">
          <div className="ld-wrap ld-hero-grid">
            <div>
              <span className="ld-eyebrow"><i />AI-built ERP · pre-launch</span>
              <h1 className="ld-h1">An ERP that <em>forms around</em> your business.</h1>
              <p className="ld-sub">
                Describe how you sell, stock, make and pay, by typing or talking, in English, Urdu
                or Roman Urdu. Tectonic composes tested modules into your system, checks every
                change, and runs it with you.
              </p>
              <EmailCapture id="hero-email" cta="Start building" />
              <div className="ld-micro">
                <span><Check aria-hidden="true" focusable="false" size={15} strokeWidth={2} />Free to join, no card</span>
                <span><Check aria-hidden="true" focusable="false" size={15} strokeWidth={2} />30% off for life for founders</span>
                <span><Check aria-hidden="true" focusable="false" size={15} strokeWidth={2} />Live in about 20 minutes</span>
              </div>
            </div>
            <LiveBuild />
          </div>
        </section>

        <div className="ld-strip">
          <div className="ld-wrap ld-strip-in">
            <p>Built for businesses that</p>
            <ul>
              {INDUSTRIES.map(({ icon: Icon, label }) => (
                <li key={label}><Icon aria-hidden="true" focusable="false" size={19} strokeWidth={1.5} />{label}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Problem */}
        <section data-reveal className="ld-sec">
          <div className="ld-wrap">
            <div className="ld-sec-head">
              <p className="ld-kicker">The problem</p>
              <h2 className="ld-h2">Stop bending your business to fit the software.</h2>
              <p className="ld-lede">
                Most SMEs run on paper, Excel and WhatsApp because configuring an ERP takes a
                consultant they cannot afford. Tectonic removes the configuring.
              </p>
            </div>
            <div className="ld-compare">
              <div className="ld-compare-card">
                <h3>The usual ERP</h3>
                <ul>
                  {OLD_WAY.map((t) => <li key={t}><X aria-hidden="true" focusable="false" size={19} strokeWidth={2} />{t}</li>)}
                </ul>
              </div>
              <div className="ld-compare-card is-new">
                <h3><img src="/brand/logo-dark.svg" alt="" width={28} height={28} />Tectonic</h3>
                <ul>
                  {NEW_WAY.map((t) => <li key={t}><Check aria-hidden="true" focusable="false" size={19} strokeWidth={2.5} />{t}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section data-reveal className="ld-sec" id="how" style={{ paddingTop: 0 }}>
          <div className="ld-wrap">
            <div className="ld-sec-head">
              <p className="ld-kicker">How it works</p>
              <h2 className="ld-h2">Three steps from a sentence to a working system.</h2>
            </div>
            <div className="ld-how">
              <article className="ld-how-card">
                <span className="ld-how-num">01</span>
                <h3>Describe how you work</h3>
                <p>Type it or say it, in the language you think in. No forms, no consultant, one question at a time.</p>
                <div className="ld-lang">
                  <div><b>English</b>We buy cotton in Multan, spin yarn, and sell to 40 mills on 30-day credit.</div>
                  <div><b>Urdu</b><span dir="rtl" lang="ur">ہم ملتان سے کپاس خریدتے ہیں اور دھاگا بناتے ہیں۔</span></div>
                  <div><b>Roman Urdu</b>Hum Multan se kapas khareedte hain, dhaaga banate hain, teen godam hain.</div>
                </div>
              </article>
              <article className="ld-how-card">
                <span className="ld-how-num">02</span>
                <h3>The agent builds and tests</h3>
                <p>It picks the modules you need, gives a reason for each, asks a few follow-ups, then builds, tests and connects them.</p>
                <ul className="ld-mini-steps">
                  <li><Receipt aria-hidden="true" focusable="false" size={16} strokeWidth={1.5} />Sales &amp; invoicing<span className="st" style={{ color: 'var(--positive-text)' }}>Ready</span></li>
                  <li><Package aria-hidden="true" focusable="false" size={16} strokeWidth={1.5} />Inventory<span className="st" style={{ color: 'var(--positive-text)' }}>Ready</span></li>
                  <li><Truck aria-hidden="true" focusable="false" size={16} strokeWidth={1.5} />Purchasing<span className="st" style={{ color: 'var(--lime-text)' }}>Testing</span></li>
                  <li><Calculator aria-hidden="true" focusable="false" size={16} strokeWidth={1.5} />Finance &amp; ledger<span className="st" style={{ color: 'var(--ink-subtle)' }}>Queued</span></li>
                </ul>
              </article>
              <article className="ld-how-card">
                <span className="ld-how-num">03</span>
                <h3>Run it, and just ask</h3>
                <p>Your logo, your team, your roles. The agent inside answers questions and does the work, with your approval.</p>
                <div className="ld-chat">
                  <div className="ld-bubble me">Who owes us for more than 60 days?</div>
                  <div className="ld-bubble agent">
                    <b>9 customers, PKR 11.7M in total.</b> The largest balance is 84 days old.
                    Shall I draft reminders in English and Urdu?
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Modules */}
        <section data-reveal className="ld-sec" id="modules" style={{ paddingTop: 0 }}>
          <div className="ld-wrap">
            <div className="ld-sec-head">
              <p className="ld-kicker">Modules</p>
              <h2 className="ld-h2">Sales to manufacturing. Switch on only what you use.</h2>
              <p className="ld-lede">
                Tested modules, composed for your business and connected to one ledger. Dependencies
                resolve themselves: point of sale brings inventory and finance with it.
              </p>
            </div>
            <div className="ld-mods">
              {MODULES.map(({ icon: Icon, name, text, tag }) => (
                <article className="ld-mod" key={name}>
                  <span className="ld-mod-ic"><Icon aria-hidden="true" focusable="false" size={21} strokeWidth={1.5} /></span>
                  <h3>{name}<span className={`ld-tag ${tag === 'At launch' ? 'is-lime' : ''}`}>{tag}</span></h3>
                  <p>{text}</p>
                </article>
              ))}
              <article className="ld-mod is-own">
                <span className="ld-mod-ic"><Sparkles aria-hidden="true" focusable="false" size={21} strokeWidth={1.5} /></span>
                <h3>Build your own</h3>
                <p>Describe a module that does not exist yet, like tracking dye-house cost per lot. The agent builds it.</p>
              </article>
            </div>
          </div>
        </section>

        {/* Agent */}
        <section data-reveal className="ld-sec" id="agent" style={{ paddingTop: 0 }}>
          <div className="ld-wrap ld-split">
            <div>
              <p className="ld-kicker">The agent inside</p>
              <h2 className="ld-h2">A colleague who knows every number in the business.</h2>
              <div className="ld-points">
                {AGENT_POINTS.map(({ icon: Icon, title, text }) => (
                  <div className="ld-point" key={title}>
                    <span className="ld-point-ic"><Icon aria-hidden="true" focusable="false" size={21} strokeWidth={1.5} /></span>
                    <div><h3>{title}</h3><p>{text}</p></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="ld-agent-card" role="group" aria-label="Example agent conversation">
              <div className="ld-chat">
                <div className="ld-bubble me">Reorder cotton whenever we are under two weeks of stock.</div>
                <div className="ld-agent-row">
                  <Blobby size={44} mood="happy" sleepAfterMs={null} label="Blobby, the Tectonic agent" />
                  <div className="ld-bubble agent">
                    Done. I checked usage at about 85 bales a day and set the reorder point at 1,190
                    bales. I drafted the first purchase order and it waits for your approval.
                  </div>
                </div>
              </div>
              <ul className="ld-mini-steps">
                <li><Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />Checked usage<span className="st" style={{ color: 'var(--positive-text)' }}>Done</span></li>
                <li><Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />Set reorder point<span className="st" style={{ color: 'var(--positive-text)' }}>Done</span></li>
                <li><Wallet aria-hidden="true" focusable="false" size={16} strokeWidth={1.5} />Drafted purchase order<span className="st" style={{ color: 'var(--lime-text)' }}>Approve</span></li>
              </ul>
              <div className="ld-suggest" aria-hidden="true">
                <span>Cash this week</span><span>Overdue invoices</span><span>Low stock</span>
              </div>
            </div>
          </div>
        </section>

        {/* SafeApply safety */}
        <section data-reveal className="ld-sec" id="safety" style={{ paddingTop: 0 }}>
          <div className="ld-wrap">
            <div className="ld-safe">
              <p className="ld-kicker">SafeApply safety</p>
              <h2 className="ld-h2">The AI proposes. Code decides.</h2>
              <p className="ld-lede" style={{ maxWidth: 640 }}>
                No model output ever writes to your database directly. Every change the agent
                proposes passes five gates before it touches a single record.
              </p>
              <div className="ld-pipe">
                {PIPELINE.map((s) => (
                  <div className="ld-pipe-step" key={s.n}>
                    <span className="n">{s.n}</span>
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </div>
                ))}
              </div>
              <div className="ld-safe-notes">
                <span><RotateCcw aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />One-click undo on every version</span>
                <span><History aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />Full audit log, human and agent</span>
                <span><Lock aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />Permissions checked on every answer</span>
                <span><Languages aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />English and Urdu, right-to-left</span>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section data-reveal className="ld-sec" id="pricing" style={{ paddingTop: 0 }}>
          <div className="ld-wrap">
            <div className="ld-plans-head">
              <div className="ld-sec-head">
                <p className="ld-kicker">Founding pricing</p>
                <h2 className="ld-h2">Join now, keep 30% off for as long as you stay.</h2>
              </div>
              <div className="ld-cur" role="group" aria-label="Currency">
                <button type="button" aria-pressed={cur === 'PKR'} onClick={() => setCur('PKR')}>PKR</button>
                <button type="button" aria-pressed={cur === 'USD'} onClick={() => setCur('USD')}>USD</button>
              </div>
            </div>
            <div className="ld-plans">
              {PLANS.map((p) => (
                <article className={`ld-plan ${p.hero ? 'is-hero' : ''}`} key={p.name}>
                  <div className="ld-plan-top">
                    <h3>{p.name}</h3>
                    {p.badge ? <span className="ld-tag is-lime">{p.badge}</span> : null}
                  </div>
                  <p className="who">{p.who}</p>
                  <div className={`was${p.was[cur] ? '' : ' is-empty'}`} aria-hidden={!p.was[cur] || undefined}>{p.was[cur] || '\u00a0'}</div>
                  <div className="price">{p.price[cur]}</div>
                  <div className="per">{p.per}</div>
                  <ul>
                    {p.features.map((f) => <li key={f}><Check aria-hidden="true" focusable="false" size={16} strokeWidth={2.5} />{f}</li>)}
                  </ul>
                  <Link href="/onboarding" className={`ld-btn ${p.hero ? 'ld-btn-lime' : 'ld-btn-ghost'}`}>{p.cta}</Link>
                </article>
              ))}
            </div>
            <p className="ld-plans-note">
              Monthly prices per company, not per seat beyond the user limit. The founding discount
              applies to the plan you choose at launch.
            </p>
          </div>
        </section>

        {/* FAQ */}
        <section data-reveal className="ld-sec" id="faq" style={{ paddingTop: 0 }}>
          <div className="ld-wrap ld-faq">
            <div>
              <p className="ld-kicker">FAQ</p>
              <h2 className="ld-h2">Questions before you join</h2>
              <p className="ld-lede">
                Something else? Write to <a href="mailto:hello@tectonic.app">hello@tectonic.app</a> and
                a person will answer.
              </p>
            </div>
            <div className="ld-faq-list">
              {FAQ.map((item, i) => (
                <details key={item.q} open={i === 0}>
                  <summary>{item.q}<ChevronDown aria-hidden="true" focusable="false" size={19} strokeWidth={2} /></summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section data-reveal className="ld-final">
          <div className="ld-wrap">
            <div className="ld-final-card">
              <div>
                <p className="ld-kicker">Founding cohort</p>
                <h2>Lay the first stone.</h2>
                <p>
                  Get early access, help decide what gets built next, and keep founding pricing for
                  life. It takes under a minute.
                </p>
                <EmailCapture id="final-email" cta="Reserve my spot" />
              </div>
              <Blobby size={260} mood="idle" autoTricks sleepAfterMs={null} label="Blobby, the Tectonic agent. Drag him to spin him." />
            </div>
          </div>
        </section>
      </main>

      <footer className="ld-footer">
        <div className="ld-wrap ld-footer-in">
          <Brand />
          <span className="ld-copy">© {new Date().getFullYear()} Tectonic. An ERP that forms around your business.</span>
          <nav aria-label="Footer">
            <a href="#how">How it works</a>
            <a href="#modules">Modules</a>
            <a href="#pricing">Pricing</a>
            <Link href="/onboarding">Start building</Link>
            <Link href="/waitlist">Join the waitlist</Link>
            <Link href="/sign-in">Sign in</Link>
            <a href="mailto:hello@tectonic.app">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

'use client';
import { ArrowUpRight, AtSign, History } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { act } from '../lib/api';

interface Digest { since: string; firstVisit: boolean; mentions: number; items: { label: string; count: number; href: string }[]; total: number }

function sinceText(iso: string) {
  const h = (Date.now() - new Date(iso).getTime()) / 3.6e6;
  if (h < 1) return 'earlier today';
  if (h < 24) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** "While you were away": what your team and the agent did since your last visit. */
export default function SinceLastVisit({ slug }: { slug: string }) {
  const [d, setD] = useState<Digest | null>(null);
  useEffect(() => { act<Digest>('digest.sinceLastVisit', { slug }).then(setD).catch(() => {}); }, [slug]);
  if (!d || (!d.items.length && !d.mentions)) return null;
  return (
    <section className="tx-digest" aria-label="Since your last visit">
      <span className="tx-digest-icon" aria-hidden><History size={16} /></span>
      <div className="tx-digest-main">
        <strong>{d.firstVisit ? 'In the last 24 hours' : `Since you were last here, ${sinceText(d.since)}`}</strong>
        <ul>
          {d.mentions > 0 && (
            <li><span className="tx-digest-pill mention"><AtSign size={12} /> {d.mentions} mention{d.mentions === 1 ? '' : 's'}</span></li>
          )}
          {d.items.map((i) => (
            <li key={i.label}>{i.href === `/${slug}`
              ? <span className="tx-digest-pill">{i.label}</span>
              : <Link href={i.href} className="tx-digest-pill">{i.label}<ArrowUpRight size={12} /></Link>}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

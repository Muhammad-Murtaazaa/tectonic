'use client';
import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import { applyLocale, applyTheme } from '../../components/Shell';

/** Dev harness chrome: theme/locale toggles persist exactly like the app shell. */
export default function DevChrome({ title, children }: { title: string; children: ReactNode }) {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [locale, setLocale] = useState<'en' | 'ur'>('en');
  const [logoOk, setLogoOk] = useState(true);
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    setLocale(document.documentElement.lang === 'ur' ? 'ur' : 'en');
  }, []);
  const btn: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px',
    borderRadius: 9999, border: '1px solid var(--line)', background: 'var(--surface-raised)',
    color: 'var(--ink)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  };
  return (
    <div style={{ minHeight: '100vh', background: 'var(--canvas)', color: 'var(--ink)' }}>
      <header style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '12px 24px', flexWrap: 'wrap',
        borderBottom: '1px solid var(--line)', background: 'var(--surface)', position: 'sticky', top: 0, zIndex: 20,
      }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoOk ? <img src="/brand/app-icon.svg" alt="" width={28} height={28} style={{ borderRadius: 7 }} onError={() => setLogoOk(false)} /> : null}
        <strong>Tectonic dev</strong>
        <nav style={{ display: 'flex', gap: 16, fontSize: 14 }}>
          <Link href="/dev/ui">UI gallery</Link>
          <Link href="/dev/screens">Screens</Link>
        </nav>
        <span style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{title}</span>
        <span style={{ marginInlineStart: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" style={btn} aria-label="Toggle theme" aria-pressed={theme === 'light'}
            onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); }}>
            {theme === 'dark' ? <Sun size={16} strokeWidth={1.5} /> : <Moon size={16} strokeWidth={1.5} />}
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
          <button type="button" style={btn} aria-label="Toggle locale" aria-pressed={locale === 'ur'}
            onClick={() => { const l = locale === 'en' ? 'ur' : 'en'; setLocale(l); applyLocale(l); }}>
            <Globe size={16} strokeWidth={1.5} />{locale === 'en' ? 'اردو' : 'EN'}
          </button>
        </span>
      </header>
      <main style={{ padding: '28px 24px 64px', maxWidth: 1280, margin: '0 auto', boxSizing: 'border-box' }}>{children}</main>
    </div>
  );
}

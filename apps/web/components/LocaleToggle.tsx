'use client';

// English / Urdu switch (stream 24). Persists `tectonic-locale`, sets
// <html lang/dir> via applyLocale, then reloads so server-rendered copy
// re-renders in the new locale and layout.tsx pre-paint picks it up.
//
// Integration (shell stream): render <LocaleToggle /> in the topbar next to
// the theme toggle. No props needed; styling is self-contained token vars.

import { useEffect, useState } from 'react';
import { applyLocale, getStoredLocale, t, type Locale } from '../lib/i18n';

const OPTIONS: { locale: Locale; label: string; ariaKey: 'shell.english' | 'shell.urdu' }[] = [
  { locale: 'en', label: 'EN', ariaKey: 'shell.english' },
  // The Urdu option is always labelled in Urdu script so an Urdu reader
  // can find it while the UI is still in English (and vice versa for EN).
  { locale: 'ur', label: 'اردو', ariaKey: 'shell.urdu' },
];

export default function LocaleToggle() {
  // Start at 'en' to match SSR markup; correct from storage after mount.
  const [locale, setLocale] = useState<Locale>('en');

  useEffect(() => {
    setLocale(getStoredLocale());
  }, []);

  function choose(next: Locale) {
    if (next === locale) return;
    applyLocale(next);
    window.location.reload();
  }

  return (
    <div
      role="group"
      aria-label={t(locale, 'shell.language')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: 2,
        borderRadius: 'var(--radius-full)',
        background: 'var(--surface-raised)',
        border: '1px solid var(--line)',
      }}
    >
      {OPTIONS.map(({ locale: option, label, ariaKey }) => {
        const active = option === locale;
        return (
          <button
            key={option}
            type="button"
            lang={option}
            aria-label={`${label}, ${t(locale, ariaKey)}`}
            aria-pressed={active}
            onClick={() => choose(option)}
            style={{
              // 36px target to match the topbar icon buttons; 20px line
              // height so Urdu script glyphs are not clipped at 13px.
              minHeight: 36,
              minWidth: 44,
              paddingInline: 'var(--space-2)',
              transition: 'background .15s ease, color .15s ease',
              borderRadius: 'var(--radius-full)',
              border: 'none',
              cursor: active ? 'default' : 'pointer',
              font: 'inherit',
              fontSize: 13,
              fontWeight: 500,
              lineHeight: '20px',
              background: active ? 'var(--inverse)' : 'transparent',
              color: active ? 'var(--on-inverse)' : 'var(--ink-muted)',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

/* Shared by the landing and waitlist headers so a visitor who switches to
   the light theme can switch back from any marketing page. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  }, []);
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('tectonic-theme', next); } catch { /* private mode */ }
    setTheme(next);
  };
  return (
    <button type="button" className="ld-theme" onClick={flip}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
      {theme === 'dark' ? <Sun aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} /> : <Moon aria-hidden="true" focusable="false" size={17} strokeWidth={1.5} />}
    </button>
  );
}

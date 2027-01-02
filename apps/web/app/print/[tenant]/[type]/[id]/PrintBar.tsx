'use client';
import { ArrowLeft, Download, Palette, Printer } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

export default function PrintBar({ back, title, auto, designHref }: { back: string; title: string; auto: boolean; designHref: string }) {
  useEffect(() => {
    document.title = title;
    if (auto) { const t = setTimeout(() => window.print(), 600); return () => clearTimeout(t); }
  }, [auto, title]);
  return (
    <div className="print-bar">
      <Link href={back} className="tx-btn ghost"><ArrowLeft size={14} /> Back</Link>
      <strong>{title}</strong>
      <span className="print-hint">To save a PDF, choose “Save as PDF” as the printer.</span>
      <Link href={designHref} className="tx-btn ghost"><Palette size={14} /> Design</Link>
      <button type="button" className="tx-btn ghost" onClick={() => window.print()}><Download size={14} /> PDF</button>
      <button type="button" className="tx-btn primary" onClick={() => window.print()}><Printer size={14} /> Print</button>
    </div>
  );
}

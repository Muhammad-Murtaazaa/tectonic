'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';

type Item = { key: string; title: string; module: string; description: string; cadence: string };

export default function CatalogueClient({ tenant, items, canImport = true }: { tenant: string; items: Item[]; canImport?: boolean }) {
  const [q, setQ] = useState('');
  const [mod, setMod] = useState('All');
  const modules = useMemo(() => ['All', ...Array.from(new Set(items.map((i) => i.module)))], [items]);
  const shown = items.filter((i) => (mod === 'All' || i.module === mod)
    && `${i.title} ${i.description} ${i.module}`.toLowerCase().includes(q.toLowerCase()));
  const extraMatches = (text: string, module: string) =>
    (mod === 'All' || mod === module) && text.toLowerCase().includes(q.toLowerCase());
  return (
    <>
      <div className="toolbar rpt-no-print">
        <label className="field">Search reports
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search reports…" type="search" />
        </label>
        <label className="field">Module
          <select value={mod} onChange={(e) => setMod(e.target.value)}>
            {modules.map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <Link className="btn" href={`/${tenant}/reports/ask`}>Ask a question</Link>
        <Link className="btn primary" href={`/${tenant}/reports/builder`}>New report</Link>
      </div>
      <h2 className="rpt-sr-only">All reports</h2>
      <p className="rpt-sr-only" role="status">{shown.length} report{shown.length === 1 ? '' : 's'} shown</p>
      {shown.length === 0 && !extraMatches('import products inventory csv', 'Inventory')
        && !extraMatches('scheduled reports automatic', 'Reports')
        && <p className="note" role="status">No reports match “{q}”. Clear the search or pick another module.</p>}
      <ul className="rpt-cards">
        {shown.map((i) => (
          <li key={i.key}>
          <Link className="rpt-card" href={`/${tenant}/reports/${i.key}`}>
            <h3>{i.title}</h3>
            <p>{i.description}</p>
            <div className="meta">{i.module} · {i.cadence}</div>
          </Link>
          </li>
        ))}
        {canImport && extraMatches('import products inventory csv spreadsheet', 'Inventory') && (
        <li>
        <Link className="rpt-card" href={`/${tenant}/reports/import`}>
          <h3>Import products</h3>
          <p>Bring a spreadsheet in: upload CSV, check the field mapping, fix row errors, then confirm.</p>
          <div className="meta">Inventory · CSV</div>
        </Link>
        </li>)}
        {extraMatches('scheduled reports automatic daily weekly monthly', 'Reports') && (
        <li>
        <Link className="rpt-card" href={`/${tenant}/reports/scheduled`}>
          <h3>Scheduled reports</h3>
          <p>Send a report on a daily, weekly or monthly rhythm, or run one now.</p>
          <div className="meta">Reports · Automatic</div>
        </Link>
        </li>)}
      </ul>
    </>
  );
}

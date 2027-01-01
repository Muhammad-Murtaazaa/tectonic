'use client';
import { useMemo, useState } from 'react';
import { act } from '../../../../lib/api';

const FIELDS = [
  ['sku', 'SKU'], ['name', 'Name *'], ['category', 'Category'], ['baseUom', 'Unit'],
  ['barcode', 'Barcode'], ['salePrice', 'Sale price (PKR)'], ['cost', 'Cost (PKR)'],
  ['openingQty', 'Opening stock'], ['reorderPoint', 'Reorder point'], ['reorderQty', 'Reorder qty'],
  ['taxRate', 'Tax rate %'],
] as const;
const ALIASES: Record<string, string> = {
  sku: 'sku', code: 'sku', itemcode: 'sku', name: 'name', product: 'name', productname: 'name', item: 'name', title: 'name',
  category: 'category', group: 'category', uom: 'baseUom', unit: 'baseUom', baseuom: 'baseUom',
  barcode: 'barcode', ean: 'barcode', saleprice: 'salePrice', price: 'salePrice', sellingprice: 'salePrice', rate: 'salePrice',
  cost: 'cost', costprice: 'cost', purchaseprice: 'cost', reorderpoint: 'reorderPoint', reorder: 'reorderPoint',
  openingqty: 'openingQty', openingstock: 'openingQty', stock: 'openingQty', qty: 'openingQty', quantity: 'openingQty',
  reorderqty: 'reorderQty', reorderquantity: 'reorderQty',
  taxrate: 'taxRate', tax: 'taxRate', gst: 'taxRate',
};
const SAMPLE = 'sku,name,category,unit,salePrice,cost,reorderPoint\nSKU-100,Cotton yarn 20s,Yarn,kg,1450,1180,50\nSKU-101,Poplin fabric,Fabric,m,620,470,100';

export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const grid: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const firstLine = src.split('\n', 1)[0] || '';
  const delimiter = ['\t', ';', ','].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); cell = ''; if (row.some((c) => c.trim())) grid.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) grid.push(row);
  if (!grid.length) return { headers: [], rows: [] };
  const headers = grid[0].map((h) => h.trim());
  const rows = grid.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])));
  return { headers, rows };
}

/** "PKR 1,450" / "Rs. 620" -> 1450 / 620; NaN when not a number. */
export function parseAmount(v: string): number {
  return Number(String(v).replace(/pkr|rs\.?/gi, '').replace(/,/g, '').trim());
}

function guessMapping(headers: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headers) {
    const key = h.toLowerCase().replace(/[^a-z]/g, '');
    if (ALIASES[key]) out[h] = ALIASES[key];
  }
  return out;
}

export default function ImportClient() {
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [previewNote, setPreviewNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);

  const parsed = useMemo(() => parseCsv(csv), [csv]);
  const mappedRows = useMemo(() => parsed.rows.map((r) => {
    const out: Record<string, string> = {};
    for (const [header, field] of Object.entries(mapping)) if (field) out[field] = r[header] ?? '';
    return out;
  }), [parsed, mapping]);

  const rowErrors = useMemo(() => {
    const errs: { row: number; field: string; message: string }[] = [];
    const seenSku = new Map<string, number>();
    const mappedTo = new Map<string, string>();
    for (const [header, field] of Object.entries(mapping)) {
      if (!field) continue;
      if (mappedTo.has(field))
        errs.push({ row: 1, field, message: `Both “${mappedTo.get(field)}” and “${header}” import into ${field}; keep one` });
      else mappedTo.set(field, header);
    }
    const seenHeader = new Set<string>();
    for (const h of parsed.headers) {
      if (seenHeader.has(h)) errs.push({ row: 1, field: h, message: `Column “${h}” appears twice; rename one in the file` });
      seenHeader.add(h);
    }
    mappedRows.forEach((r, i) => {
      if (!r.name?.trim()) errs.push({ row: i + 2, field: 'name', message: 'Name is required (map a column to Name)' });
      for (const f of ['salePrice', 'cost', 'openingQty', 'reorderPoint', 'reorderQty', 'taxRate']) {
        if (!r[f]) continue;
        const n = parseAmount(r[f]);
        if (Number.isNaN(n)) errs.push({ row: i + 2, field: f, message: `“${r[f]}” is not a number` });
        else if (n < 0) errs.push({ row: i + 2, field: f, message: 'Must not be negative' });
        else if (f === 'taxRate' && n > 100) errs.push({ row: i + 2, field: f, message: 'Tax rate must be between 0 and 100' });
      }
      if (r.sku) {
        if (seenSku.has(r.sku)) errs.push({ row: i + 2, field: 'sku', message: `Duplicate SKU in file (first on row ${seenSku.get(r.sku)})` });
        else seenSku.set(r.sku, i + 2);
      }
    });
    return errs;
  }, [mappedRows, mapping, parsed.headers]);

  async function preview(text: string) {
    const p = parseCsv(text);
    setResult(null); setError('');
    if (!p.headers.length) { setMapping({}); setPreviewNote(''); return; }
    setBusy('preview');
    try {
      const data: any = await act('agent.importPreview', { entity: 'products', csv: text, headers: p.headers, rows: p.rows.slice(0, 50) });
      const suggested = data?.mapping || data?.fieldMapping || data?.columns;
      if (suggested && typeof suggested === 'object') {
        // Accept either header->field or field->header shapes.
        const norm: Record<string, string> = {};
        const known = new Set<string>(FIELDS.map(([k]) => k));
        const fixField = (f: string) => (f === 'qty' ? 'openingQty' : f);
        for (const [k, v] of Object.entries(suggested)) {
          if (p.headers.includes(k) && known.has(fixField(String(v)))) norm[k] = fixField(String(v));
          else if (p.headers.includes(String(v)) && known.has(fixField(k))) norm[String(v)] = fixField(k);
        }
        setMapping({ ...guessMapping(p.headers), ...norm });
        setPreviewNote(`I mapped ${Object.keys(norm).length} of ${p.headers.length} columns. Check the mapping below before confirming.`);
      } else {
        setMapping(guessMapping(p.headers));
        setPreviewNote('The import assistant returned no mapping, so I matched column names locally. Check the mapping below.');
      }
    } catch {
      setMapping(guessMapping(p.headers));
      setPreviewNote('The import assistant is unavailable, so I matched column names locally. Check the mapping below before confirming.');
    } finally { setBusy(''); }
  }

  async function confirm() {
    setBusy('confirm'); setError(''); setResult(null);
    // Every key present on every row: the import action derives headers
    // from the first row's keys, and undefined keys vanish in JSON, which
    // would silently drop later rows' values for those fields.
    const rows = mappedRows.map((r) => ({
      sku: r.sku || '', name: r.name || '', category: r.category || '',
      baseUom: r.baseUom || '', barcode: r.barcode || '',
      salePriceMinor: r.salePrice ? Math.round(parseAmount(r.salePrice) * 100) : '',
      costMinor: r.cost ? Math.round(parseAmount(r.cost) * 100) : '',
      openingQty: r.openingQty ? parseAmount(r.openingQty) : '',
      reorderPoint: r.reorderPoint ? parseAmount(r.reorderPoint) : '',
      reorderQty: r.reorderQty ? parseAmount(r.reorderQty) : '',
      taxRate: r.taxRate ? parseAmount(r.taxRate) : '',
    }));
    try {
      const data: any = await act('agent.importProducts', { entity: 'products', mapping, rows, csv });
      setResult(data);
    } catch (e: any) {
      setError(`Import did not run: ${e?.message || 'the import action is unavailable'}. Nothing was imported; your CSV and mapping are still here to retry.`);
    } finally { setBusy(''); }
  }

  const serverErrors: any[] = result?.errors || result?.rowErrors || result?.failed || [];
  const imported = result?.imported ?? result?.created ?? result?.count;

  return (
    <>
      <div className="toolbar rpt-no-print">
        <label className="field">CSV file
          <input type="file" accept=".csv,text/csv" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            if (f.size > 5 * 1024 * 1024) { setError('That file is over 5 MB. Split it into smaller CSV files and import them one by one.'); return; }
            setFileName(f.name);
            const text = await f.text(); setCsv(text); preview(text);
          }} />
        </label>
        <button type="button" className="btn" onClick={() => { setCsv(SAMPLE); setFileName(''); preview(SAMPLE); }}>
          Load a sample
        </button>
        {fileName && <span className="note">{fileName}</span>}
      </div>
      <label className="field rpt-no-print">Or paste CSV (first row = column names)
        <textarea value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} placeholder={SAMPLE} spellCheck={false} />
      </label>
      <div className="toolbar rpt-no-print" style={{ marginTop: 10 }}>
        <button type="button" className="btn" disabled={!csv.trim() || busy === 'preview'}
          onClick={() => preview(csv)}>{busy === 'preview' ? 'Checking mapping…' : 'Preview mapping'}</button>
        <span className="note" role="status">{parsed.rows.length ? `${parsed.rows.length} data row${parsed.rows.length === 1 ? '' : 's'} · ${parsed.headers.length} columns` : 'No rows yet'}</span>
      </div>
      {previewNote && <div className="alert info" role="status">{previewNote}</div>}
      {error && <div className="alert bad" role="alert">{error}</div>}
      {parsed.headers.length > 0 && (<>
        <h2>Field mapping</h2>
        <div className="rpt-table-wrap" role="region" aria-label="Field mapping table" tabIndex={0}><table>
          <caption className="rpt-sr-only">Field mapping: choose where each of your columns imports</caption>
          <thead><tr><th scope="col">Your column</th><th scope="col">First value</th><th scope="col">Imports into</th></tr></thead>
          <tbody>{parsed.headers.map((h, hi) => (
            <tr key={`${hi}-${h}`}><th scope="row" className="wrap">{h}</th><td className="wrap">{parsed.rows[0]?.[h] || '—'}</td>
              <td><select aria-label={`Map column ${hi + 1}, ${h}, into`} value={mapping[h] || ''}
                onChange={(e) => { setMapping((m) => ({ ...m, [h]: e.target.value })); setResult(null); }}>
                <option value="">Do not import</option>
                {FIELDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select></td></tr>
          ))}</tbody>
        </table></div>
        <h2>Preview (first {Math.min(20, mappedRows.length)} of {mappedRows.length})</h2>
        <div className="rpt-table-wrap" role="region" aria-label="Import preview table" tabIndex={0}><table>
          <caption className="rpt-sr-only">Preview of the rows as they will import</caption>
          <thead><tr><th scope="col">Row</th>{FIELDS.map(([k, label]) => <th key={k} scope="col">{label}</th>)}</tr></thead>
          <tbody>{mappedRows.slice(0, 20).map((r, i) => (
            <tr key={i}><th scope="row">{i + 2}</th>{FIELDS.map(([k]) => <td key={k} className="wrap">{r[k] || '—'}</td>)}</tr>
          ))}</tbody>
        </table></div>
        {rowErrors.length > 0 ? (<>
          <h2>Row errors to fix ({rowErrors.length})</h2>
          <div className="rpt-table-wrap" role="region" aria-label="Row errors table" tabIndex={0}><table>
            <caption className="rpt-sr-only">Row errors to fix before importing</caption>
            <thead><tr><th scope="col">Row</th><th scope="col">Field</th><th scope="col">Problem</th></tr></thead>
            <tbody>{rowErrors.slice(0, 100).map((e, i) => (
              <tr key={i}><th scope="row">{e.row}</th><td>{e.field}</td><td className="wrap">{e.message}</td></tr>))}</tbody>
          </table></div>
        </>) : <div className="alert ok" role="status">No row errors found locally. Confirm to import {mappedRows.length} product{mappedRows.length === 1 ? '' : 's'}.</div>}
        <div className="toolbar rpt-no-print" style={{ marginTop: 14 }}>
          <button type="button" className="btn primary" disabled={busy === 'confirm' || mappedRows.length === 0 || !!result}
            onClick={confirm}>{busy === 'confirm' ? 'Importing…' : result ? 'Imported — edit the CSV or mapping to import again' : `Confirm import of ${mappedRows.length} rows`}</button>
          {rowErrors.length > 0 && <span className="note">Rows with errors will be reported back per row; fix them above first for a clean import.</span>}
        </div>
      </>)}
      {result && (<>
        <div className="alert ok" role="status">
          Import finished{imported !== undefined ? `: ${imported} product${Number(imported) === 1 ? '' : 's'} imported` : ''}.
          {result.message ? ` ${result.message}` : ''}
        </div>
        {serverErrors.length > 0 && (<>
          <h2>Rows the server rejected ({serverErrors.length})</h2>
          <div className="rpt-table-wrap" role="region" aria-label="Rejected rows table" tabIndex={0}><table>
            <caption className="rpt-sr-only">Rows the server rejected</caption>
            <thead><tr><th scope="col">Row</th><th scope="col">Field</th><th scope="col">Problem</th></tr></thead>
            <tbody>{serverErrors.map((e: any, i: number) => (
              <tr key={i}><th scope="row">{e.index !== undefined ? e.index + 2 : e.row !== undefined ? e.row + 1 : i + 2}</th><td>{e.field || (e.fields ? Object.keys(e.fields).join(', ') : '—')}</td>
                <td className="wrap">{String(e.message || e.error || e)}</td></tr>))}</tbody>
          </table></div>
        </>)}
      </>)}
    </>
  );
}

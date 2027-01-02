'use client';
import { Check, FileText, Printer, RotateCcw, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import DocumentView, { SAMPLE_DOC, type DocData, type DocSettings } from '../../../../components/documents/DocumentView';
import { act } from '../../../../lib/api';
import { toast } from '../../../../lib/toast';

const LAYOUTS: { v: DocSettings['layout']; label: string; hint: string }[] = [
  { v: 'modern', label: 'Modern', hint: 'Accent edge, tinted table' },
  { v: 'classic', label: 'Classic', hint: 'Top rule, formal title' },
  { v: 'bold', label: 'Bold', hint: 'Full colour header' },
  { v: 'minimal', label: 'Minimal', hint: 'Ink only, lots of air' },
];
// Customer-facing document colours (data for the letterhead, not UI tokens).
const ACCENTS = ['#5FC21F', '#1F3A5F', '#2E4A9E', '#6B1F2A', '#0E5A5A', '#C8A24A', '#E4572E', '#111111'];
const FONTS = ['Inter', 'Instrument Sans', 'Georgia', 'IBM Plex Mono', 'Noto Nastaliq Urdu'];
const HEADER = [['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website'], ['ntn', 'NTN'], ['strn', 'STRN']] as const;
const COLUMNS = [['sku', 'SKU'], ['qty', 'Quantity'], ['rate', 'Rate'], ['discount', 'Discount'], ['tax', 'Tax'], ['amount', 'Amount']] as const;
const TYPES: [DocData['type'], string][] = [['invoice', 'Invoice'], ['quote', 'Quote'], ['purchaseOrder', 'Purchase order']];

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ap-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}
function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="dd-toggle">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
    </label>
  );
}

/** Letterhead designer: every change shows on the live A4 preview, then saves for all printed documents. */
export default function DocumentsSettings() {
  const [data, setData] = useState<any>(null);
  const [s, setS] = useState<DocSettings | null>(null);
  const [type, setType] = useState<DocData['type']>('invoice');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { act('documents.get', {}).then((d: any) => { setData(d); setS(d.documents); }).catch((e) => setError(e.message)); }, []);
  const dirty = useMemo(() => !!data && JSON.stringify(s) !== JSON.stringify(data.documents), [s, data]);

  if (error) return <main className="dd-page"><p>{error}</p></main>;
  if (!s || !data) return <main className="dd-page"><div className="tx-chart-skel" style={{ height: 600 }} /></main>;
  const set = (patch: Partial<DocSettings>) => setS({ ...s, ...patch });
  const toggleIn = (key: 'headerFields' | 'columns', v: string) => set({ [key]: s[key].includes(v) ? s[key].filter((x) => x !== v) : [...s[key], v] } as any);
  const save = async () => {
    setBusy(true);
    try {
      await toast.promise(act('documents.update', s).then((d: any) => { setData(d); setS(d.documents); return d; }), {
        loading: 'Saving your letterhead…', success: 'Letterhead saved', error: 'Could not save the letterhead',
      });
    } catch { /* toast shows it */ } finally { setBusy(false); }
  };
  const ro = !data.canEdit;

  return (
    <main className="dd-page">
      <header className="dd-head">
        <div>
          <h1><FileText size={20} /> Documents & letterhead</h1>
          <p>Design how invoices, quotes and purchase orders look when you print them or save a PDF.</p>
        </div>
        <div className="dd-actions">
          <button type="button" className="tx-btn ghost" disabled={!dirty} onClick={() => setS(data.documents)}><RotateCcw size={14} /> Discard</button>
          <button type="button" className="tx-btn ghost" onClick={() => window.print()}><Printer size={14} /> Print sample</button>
          <button type="button" className="tx-btn primary" disabled={!dirty || busy || ro} onClick={save}><Save size={14} /> {dirty ? 'Save changes' : 'Saved'}</button>
        </div>
      </header>
      {ro && <p className="dd-note">You can look around. Ask the owner to change the letterhead.</p>}

      <div className="dd-grid">
        <fieldset className="dd-controls" disabled={ro}>
          <section>
            <h3>Layout</h3>
            <div className="dd-layouts" role="radiogroup" aria-label="Layout">
              {LAYOUTS.map((l) => (
                <button key={l.v} type="button" role="radio" aria-checked={s.layout === l.v} className={`dd-layout lay-${l.v}`} onClick={() => set({ layout: l.v })}>
                  <span className="dd-thumb" aria-hidden><i /><b /><em /><em /><em /></span>
                  <strong>{l.label}</strong><span>{l.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <h3>Colour</h3>
            <div className="ap-swatches" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={s.accent.toUpperCase() === c} aria-label={c} style={{ background: c }} onClick={() => set({ accent: c })}>
                  {s.accent.toUpperCase() === c && <Check size={14} color="#fff" />}
                </button>
              ))}
              <label className={`ap-custom ${!ACCENTS.includes(s.accent.toUpperCase()) ? 'is-on' : ''}`} title="Your brand colour">
                <input type="color" value={s.accent} aria-label="Custom colour" onChange={(e) => set({ accent: e.target.value.toUpperCase() })} />
                <span style={{ background: s.accent }} />
              </label>
            </div>
          </section>

          <section className="dd-row2">
            <div><h3>Font</h3>
              <select className="dd-input" value={s.font} onChange={(e) => set({ font: e.target.value })} aria-label="Font">
                {FONTS.map((f) => <option key={f}>{f}</option>)}
              </select>
            </div>
            <div><h3>Paper</h3><Seg label="Paper" value={s.paper} onChange={(paper) => set({ paper })} options={[['A4', 'A4'], ['Letter', 'Letter'], ['A5', 'A5']]} /></div>
          </section>
          <section className="dd-row2">
            <div><h3>Logo position</h3><Seg label="Logo position" value={s.logoPosition} onChange={(logoPosition) => set({ logoPosition })} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} /></div>
            <div><h3>Margins</h3><Seg label="Margins" value={s.margins} onChange={(margins) => set({ margins })} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} /></div>
          </section>

          <section>
            <h3>Titles</h3>
            <div className="dd-row3">
              {TYPES.map(([t, l]) => (
                <label key={t} className="dd-field"><span>{l}</span>
                  <input className="dd-input" value={s.titles[t] || ''} maxLength={40} onFocus={() => setType(t)} onChange={(e) => set({ titles: { ...s.titles, [t]: e.target.value } })} />
                </label>
              ))}
            </div>
          </section>

          <section>
            <h3>Company details in the header</h3>
            <div className="dd-chips">
              {HEADER.map(([k, l]) => <button key={k} type="button" aria-pressed={s.headerFields.includes(k)} onClick={() => toggleIn('headerFields', k)}>{s.headerFields.includes(k) && <Check size={12} />}{l}</button>)}
            </div>
            <p className="dd-hint">Values come from Settings → Company. The logo comes from Settings → Branding.</p>
          </section>

          <section>
            <h3>Line columns</h3>
            <div className="dd-chips">
              {COLUMNS.map(([k, l]) => <button key={k} type="button" aria-pressed={s.columns.includes(k)} disabled={k === 'amount'} onClick={() => toggleIn('columns', k)}>{s.columns.includes(k) && <Check size={12} />}{l}</button>)}
            </div>
          </section>

          <section className="dd-toggles">
            <Toggle label="Show logo" on={s.showLogo} onChange={(showLogo) => set({ showLogo })} />
            <Toggle label="Balance due box on invoices" on={s.showBalance} onChange={(showBalance) => set({ showBalance })} />
            <Toggle label="PAID / DRAFT stamp" on={s.watermark} onChange={(watermark) => set({ watermark })} />
            <Toggle label="Signature line" on={s.showSignature} onChange={(showSignature) => set({ showSignature })} />
            {s.showSignature && <label className="dd-field"><span>Signature caption</span><input className="dd-input" value={s.signatureLabel} maxLength={60} onChange={(e) => set({ signatureLabel: e.target.value })} /></label>}
          </section>

          <section>
            <label className="dd-field"><span>Terms</span><textarea className="dd-input" rows={3} value={s.terms} maxLength={1200} onChange={(e) => set({ terms: e.target.value })} /></label>
            <label className="dd-field"><span>Bank details</span><textarea className="dd-input" rows={2} value={s.bank} maxLength={400} placeholder="Meezan Bank · IBAN PK00 MEZN 0000 0000 0000" onChange={(e) => set({ bank: e.target.value })} /></label>
            <label className="dd-field"><span>Footer</span><input className="dd-input" value={s.footer} maxLength={300} onChange={(e) => set({ footer: e.target.value })} /></label>
          </section>
        </fieldset>

        <div className="dd-preview">
          <div className="dd-preview-bar">
            <Seg label="Preview" value={type} onChange={setType} options={TYPES} />
            <span>Live preview with sample data</span>
          </div>
          <div className="dd-paper"><DocumentView s={s} company={data.company} doc={SAMPLE_DOC[type]} scale={0.62} /></div>
        </div>
      </div>
    </main>
  );
}

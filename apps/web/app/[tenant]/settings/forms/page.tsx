'use client';
import { Asterisk, Eye, EyeOff, Lock, RotateCcw, Save, TextCursorInput } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { act } from '../../../../lib/api';
import { invalidateFormRules } from '../../../../lib/form-rules';
import { toast } from '../../../../lib/toast';

interface Field { key: string; label: string; locked?: boolean }
interface Rule { hidden?: boolean; required?: boolean; label?: string }
const FORMS: [string, string, string][] = [
  ['customer', 'Customer', 'The form your team fills in when adding or editing a customer.'],
  ['product', 'Product', 'The form for adding or editing a product or service.'],
];

/** Shape the forms to your business: hide fields you never use, rename them, make the important ones required. */
export default function FormsSettings() {
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState('customer');
  const [rules, setRules] = useState<Record<string, Rule>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('form');
    if (q && FORMS.some(([k]) => k === q)) setForm(q);
    act('forms.get', {}).then(setData).catch((e) => toast.error('Could not load forms', { body: e.message }));
  }, []);
  useEffect(() => { if (data) setRules(data.rules?.[form] || {}); }, [data, form]);
  const fields: Field[] = data?.fields?.[form] || [];
  const dirty = useMemo(() => JSON.stringify(rules) !== JSON.stringify(data?.rules?.[form] || {}), [rules, data, form]);
  const set = (k: string, patch: Rule) => setRules((r) => {
    const next = { ...r, [k]: { ...r[k], ...patch } };
    if (next[k]!.hidden) delete next[k]!.required;
    return next;
  });
  const save = async () => {
    setBusy(true);
    try {
      const d = await toast.promise(act('forms.update', { form, rules }), { loading: 'Saving form…', success: 'Form updated for everyone in the workspace', error: 'Could not save the form' });
      setData(d); invalidateFormRules();
    } catch { /* toast shows it */ } finally { setBusy(false); }
  };
  if (!data) return <main className="dd-page"><div className="tx-chart-skel" style={{ height: 420 }} /></main>;
  const ro = !data.canEdit;
  const visible = fields.filter((f) => !rules[f.key]?.hidden);

  return (
    <main className="dd-page">
      <header className="dd-head">
        <div>
          <h1><TextCursorInput size={20} /> Form fields</h1>
          <p>Hide what your business never uses, rename fields in your own words, and make the important ones required.</p>
        </div>
        <div className="dd-actions">
          <button type="button" className="tx-btn ghost" disabled={!dirty} onClick={() => setRules(data.rules?.[form] || {})}><RotateCcw size={14} /> Discard</button>
          <button type="button" className="tx-btn primary" disabled={!dirty || busy || ro} onClick={save}><Save size={14} /> {dirty ? 'Save form' : 'Saved'}</button>
        </div>
      </header>
      {ro && <p className="dd-note">You can look around. Ask the owner to change these forms.</p>}
      <div className="ff-tabs" role="tablist" aria-label="Form">
        {FORMS.map(([k, l, d]) => (
          <button key={k} type="button" role="tab" aria-selected={form === k} onClick={() => setForm(k)}><strong>{l}</strong><span>{d}</span></button>
        ))}
      </div>
      <div className="ff-grid">
        <fieldset className="ff-list" disabled={ro}>
          <div className="ff-row ff-headrow" aria-hidden><span>Field</span><span>Label your team sees</span><span>Show</span><span>Required</span></div>
          {fields.map((f) => {
            const r = rules[f.key] || {};
            return (
              <div key={f.key} className={`ff-row ${r.hidden ? 'is-hidden' : ''}`}>
                <span className="ff-key">{f.locked && <Lock size={12} aria-label="Always shown" />} {f.label}</span>
                <input className="dd-input" value={r.label ?? ''} placeholder={f.label} maxLength={40} aria-label={`Label for ${f.label}`}
                  onChange={(e) => set(f.key, { label: e.target.value || undefined })} />
                <button type="button" className="ff-icon" role="switch" aria-checked={!r.hidden} aria-label={`Show ${f.label}`} disabled={f.locked}
                  onClick={() => set(f.key, { hidden: !r.hidden })} title={f.locked ? 'This field is always shown' : r.hidden ? 'Hidden' : 'Shown'}>
                  {r.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button type="button" className="ff-icon" role="switch" aria-checked={!!r.required || !!f.locked} aria-label={`Require ${f.label}`} disabled={f.locked || r.hidden}
                  onClick={() => set(f.key, { required: !r.required })}>
                  <Asterisk size={15} />
                </button>
              </div>
            );
          })}
        </fieldset>
        <aside className="ff-preview" aria-label="Preview">
          <h3>Preview</h3>
          <div className="ff-form">
            {visible.map((f) => (
              <label key={f.key} className="ff-pfield">
                <span>{rules[f.key]?.label || f.label}{(rules[f.key]?.required || f.locked) && <em> *</em>}</span>
                <i />
              </label>
            ))}
          </div>
          <p className="dd-hint">{fields.length - visible.length} hidden · hidden fields keep any values already saved.</p>
        </aside>
      </div>
    </main>
  );
}

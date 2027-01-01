import { fmtMoney, inv } from '../_data';
import { ReorderTable } from '../_client';
import { getReorderSuggestions } from '../../../../../../packages/core/src/services/inventory.actions';

export default async function ReorderPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  let rows: any[] = []; let total = 0; let loadError = '';
  try {
    const res = getReorderSuggestions(d.store, d.ctx, {});
    rows = res.rows; total = res.totalEstCostMinor;
  } catch (e: any) { loadError = e?.message ?? 'Reorder suggestions could not be loaded.'; }
  return (<>
    <div className="inv-head"><div><h1>Reorder</h1>
      <div className="inv-sub">{rows.length} item{rows.length === 1 ? '' : 's'} at or below reorder point · estimated {fmtMoney(total)} to restock</div></div></div>
    <section className="inv-agent"><div className="who">Tectonic agent</div>
      <h2>{rows.length ? `I found ${rows.length} item${rows.length === 1 ? '' : 's'} running low` : 'Nothing needs reordering right now'}</h2>
      <p>{loadError ? `I could not load reorder suggestions: ${loadError}`
        : rows.length
        ? 'Suggested quantities bring stock back to twice the reorder point (or a month of recent use, whichever is more). Drafting creates a purchase order when a supplier is known, otherwise a requisition for Purchasing to price.'
        : 'I check every active item against its reorder point. Items will appear here as soon as they run low.'}</p>
    </section>
    <ReorderTable tenant={tenant} rows={rows} />
  </>);
}

import { inv } from '../_data';
import { ProductsTable } from '../_client';

export default async function ProductsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  return (<>
    <div className="inv-head"><div><h1>Products</h1>
      <div className="inv-sub">{d.productRows.filter((p:any) => p.status === 'active').length} active items · {d.categories.length} categories</div></div></div>
    <ProductsTable tenant={tenant} rows={d.productRows} customFields={d.customFields} categories={d.categories} />
  </>);
}

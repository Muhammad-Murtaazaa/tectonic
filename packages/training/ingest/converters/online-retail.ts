// Online Retail II -> demo-business seed aggregates (NOT SFT rows).
//
// Assumed source schema (UCI Online Retail II invoice lines):
//   { Invoice|InvoiceNo, StockCode, Description, Quantity,
//     InvoiceDate, Price|UnitPrice, 'Customer ID'|CustomerID, Country }
// Return type differs from the other converters on purpose:
//   { examples: [] (always empty — nothing here is a training row),
//     dropped, seed: DemoBusinessSeed, meta: {source_dataset, licence,
//     external: true} }
// seed = { customers, products, stock, summary }: top customers/products
// by revenue (opts.limit caps EACH list, default 100; aggregates always
// cover every row), stock = net quantity sold per product (this dataset
// has sales only, so "stock" is a seed quantity derived from net sold,
// labelled as such — it is not a real inventory count). Cancelled
// invoices (Invoice starting with 'C') and negative-quantity returns are
// counted separately and excluded from revenue; anonymous rows (no
// customer id) still count toward products/summary.
import {
  assertLicence, isMain, isObj, pickStr,
  type ConverterOpts, type TrainExample,
} from './index';

export interface DemoBusinessSeed {
  customers: { customer_id: string; country?: string; orders: number; lines: number; revenue: number }[];
  products: { stock_code: string; description?: string; qty_sold: number; returns: number; revenue: number; avg_price: number }[];
  stock: { stock_code: string; seed_qty: number; basis: 'net_qty_sold' }[];
  summary: {
    rows: number; invoices: number; cancelled_invoices: number; return_lines: number;
    anonymous_lines: number; customers: number; products: number; countries: number;
    revenue: number; date_from?: string; date_to?: string;
  };
}

export interface OnlineRetailResult {
  examples: TrainExample[];
  dropped: Record<string, number>;
  seed: DemoBusinessSeed;
  meta: { source_dataset: string; licence: string; external: true; converter: 'online-retail' };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function convertOnlineRetail(rows: any[], opts: ConverterOpts): OnlineRetailResult {
  const gate = assertLicence(opts);
  const cap = opts.limit ?? 100;
  const dropped: Record<string, number> = {};
  const drop = (r: string) => { dropped[r] = (dropped[r] ?? 0) + 1; };

  const customers = new Map<string, { country?: string; invoices: Set<string>; lines: number; revenue: number }>();
  const products = new Map<string, { description?: string; qty: number; returns: number; revenue: number; priceSum: number; priceN: number }>();
  const invoices = new Set<string>();
  const cancelled = new Set<string>();
  const countries = new Set<string>();
  let revenue = 0; let returnLines = 0; let anonymous = 0; let counted = 0;
  let dateFrom: string | undefined; let dateTo: string | undefined;

  for (const row of rows ?? []) {
    if (!isObj(row)) { drop('row_not_an_object'); continue; }
    const invoice = pickStr(row, ['Invoice', 'InvoiceNo', 'invoice']);
    const stockCode = pickStr(row, ['StockCode', 'stock_code']);
    const qty = Number(row.Quantity ?? row.quantity);
    const price = Number(row.Price ?? row.UnitPrice ?? row.price);
    if (!invoice || !stockCode) { drop('missing_invoice_or_stock_code'); continue; }
    if (!Number.isFinite(qty) || !Number.isFinite(price)) { drop('bad_quantity_or_price'); continue; }
    counted++;
    const date = pickStr(row, ['InvoiceDate', 'invoice_date']);
    if (date) {
      if (!dateFrom || date < dateFrom) dateFrom = date;
      if (!dateTo || date > dateTo) dateTo = date;
    }
    const country = pickStr(row, ['Country', 'country']);
    if (country) countries.add(country);
    const product = products.get(stockCode) ?? { qty: 0, returns: 0, revenue: 0, priceSum: 0, priceN: 0 };
    product.description = product.description ?? pickStr(row, ['Description', 'description']);
    products.set(stockCode, product);

    if (/^c/i.test(invoice)) { cancelled.add(invoice); continue; }
    invoices.add(invoice);
    if (qty < 0) { returnLines++; product.returns += -qty; continue; }
    const lineRevenue = qty * price;
    revenue += lineRevenue;
    product.qty += qty; product.revenue += lineRevenue;
    product.priceSum += price; product.priceN++;

    const customerId = pickStr(row, ['Customer ID', 'CustomerID', 'customer_id']);
    if (!customerId) { anonymous++; continue; }
    const customer = customers.get(customerId) ?? { invoices: new Set<string>(), lines: 0, revenue: 0 };
    customer.country = customer.country ?? country;
    customer.invoices.add(invoice); customer.lines++; customer.revenue += lineRevenue;
    customers.set(customerId, customer);
  }

  const topCustomers = [...customers.entries()]
    .map(([customer_id, c]) => ({
      customer_id, ...(c.country ? { country: c.country } : {}),
      orders: c.invoices.size, lines: c.lines, revenue: round2(c.revenue),
    }))
    .sort((a, b) => b.revenue - a.revenue).slice(0, cap);
  const topProducts = [...products.entries()]
    .map(([stock_code, p]) => ({
      stock_code, ...(p.description ? { description: p.description } : {}),
      qty_sold: p.qty, returns: p.returns, revenue: round2(p.revenue),
      avg_price: p.priceN ? round2(p.priceSum / p.priceN) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue).slice(0, cap);

  return {
    examples: [],
    dropped,
    seed: {
      customers: topCustomers,
      products: topProducts,
      stock: topProducts.map((p) => ({
        stock_code: p.stock_code,
        seed_qty: Math.max(0, p.qty_sold - p.returns),
        basis: 'net_qty_sold' as const,
      })),
      summary: {
        rows: counted, invoices: invoices.size, cancelled_invoices: cancelled.size,
        return_lines: returnLines, anonymous_lines: anonymous,
        customers: customers.size, products: products.size, countries: countries.size,
        revenue: round2(revenue),
        ...(dateFrom ? { date_from: dateFrom } : {}),
        ...(dateTo ? { date_to: dateTo } : {}),
      },
    },
    meta: { source_dataset: gate.source, licence: gate.licence, external: true, converter: 'online-retail' },
  };
}

export const ONLINE_RETAIL_SMOKE_FIXTURES: any[] = [
  { Invoice: '581587', StockCode: '85123A', Description: 'WHITE HANGING HEART', Quantity: 6, InvoiceDate: '2010-12-01 08:26', Price: 2.55, 'Customer ID': '17850', Country: 'United Kingdom' },
  { Invoice: '581587', StockCode: '71053', Description: 'WHITE METAL LANTERN', Quantity: 6, InvoiceDate: '2010-12-01 08:26', Price: 3.39, 'Customer ID': '17850', Country: 'United Kingdom' },
  { Invoice: 'C581588', StockCode: '85123A', Description: 'WHITE HANGING HEART', Quantity: -6, InvoiceDate: '2010-12-01 09:00', Price: 2.55, 'Customer ID': '17850', Country: 'United Kingdom' },
  { Invoice: '581589', StockCode: '85123A', Description: 'WHITE HANGING HEART', Quantity: 2, InvoiceDate: '2010-12-02 10:00', Price: 2.55, Country: 'France' },
];

if (isMain(import.meta.url)) {
  const r = convertOnlineRetail(ONLINE_RETAIL_SMOKE_FIXTURES, {
    licence: 'SMOKE-TEST-ONLY (not a licence verdict)', source: 'smoke/online-retail',
  });
  console.log(`online-retail: fixtures=${ONLINE_RETAIL_SMOKE_FIXTURES.length} examples=${r.examples.length} dropped=${JSON.stringify(r.dropped)}`);
  console.log(`  seed summary: ${JSON.stringify(r.seed.summary)}`);
  console.log(`  top customer: ${JSON.stringify(r.seed.customers[0])} top product: ${JSON.stringify(r.seed.products[0])}`);
  try {
    convertOnlineRetail([], { licence: '', source: 'x' });
    console.log('  LICENCE GATE FAILED'); process.exitCode = 1;
  } catch { console.log('  licence gate: empty licence throws OK'); }
}

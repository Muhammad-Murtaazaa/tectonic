// PK SME chart-of-accounts templates (docs/04 §2 settings.chart_template).
// Every template includes the CONTRACTS standard codes/subtypes so posting
// engines can resolve accounts by subtype: 1110 cash, 1120 bank, 1130 ar,
// 1140 inventory, 1150 input sales tax, 2110 ap, 2120 grni, 2130
// tax_payable, 3110 owner capital, 4110 sales, 5110 cogs, 5120 inventory
// adjustment, 6110 rent, 6120 salaries, 6130 utilities, 6140 transport,
// 6150 other expenses. Codes are strings; parentCode points at a group row
// (isPostable=false). Amounts never live here — this is structure only.

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

export interface ChartAccount {
  code: string;
  name: string;
  type: AccountType;
  subtype?: string;
  parentCode?: string;
  isPostable: boolean;
}

export type ChartTemplateKey = 'pk_sme_trading' | 'pk_sme_retail' | 'pk_sme_manufacturing';

export interface ChartTemplate {
  key: ChartTemplateKey;
  name: string;
  description: string;
  accounts: ChartAccount[];
}

// [code, name, type, subtype?, parentCode?] — parent rows are non-postable.
type Row = [string, string, AccountType, (string | undefined)?, (string | undefined)?];
const GROUPS = new Set(['1000', '1100', '1200', '2000', '2100', '2200', '3000', '4000', '5000', '6000', '6100', '6200']);
const rows = (list: Row[]): ChartAccount[] =>
  list.map(([code, name, type, subtype, parentCode]) => ({
    code, name, type,
    ...(subtype ? { subtype } : {}),
    ...(parentCode ? { parentCode } : {}),
    isPostable: !GROUPS.has(code),
  }));

const BASE: Row[] = [
  ['1000', 'Assets', 'asset'],
  ['1100', 'Current assets', 'asset', undefined, '1000'],
  ['1110', 'Cash in hand', 'asset', 'cash', '1100'],
  ['1120', 'Bank', 'asset', 'bank', '1100'],
  ['1130', 'Accounts receivable', 'asset', 'ar', '1100'],
  ['1140', 'Inventory', 'asset', 'inventory', '1100'],
  ['1150', 'Input sales tax', 'asset', 'input_tax', '1100'],
  ['1160', 'Advances to suppliers', 'asset', 'supplier_advance', '1100'],
  ['1170', 'Advances to employees', 'asset', 'employee_advance', '1100'],
  ['1190', 'Withholding tax receivable', 'asset', 'wht_receivable', '1100'],
  ['1200', 'Fixed assets', 'asset', undefined, '1000'],
  ['1210', 'Plant and machinery', 'asset', 'fixed_asset', '1200'],
  ['1220', 'Furniture and fixtures', 'asset', 'fixed_asset', '1200'],
  ['1230', 'Vehicles', 'asset', 'fixed_asset', '1200'],
  ['1250', 'Accumulated depreciation', 'asset', 'accumulated_depreciation', '1200'],
  ['2000', 'Liabilities', 'liability'],
  ['2100', 'Current liabilities', 'liability', undefined, '2000'],
  ['2110', 'Accounts payable', 'liability', 'ap', '2100'],
  ['2120', 'Goods received not invoiced', 'liability', 'grni', '2100'],
  ['2130', 'Sales tax payable', 'liability', 'tax_payable', '2100'],
  ['2140', 'Salaries payable', 'liability', 'salaries_payable', '2100'],
  ['2150', 'Customer advances', 'liability', 'customer_advance', '2100'],
  ['2160', 'Withholding tax payable', 'liability', 'wht_payable', '2100'],
  ['2200', 'Long-term liabilities', 'liability', undefined, '2000'],
  ['2210', 'Bank loans', 'liability', 'loan', '2200'],
  ['2220', 'Director / owner loans', 'liability', 'owner_loan', '2200'],
  ['3000', 'Equity', 'equity'],
  ['3110', 'Owner capital', 'equity', 'capital', '3000'],
  ['3120', 'Retained earnings', 'equity', 'retained_earnings', '3000'],
  ['3130', 'Owner drawings', 'equity', 'drawings', '3000'],
  ['4000', 'Income', 'income'],
  ['4110', 'Sales revenue', 'income', 'sales', '4000'],
  ['4120', 'Sales returns and allowances', 'income', 'sales_returns', '4000'],
  ['4130', 'Other income', 'income', 'other_income', '4000'],
  ['5000', 'Cost of goods sold', 'expense'],
  ['5110', 'Cost of goods sold', 'expense', 'cogs', '5000'],
  ['5120', 'Inventory adjustment', 'expense', 'inventory_adjustment', '5000'],
  ['5130', 'Freight and cartage inward', 'expense', 'freight_in', '5000'],
  ['6000', 'Operating expenses', 'expense'],
  ['6100', 'Administrative expenses', 'expense', undefined, '6000'],
  ['6110', 'Rent', 'expense', 'rent', '6100'],
  ['6120', 'Salaries and wages', 'expense', 'salaries', '6100'],
  ['6130', 'Utilities', 'expense', 'utilities', '6100'],
  ['6140', 'Transport and fuel', 'expense', 'transport', '6100'],
  ['6150', 'Other expenses', 'expense', 'other_expense', '6100'],
  ['6160', 'Depreciation', 'expense', 'depreciation', '6100'],
  ['6170', 'Repairs and maintenance', 'expense', 'repairs', '6100'],
  ['6180', 'Telephone and internet', 'expense', 'communication', '6100'],
  ['6200', 'Selling and finance expenses', 'expense', undefined, '6000'],
  ['6210', 'Marketing and advertising', 'expense', 'marketing', '6200'],
  ['6220', 'Delivery and cartage outward', 'expense', 'freight_out', '6200'],
  ['6230', 'Discount allowed', 'expense', 'discount_allowed', '6200'],
  ['6240', 'Bank charges', 'expense', 'bank_charges', '6200'],
  ['6250', 'Interest expense', 'expense', 'interest', '6200'],
];

const TRADING_EXTRA: Row[] = [
  ['1145', 'Goods in transit', 'asset', 'goods_in_transit', '1100'],
  ['4150', 'Commission income', 'income', 'commission_income', '4000'],
  ['5140', 'Purchases', 'expense', 'purchases', '5000'],
  ['5150', 'Purchase returns', 'expense', 'purchase_returns', '5000'],
  ['6270', 'Brokerage and commission', 'expense', 'commission_expense', '6200'],
  ['6280', 'Warehouse rent', 'expense', 'warehouse_rent', '6200'],
  ['6290', 'Loading and unloading', 'expense', 'loading', '6200'],
];

const RETAIL_EXTRA: Row[] = [
  ['1115', 'Cash at counter', 'asset', 'cash_counter', '1100'],
  ['1125', 'Card / mobile wallet receivable', 'asset', 'card_receivable', '1100'],
  ['1145', 'Packing material stock', 'asset', 'packing_stock', '1100'],
  ['4150', 'POS sales', 'income', 'pos_sales', '4000'],
  ['4160', 'Delivery charges income', 'income', 'delivery_income', '4000'],
  ['5140', 'Shrinkage and wastage', 'expense', 'shrinkage', '5000'],
  ['6270', 'Card processing fees', 'expense', 'card_fees', '6200'],
  ['6280', 'Shop supplies', 'expense', 'shop_supplies', '6200'],
  ['6290', 'Cash short / over', 'expense', 'cash_variance', '6200'],
];

const MANUFACTURING_EXTRA: Row[] = [
  ['1141', 'Raw material inventory', 'asset', 'raw_material', '1100'],
  ['1142', 'Work in progress', 'asset', 'wip', '1100'],
  ['1143', 'Finished goods inventory', 'asset', 'finished_goods', '1100'],
  ['1144', 'Stores and spares', 'asset', 'stores_spares', '1100'],
  ['1260', 'Factory building', 'asset', 'fixed_asset', '1200'],
  ['5140', 'Raw material consumed', 'expense', 'raw_material_consumed', '5000'],
  ['5150', 'Direct labour', 'expense', 'direct_labour', '5000'],
  ['5160', 'Factory overheads', 'expense', 'factory_overheads', '5000'],
  ['5170', 'Power and fuel (factory)', 'expense', 'factory_power', '5000'],
  ['5180', 'Scrap and wastage', 'expense', 'scrap', '5000'],
  ['6270', 'Subcontracting / job work', 'expense', 'subcontracting', '6200'],
  ['6280', 'Quality testing', 'expense', 'quality', '6200'],
];

const byCode = (a: ChartAccount, b: ChartAccount) => a.code.localeCompare(b.code);
const template = (key: ChartTemplateKey, name: string, description: string, extra: Row[]): ChartTemplate => ({
  key, name, description,
  accounts: [...rows(BASE), ...rows(extra)].sort(byCode),
});

export const CHART_TEMPLATES: Record<ChartTemplateKey, ChartTemplate> = {
  pk_sme_trading: template('pk_sme_trading', 'PK SME — Trading',
    'Wholesale and distribution: purchases, goods in transit, brokerage and warehouse costs.', TRADING_EXTRA),
  pk_sme_retail: template('pk_sme_retail', 'PK SME — Retail / POS',
    'Walk-in retail: counter cash, card receivables, POS sales, shrinkage and cash variance.', RETAIL_EXTRA),
  pk_sme_manufacturing: template('pk_sme_manufacturing', 'PK SME — Manufacturing',
    'Production: raw material, WIP and finished goods, direct labour, factory overheads and scrap.', MANUFACTURING_EXTRA),
};

export const CHART_TEMPLATE_KEYS = Object.keys(CHART_TEMPLATES) as ChartTemplateKey[];

export function getChart(key: string): ChartTemplate | undefined {
  return (CHART_TEMPLATES as Record<string, ChartTemplate>)[key];
}

/** Standard CONTRACTS codes every template must carry (code -> subtype). */
export const STANDARD_ACCOUNT_CODES: Record<string, string | undefined> = {
  '1110': 'cash', '1120': 'bank', '1130': 'ar', '1140': 'inventory',
  '1150': 'input_tax', '2110': 'ap', '2120': 'grni', '2130': 'tax_payable',
  '3110': 'capital', '4110': 'sales', '5110': 'cogs',
  '5120': 'inventory_adjustment', '6110': 'rent', '6120': 'salaries',
  '6130': 'utilities', '6140': 'transport', '6150': 'other_expense',
};

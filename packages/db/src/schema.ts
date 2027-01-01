// Drizzle-style table definitions for Tectonic (docs/03-data-model.md).
// Plain TypeScript metadata mirroring migrations/0001_init.sql + 0002_rls.sql;
// no ORM dependency. The embedded JSON store (packages/core) is the runtime
// store today; this schema is the PostgreSQL contract for the db milestone.

export interface ColumnDef {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey?: boolean;
  references?: string;
}
export interface TableDef {
  name: string;
  tenantScoped: boolean;
  columns: ColumnDef[];
}
const col = (name: string, type: string, nullable = true, extra: Partial<ColumnDef> = {}): ColumnDef =>
  ({ name, type, nullable, ...extra });
const uuid = (name: string, nullable = true, references?: string) =>
  col(name, 'uuid', nullable, references ? { references } : {});
const text = (name: string, nullable = true) => col(name, 'text', nullable);
const money = (name: string, nullable = false) => col(name, 'numeric(18,2)', nullable);
const qtyCol = (name: string, nullable = false) => col(name, 'numeric(18,4)', nullable);
const rate = (name: string, nullable = false) => col(name, 'numeric(9,6)', nullable);
const integer = (name: string, nullable = true) => col(name, 'integer', nullable);
const bigint = (name: string, nullable = true) => col(name, 'bigint', nullable);
const boolean = (name: string, nullable = false) => col(name, 'boolean', nullable);
const jsonb = (name: string, nullable = true) => col(name, 'jsonb', nullable);
const timestamptz = (name: string, nullable = true) => col(name, 'timestamptz', nullable);
const date = (name: string, nullable = true) => col(name, 'date', nullable);
const currency = (name: string) => col(name, 'char(3)', false);
const table = (name: string, tenantScoped: boolean, columns: ColumnDef[]): TableDef =>
  ({ name, tenantScoped, columns });

/** Columns every tenant-scoped business table carries (docs/03 preamble). */
export const tenantColumns: ColumnDef[] = [
  col('id', 'uuid', false, { primaryKey: true }),
  uuid('tenant_id', false, 'tenants.id'),
];
export const auditColumns: ColumnDef[] = [
  timestamptz('created_at', false),
  timestamptz('updated_at', false),
  uuid('created_by'),
  jsonb('custom', false),
];
const platformColumns: ColumnDef[] = [col('id', 'uuid', false, { primaryKey: true })];
const platformTail: ColumnDef[] = [timestamptz('created_at', false), timestamptz('updated_at', false)];

export const tenants = table('tenants', false, [...platformColumns, text('name', false), text('slug', false), text('business_type'), text('country', false), currency('base_currency'), currency('currency'), integer('fiscal_year_start_month', false), text('timezone', false), text('plan', false), text('status', false), uuid('logo_file_id'), text('db_url'), jsonb('settings', false), jsonb('installed_modules', false), ...platformTail]);
export const users = table('users', false, [...platformColumns, text('email', false), text('name', false), text('locale', false), uuid('avatar_file_id'), text('password_hash'), text('status', false), ...platformTail]);
export const sessions = table('sessions', false, [...platformColumns, uuid('user_id', false, 'users.id'), text('token_hash', false), timestamptz('expires_at', false), ...platformTail]);
export const verificationTokens = table('verification_tokens', false, [...platformColumns, text('identifier', false), text('token', false), timestamptz('expires_at', false), ...platformTail]);
export const otps = table('otps', false, [...platformColumns, text('email', false), text('code_hash', false), text('purpose', false), timestamptz('expires_at', false), timestamptz('consumed_at'), integer('attempts', false), ...platformTail]);
export const waitlist = table('waitlist', false, [...platformColumns, text('email', false), text('name'), text('business_type'), text('locale', false), text('status', false), text('source'), ...platformTail]);
export const planLimits = table('plan_limits', false, [...platformColumns, text('plan', false), integer('max_modules'), integer('max_users'), integer('agent_actions_month'), bigint('storage_bytes'), ...platformTail]);
export const roles = table('roles', true, [...tenantColumns, text('key', false), text('name', false), boolean('is_system'), jsonb('permissions', false), ...auditColumns]);
export const locations = table('locations', true, [...tenantColumns, text('name', false), text('kind', false), text('address'), text('city'), boolean('is_default'), ...auditColumns]);
export const memberships = table('memberships', true, [...tenantColumns, uuid('user_id', false, 'users.id'), uuid('role_id', true, 'roles.id'), text('role_key'), text('status', false), col('location_ids', 'uuid[]', false), ...auditColumns]);
export const usageCounters = table('usage_counters', true, [...tenantColumns, text('month', false), integer('agent_actions', false), bigint('storage_bytes', false), ...auditColumns]);
export const businessProfiles = table('business_profiles', true, [...tenantColumns, integer('version', false), jsonb('profile', false), uuid('source_conversation_id', true, 'conversations.id'), ...auditColumns]);
export const moduleInstalls = table('module_installs', true, [...tenantColumns, text('module_key', false), text('status', false), integer('installed_version', false), jsonb('settings', false), ...auditColumns]);
export const moduleSpecs = table('module_specs', true, [...tenantColumns, text('module_key', false), integer('version', false), jsonb('spec', false), jsonb('patch'), integer('parent_version'), text('author_type', false), uuid('author_id'), uuid('approved_by'), timestamptz('approved_at'), jsonb('checks'), text('note'), ...auditColumns]);
export const changeRequests = table('change_requests', true, [...tenantColumns, text('module_key', false), text('request_text', false), text('status', false), jsonb('patch'), jsonb('checks'), integer('attempts', false), text('question'), jsonb('diff_summary'), uuid('conversation_id', true, 'conversations.id'), ...auditColumns]);
export const conversations = table('conversations', true, [...tenantColumns, text('agent', false), uuid('user_id', true, 'users.id'), text('title'), text('status', false), ...auditColumns]);
export const messages = table('messages', true, [...tenantColumns, uuid('conversation_id', false, 'conversations.id'), text('role', false), text('content', false), jsonb('tool_calls'), jsonb('cited'), ...auditColumns]);
export const aiCalls = table('ai_calls', true, [...tenantColumns, text('agent'), text('model'), integer('ms'), integer('tokens_in'), integer('tokens_out'), text('outcome'), jsonb('request'), jsonb('response'), uuid('conversation_id', true, 'conversations.id'), ...auditColumns]);
export const auditLog = table('audit_log', true, [...tenantColumns, timestamptz('at', false), text('actor_type', false), uuid('actor_id'), text('actor_name'), uuid('approved_by'), text('action', false), text('entity', false), uuid('entity_id'), jsonb('before'), jsonb('after'), text('request_id'), ...auditColumns]);
export const files = table('files', true, [...tenantColumns, text('key', false), text('name', false), text('mime'), bigint('bytes', false), text('sha256'), ...auditColumns]);
export const docSequences = table('doc_sequences', true, [...tenantColumns, text('prefix', false), integer('year', false), integer('next', false), ...auditColumns]);
export const customRecords = table('custom_records', true, [...tenantColumns, text('entity_key', false), jsonb('data', false), text('status', false), ...auditColumns]);
export const notifications = table('notifications', true, [...tenantColumns, uuid('user_id', true, 'users.id'), text('kind', false), jsonb('payload', false), timestamptz('read_at'), ...auditColumns]);
export const scheduledReports = table('scheduled_reports', true, [...tenantColumns, text('report_key', false), jsonb('params', false), text('cron'), col('recipients', 'text[]', false), timestamptz('last_run_at'), text('status', false), ...auditColumns]);
export const actionCards = table('action_cards', true, [...tenantColumns, text('kind', false), text('title'), jsonb('payload', false), text('status', false), uuid('conversation_id', true, 'conversations.id'), uuid('decided_by'), timestamptz('decided_at'), ...auditColumns]);
export const imports = table('imports', true, [...tenantColumns, text('entity_key'), uuid('file_id', true, 'files.id'), text('status', false), integer('row_count', false), integer('error_count', false), jsonb('errors'), jsonb('mapping'), ...auditColumns]);
export const accounts = table('accounts', true, [...tenantColumns, text('code', false), text('name', false), text('type', false), text('subtype'), uuid('parent_id', true, 'accounts.id'), text('parent_code'), currency('currency'), boolean('is_postable'), boolean('is_active'), ...auditColumns]);
export const fiscalPeriods = table('fiscal_periods', true, [...tenantColumns, integer('year', false), integer('period', false), date('starts_on', false), date('ends_on', false), text('status', false), ...auditColumns]);
export const journalEntries = table('journal_entries', true, [...tenantColumns, text('number', false), text('journal', false), date('date', false), uuid('period_id', true, 'fiscal_periods.id'), text('memo'), text('status', false), text('source_type'), uuid('source_id'), uuid('reversed_by_id', true, 'journal_entries.id'), timestamptz('posted_at'), uuid('posted_by'), ...auditColumns]);
export const journalLines = table('journal_lines', true, [...tenantColumns, uuid('entry_id', false, 'journal_entries.id'), integer('line_no', false), uuid('account_id', false, 'accounts.id'), money('debit'), money('credit'), currency('currency'), rate('fx_rate'), money('amount_base', true), text('description'), text('partner_type'), uuid('partner_id'), uuid('location_id', true, 'locations.id'), ...auditColumns]);
export const recurringEntries = table('recurring_entries', true, [...tenantColumns, text('name'), jsonb('template', false), text('cron'), timestamptz('next_run'), text('status', false), ...auditColumns]);
export const bankAccounts = table('bank_accounts', true, [...tenantColumns, uuid('account_id', true, 'accounts.id'), text('bank_name'), text('account_title'), text('account_number'), text('iban'), currency('currency'), boolean('is_active'), ...auditColumns]);
export const bankStatements = table('bank_statements', true, [...tenantColumns, uuid('bank_account_id', false, 'bank_accounts.id'), date('starts_on'), date('ends_on'), money('opening_balance'), money('closing_balance'), text('status', false), ...auditColumns]);
export const bankLines = table('bank_lines', true, [...tenantColumns, uuid('statement_id', false, 'bank_statements.id'), date('date', false), text('description'), money('amount'), uuid('matched_journal_line_id', true, 'journal_lines.id'), text('status', false), ...auditColumns]);
export const closeTasks = table('close_tasks', true, [...tenantColumns, uuid('period_id', true, 'fiscal_periods.id'), text('key'), text('title', false), uuid('owner_id'), text('status', false), date('due_on'), ...auditColumns]);
export const priceLists = table('price_lists', true, [...tenantColumns, text('name', false), currency('currency'), boolean('is_default'), ...auditColumns]);
export const customers = table('customers', true, [...tenantColumns, text('code'), text('name', false), text('phone'), text('email'), text('ntn'), text('address'), text('city'), money('credit_limit'), integer('payment_terms_days', false), uuid('price_list_id', true, 'price_lists.id'), text('status', false), ...auditColumns]);
export const contacts = table('contacts', true, [...tenantColumns, uuid('customer_id', true, 'customers.id'), uuid('supplier_id', true, 'suppliers.id'), text('name', false), text('phone'), text('email'), text('role'), boolean('is_primary'), ...auditColumns]);
export const pipelineStages = table('pipeline_stages', true, [...tenantColumns, text('name', false), integer('sort_order', false), rate('probability', true), ...auditColumns]);
export const deals = table('deals', true, [...tenantColumns, text('title', false), uuid('customer_id', true, 'customers.id'), text('stage', false), uuid('stage_id', true, 'pipeline_stages.id'), money('value'), rate('probability', true), uuid('owner_id'), date('expected_close'), text('status', false), ...auditColumns]);
export const quotes = table('quotes', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), text('status', false), date('issue_date'), date('valid_until'), money('subtotal'), money('tax'), money('total'), ...auditColumns]);
export const products = table('products', true, [...tenantColumns, text('sku', false), text('name', false), text('kind', false), text('category'), uuid('category_id'), text('base_uom', false), text('barcode'), text('cost_method', false), boolean('track_lots'), qtyCol('reorder_point'), qtyCol('reorder_qty'), money('sale_price'), money('cost'), rate('tax_rate'), uuid('image_file_id'), text('status', false), jsonb('uom_conversions', false), ...auditColumns]);
export const quoteLines = table('quote_lines', true, [...tenantColumns, uuid('quote_id', false, 'quotes.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), text('uom'), money('price'), rate('discount_pct'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const salesOrders = table('sales_orders', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), uuid('quote_id', true, 'quotes.id'), text('status', false), date('order_date'), money('subtotal'), money('tax'), money('total'), ...auditColumns]);
export const soLines = table('so_lines', true, [...tenantColumns, uuid('sales_order_id', false, 'sales_orders.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), text('uom'), money('price'), rate('discount_pct'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const deliveries = table('deliveries', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), uuid('sales_order_id', true, 'sales_orders.id'), text('status', false), date('delivery_date'), ...auditColumns]);
export const deliveryLines = table('delivery_lines', true, [...tenantColumns, uuid('delivery_id', false, 'deliveries.id'), uuid('product_id', true, 'products.id'), uuid('so_line_id', true, 'so_lines.id'), qtyCol('qty'), text('uom'), ...auditColumns]);
export const invoices = table('invoices', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), uuid('sales_order_id', true, 'sales_orders.id'), text('status', false), date('issue_date'), date('due_date'), money('subtotal'), money('tax'), money('total'), money('paid'), text('fbr_invoice_no'), currency('currency'), ...auditColumns]);
export const invoiceLines = table('invoice_lines', true, [...tenantColumns, uuid('invoice_id', false, 'invoices.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), text('uom'), money('price'), rate('discount_pct'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const paymentsIn = table('payments_in', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), uuid('invoice_id', true, 'invoices.id'), date('date'), text('method', false), money('amount'), text('ref'), text('status', false), ...auditColumns]);
export const paymentAllocations = table('payment_allocations', true, [...tenantColumns, uuid('payment_id', false, 'payments_in.id'), uuid('invoice_id', false, 'invoices.id'), money('amount'), ...auditColumns]);
export const creditNotes = table('credit_notes', true, [...tenantColumns, text('number', false), uuid('customer_id', true, 'customers.id'), uuid('invoice_id', true, 'invoices.id'), text('status', false), date('issue_date'), money('subtotal'), money('tax'), money('total'), text('reason'), ...auditColumns]);
export const productVariants = table('product_variants', true, [...tenantColumns, uuid('product_id', false, 'products.id'), text('sku'), text('name'), jsonb('attributes', false), text('barcode'), money('sale_price', true), text('status', false), ...auditColumns]);
export const uoms = table('uoms', true, [...tenantColumns, text('code', false), text('name', false), text('symbol'), ...auditColumns]);
export const uomConversions = table('uom_conversions', true, [...tenantColumns, uuid('product_id', true, 'products.id'), text('from_uom', false), text('to_uom', false), qtyCol('factor'), ...auditColumns]);
export const warehouses = table('warehouses', true, [...tenantColumns, text('name', false), text('code'), uuid('location_id', true, 'locations.id'), boolean('is_default'), text('status', false), ...auditColumns]);
export const bins = table('bins', true, [...tenantColumns, uuid('warehouse_id', false, 'warehouses.id'), text('code', false), text('name'), ...auditColumns]);
export const lots = table('lots', true, [...tenantColumns, uuid('product_id', false, 'products.id'), text('code', false), date('expiry'), date('received_on'), ...auditColumns]);
export const stockMoves = table('stock_moves', true, [...tenantColumns, text('number'), uuid('product_id', false, 'products.id'), uuid('warehouse_id', true, 'warehouses.id'), uuid('from_bin_id', true, 'bins.id'), uuid('to_bin_id', true, 'bins.id'), uuid('lot_id', true, 'lots.id'), qtyCol('qty_base'), money('unit_cost'), text('source_type'), uuid('source_id'), text('status', false), date('date'), ...auditColumns]);
export const stockLevels = table('stock_levels', true, [...tenantColumns, uuid('product_id', false, 'products.id'), uuid('warehouse_id', true, 'warehouses.id'), uuid('bin_id', true, 'bins.id'), uuid('lot_id', true, 'lots.id'), qtyCol('qty'), money('avg_cost'), ...auditColumns]);
export const stockCounts = table('stock_counts', true, [...tenantColumns, text('number', false), uuid('warehouse_id', true, 'warehouses.id'), text('status', false), date('count_date'), ...auditColumns]);
export const countLines = table('count_lines', true, [...tenantColumns, uuid('count_id', false, 'stock_counts.id'), uuid('product_id', false, 'products.id'), uuid('bin_id', true, 'bins.id'), qtyCol('expected'), qtyCol('counted', true), qtyCol('variance', true), ...auditColumns]);
export const transfers = table('transfers', true, [...tenantColumns, text('number', false), uuid('from_warehouse_id', true, 'warehouses.id'), uuid('to_warehouse_id', true, 'warehouses.id'), text('status', false), date('transfer_date'), jsonb('lines', false), ...auditColumns]);
export const suppliers = table('suppliers', true, [...tenantColumns, text('code'), text('name', false), text('ntn'), text('phone'), text('email'), text('address'), text('city'), integer('payment_terms_days', false), currency('currency'), text('status', false), ...auditColumns]);
export const requisitions = table('requisitions', true, [...tenantColumns, text('number', false), text('status', false), date('request_date'), date('needed_by'), jsonb('lines', false), money('total'), ...auditColumns]);
export const rfqs = table('rfqs', true, [...tenantColumns, text('number', false), text('status', false), date('issue_date'), jsonb('lines', false), ...auditColumns]);
export const rfqQuotes = table('rfq_quotes', true, [...tenantColumns, uuid('rfq_id', false, 'rfqs.id'), uuid('supplier_id', true, 'suppliers.id'), jsonb('lines', false), integer('lead_days'), money('total'), text('status', false), ...auditColumns]);
export const purchaseOrders = table('purchase_orders', true, [...tenantColumns, text('number', false), uuid('supplier_id', true, 'suppliers.id'), text('status', false), date('order_date'), date('expected_date'), money('subtotal'), money('tax'), money('total'), money('approval_threshold', true), ...auditColumns]);
export const poLines = table('po_lines', true, [...tenantColumns, uuid('purchase_order_id', false, 'purchase_orders.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), qtyCol('received_qty'), text('uom'), money('price'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const goodsReceipts = table('goods_receipts', true, [...tenantColumns, text('number', false), uuid('purchase_order_id', true, 'purchase_orders.id'), uuid('supplier_id', true, 'suppliers.id'), uuid('warehouse_id', true, 'warehouses.id'), text('status', false), date('receipt_date'), ...auditColumns]);
export const grnLines = table('grn_lines', true, [...tenantColumns, uuid('goods_receipt_id', false, 'goods_receipts.id'), uuid('po_line_id', true, 'po_lines.id'), uuid('product_id', true, 'products.id'), qtyCol('qty'), uuid('lot_id', true, 'lots.id'), text('lot_code'), money('unit_cost'), ...auditColumns]);
export const supplierBills = table('supplier_bills', true, [...tenantColumns, text('number', false), uuid('supplier_id', true, 'suppliers.id'), uuid('purchase_order_id', true, 'purchase_orders.id'), uuid('goods_receipt_id', true, 'goods_receipts.id'), text('status', false), text('match_status', false), date('issue_date'), date('due_date'), money('subtotal'), money('tax'), money('total'), money('paid'), ...auditColumns]);
export const billLines = table('bill_lines', true, [...tenantColumns, uuid('bill_id', false, 'supplier_bills.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), money('price'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const paymentsOut = table('payments_out', true, [...tenantColumns, text('number', false), uuid('supplier_id', true, 'suppliers.id'), uuid('bill_id', true, 'supplier_bills.id'), date('date'), text('method', false), money('amount'), text('ref'), text('status', false), ...auditColumns]);
export const registers = table('registers', true, [...tenantColumns, uuid('location_id', true, 'locations.id'), uuid('warehouse_id', true, 'warehouses.id'), text('name', false), text('status', false), ...auditColumns]);
export const shifts = table('shifts', true, [...tenantColumns, uuid('register_id', false, 'registers.id'), uuid('opened_by'), timestamptz('opened_at'), timestamptz('closed_at'), money('opening_float'), money('counted_cash', true), money('expected_cash', true), money('variance', true), text('status', false), ...auditColumns]);
export const posOrders = table('pos_orders', true, [...tenantColumns, text('number', false), uuid('shift_id', true, 'shifts.id'), uuid('register_id', true, 'registers.id'), uuid('customer_id', true, 'customers.id'), text('status', false), timestamptz('order_date'), money('subtotal'), money('tax'), money('discount'), money('total'), uuid('client_uuid'), ...auditColumns]);
export const posOrderLines = table('pos_order_lines', true, [...tenantColumns, uuid('pos_order_id', false, 'pos_orders.id'), uuid('product_id', true, 'products.id'), text('description'), qtyCol('qty'), money('price'), rate('discount_pct'), rate('tax_rate'), money('line_total'), ...auditColumns]);
export const posPayments = table('pos_payments', true, [...tenantColumns, uuid('pos_order_id', false, 'pos_orders.id'), text('method', false), money('amount'), text('ref'), ...auditColumns]);
export const dayEndPostings = table('day_end_postings', true, [...tenantColumns, uuid('shift_id', false, 'shifts.id'), uuid('journal_entry_id', true, 'journal_entries.id'), date('posting_date'), money('total'), text('status', false), ...auditColumns]);
export const departments = table('departments', true, [...tenantColumns, text('name', false), uuid('manager_id'), text('status', false), ...auditColumns]);
export const employees = table('employees', true, [...tenantColumns, text('number'), text('name', false), uuid('department_id', true, 'departments.id'), text('designation'), text('phone'), text('email'), text('cnic'), date('joined_on'), money('salary'), text('status', false), ...auditColumns]);
export const attendance = table('attendance', true, [...tenantColumns, uuid('employee_id', false, 'employees.id'), date('date', false), timestamptz('clock_in'), timestamptz('clock_out'), text('status', false), ...auditColumns]);
export const leaveRequests = table('leave_requests', true, [...tenantColumns, uuid('employee_id', false, 'employees.id'), text('leave_type'), date('starts_on'), date('ends_on'), text('status', false), ...auditColumns]);
export const payrollRuns = table('payroll_runs', true, [...tenantColumns, text('period_label'), text('status', false), money('total'), date('run_date'), ...auditColumns]);
export const payslips = table('payslips', true, [...tenantColumns, uuid('payroll_run_id', true, 'payroll_runs.id'), uuid('employee_id', true, 'employees.id'), money('gross'), money('deductions'), money('net'), ...auditColumns]);
export const boms = table('boms', true, [...tenantColumns, text('number'), uuid('product_id', true, 'products.id'), integer('version', false), text('status', false), ...auditColumns]);
export const bomLines = table('bom_lines', true, [...tenantColumns, uuid('bom_id', false, 'boms.id'), uuid('product_id', true, 'products.id'), qtyCol('qty'), text('uom'), ...auditColumns]);
export const workOrders = table('work_orders', true, [...tenantColumns, text('number'), uuid('bom_id', true, 'boms.id'), uuid('product_id', true, 'products.id'), qtyCol('qty'), text('status', false), date('due_date'), ...auditColumns]);
export const operations = table('operations', true, [...tenantColumns, uuid('work_order_id', true, 'work_orders.id'), text('name', false), integer('sort_order', false), text('status', false), ...auditColumns]);
export const qualityChecks = table('quality_checks', true, [...tenantColumns, uuid('work_order_id', true, 'work_orders.id'), uuid('product_id', true, 'products.id'), text('result'), timestamptz('checked_at'), text('notes'), ...auditColumns]);
export const assets = table('assets', true, [...tenantColumns, text('number'), text('name', false), uuid('location_id', true, 'locations.id'), text('status', false), date('purchased_on'), money('cost'), ...auditColumns]);
export const maintenance = table('maintenance', true, [...tenantColumns, text('number'), uuid('asset_id', true, 'assets.id'), text('title'), text('status', false), date('due_date'), ...auditColumns]);
export const projects = table('projects', true, [...tenantColumns, text('name', false), uuid('customer_id', true, 'customers.id'), text('status', false), money('budget'), date('starts_on'), date('ends_on'), ...auditColumns]);
export const tasks = table('tasks', true, [...tenantColumns, uuid('project_id', true, 'projects.id'), text('title', false), text('status', false), uuid('assignee_id'), date('due_date'), ...auditColumns]);
export const timesheets = table('timesheets', true, [...tenantColumns, uuid('project_id', true, 'projects.id'), uuid('task_id', true, 'tasks.id'), uuid('employee_id', true, 'employees.id'), date('date'), qtyCol('hours'), text('status', false), ...auditColumns]);
export const projectInvoices = table('project_invoices', true, [...tenantColumns, uuid('project_id', true, 'projects.id'), uuid('invoice_id', true, 'invoices.id'), money('amount'), ...auditColumns]);
export const slaPolicies = table('sla_policies', true, [...tenantColumns, text('name', false), integer('response_hours'), integer('resolution_hours'), boolean('is_default'), ...auditColumns]);
export const tickets = table('tickets', true, [...tenantColumns, text('number'), uuid('customer_id', true, 'customers.id'), uuid('sla_policy_id', true, 'sla_policies.id'), text('title', false), text('status', false), text('priority', false), ...auditColumns]);
export const fieldVisits = table('field_visits', true, [...tenantColumns, uuid('ticket_id', true, 'tickets.id'), uuid('employee_id', true, 'employees.id'), timestamptz('scheduled_at'), text('status', false), text('notes'), ...auditColumns]);
export const kbArticles = table('kb_articles', true, [...tenantColumns, text('title', false), text('body'), text('status', false), text('category'), ...auditColumns]);

export const ALL_TABLES: TableDef[] = [tenants, users, sessions, verificationTokens, otps, waitlist, planLimits, roles, locations, memberships, usageCounters, businessProfiles, moduleInstalls, moduleSpecs, changeRequests, conversations, messages, aiCalls, auditLog, files, docSequences, customRecords, notifications, scheduledReports, actionCards, imports, accounts, fiscalPeriods, journalEntries, journalLines, recurringEntries, bankAccounts, bankStatements, bankLines, closeTasks, priceLists, customers, contacts, pipelineStages, deals, quotes, products, quoteLines, salesOrders, soLines, deliveries, deliveryLines, invoices, invoiceLines, paymentsIn, paymentAllocations, creditNotes, productVariants, uoms, uomConversions, warehouses, bins, lots, stockMoves, stockLevels, stockCounts, countLines, transfers, suppliers, requisitions, rfqs, rfqQuotes, purchaseOrders, poLines, goodsReceipts, grnLines, supplierBills, billLines, paymentsOut, registers, shifts, posOrders, posOrderLines, posPayments, dayEndPostings, departments, employees, attendance, leaveRequests, payrollRuns, payslips, boms, bomLines, workOrders, operations, qualityChecks, assets, maintenance, projects, tasks, timesheets, projectInvoices, slaPolicies, tickets, fieldVisits, kbArticles];
export const TABLES: Record<string, TableDef> = Object.fromEntries(ALL_TABLES.map((t) => [t.name, t]));
export const TENANT_TABLES: string[] = ALL_TABLES.filter((t) => t.tenantScoped).map((t) => t.name);
export const PLATFORM_TABLES: string[] = ALL_TABLES.filter((t) => !t.tenantScoped).map((t) => t.name);
export type TableName = 'tenants' | 'users' | 'sessions' | 'verification_tokens' | 'otps' | 'waitlist' | 'plan_limits' | 'roles' | 'locations' | 'memberships' | 'usage_counters' | 'business_profiles' | 'module_installs' | 'module_specs' | 'change_requests' | 'conversations' | 'messages' | 'ai_calls' | 'audit_log' | 'files' | 'doc_sequences' | 'custom_records' | 'notifications' | 'scheduled_reports' | 'action_cards' | 'imports' | 'accounts' | 'fiscal_periods' | 'journal_entries' | 'journal_lines' | 'recurring_entries' | 'bank_accounts' | 'bank_statements' | 'bank_lines' | 'close_tasks' | 'price_lists' | 'customers' | 'contacts' | 'pipeline_stages' | 'deals' | 'quotes' | 'products' | 'quote_lines' | 'sales_orders' | 'so_lines' | 'deliveries' | 'delivery_lines' | 'invoices' | 'invoice_lines' | 'payments_in' | 'payment_allocations' | 'credit_notes' | 'product_variants' | 'uoms' | 'uom_conversions' | 'warehouses' | 'bins' | 'lots' | 'stock_moves' | 'stock_levels' | 'stock_counts' | 'count_lines' | 'transfers' | 'suppliers' | 'requisitions' | 'rfqs' | 'rfq_quotes' | 'purchase_orders' | 'po_lines' | 'goods_receipts' | 'grn_lines' | 'supplier_bills' | 'bill_lines' | 'payments_out' | 'registers' | 'shifts' | 'pos_orders' | 'pos_order_lines' | 'pos_payments' | 'day_end_postings' | 'departments' | 'employees' | 'attendance' | 'leave_requests' | 'payroll_runs' | 'payslips' | 'boms' | 'bom_lines' | 'work_orders' | 'operations' | 'quality_checks' | 'assets' | 'maintenance' | 'projects' | 'tasks' | 'timesheets' | 'project_invoices' | 'sla_policies' | 'tickets' | 'field_visits' | 'kb_articles';

/** SQL that enables tenant RLS for one table (docs/03 section 8 helper). */
export function enableTenantRls(tableName: string): string[] {
  if (!TENANT_TABLES.includes(tableName)) throw new Error(`${tableName} is not a tenant-scoped table`);
  const setting = "nullif(current_setting('app.tenant_id', true), '')::uuid";
  return [
    `alter table ${tableName} enable row level security;`,
    `alter table ${tableName} force row level security;`,
    `create policy tenant_isolation on ${tableName} using (tenant_id = ${setting}) with check (tenant_id = ${setting});`,
  ];
}

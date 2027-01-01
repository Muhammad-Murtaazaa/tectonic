-- Tectonic 0001_init: PostgreSQL 16 schema (docs/03-data-model.md).
-- Money numeric(18,2), quantities numeric(18,4), rates numeric(9,6), currency char(3).
-- Every business table carries tenant_id; RLS policies live in 0002_rls.sql.
-- Posting pattern: insert journal_entries as draft, insert lines, then update to
-- posted. Triggers below enforce balance, open period and posted immutability.
create extension if not exists pgcrypto;

create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  business_type text,
  country text not null default 'PK',
  base_currency char(3) not null default 'PKR',
  currency char(3) not null default 'PKR',
  fiscal_year_start_month integer not null default 7 check (fiscal_year_start_month between 1 and 12),
  timezone text not null default 'Asia/Karachi',
  plan text not null default 'growth',
  status text not null default 'active',
  logo_file_id uuid,
  db_url text,
  settings jsonb not null default '{}'::jsonb,
  installed_modules jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  locale text not null default 'en' check (locale in ('en','ur')),
  avatar_file_id uuid,
  password_hash text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table verification_tokens (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  token text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  purpose text not null default 'sign_in',
  expires_at timestamptz not null,
  consumed_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  business_type text,
  locale text not null default 'en',
  status text not null default 'waiting',
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table plan_limits (
  id uuid primary key default gen_random_uuid(),
  plan text not null unique,
  max_modules integer,
  max_users integer,
  agent_actions_month integer,
  storage_bytes bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  key text not null,
  name text not null,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, key)
);
create index roles_tenant_idx on roles (tenant_id);

create table locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  kind text not null default 'store' check (kind in ('store','warehouse','factory','office')),
  address text,
  city text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index locations_tenant_idx on locations (tenant_id);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role_id uuid references roles(id),
  role_key text,
  status text not null default 'active' check (status in ('invited','active','removed')),
  location_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, user_id)
);
create index memberships_tenant_idx on memberships (tenant_id);

create table usage_counters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  month text not null,
  agent_actions integer not null default 0,
  storage_bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, month)
);
create index usage_counters_tenant_idx on usage_counters (tenant_id);

create table business_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  version integer not null default 1,
  profile jsonb not null default '{}'::jsonb,
  source_conversation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index business_profiles_tenant_idx on business_profiles (tenant_id);

create table module_installs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  module_key text not null,
  status text not null default 'active' check (status in ('active','disabled')),
  installed_version integer not null default 1,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, module_key)
);
create index module_installs_tenant_idx on module_installs (tenant_id);

create table module_specs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  module_key text not null,
  version integer not null check (version >= 1),
  spec jsonb not null,
  patch jsonb,
  parent_version integer,
  author_type text not null default 'system' check (author_type in ('system','user','agent')),
  author_id uuid,
  approved_by uuid,
  approved_at timestamptz,
  checks jsonb,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, module_key, version)
);
create index module_specs_tenant_idx on module_specs (tenant_id);

create table change_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  module_key text not null,
  request_text text not null,
  status text not null default 'drafting' check (status in ('drafting','proposed','failed','approved','applied','rejected','question')),
  patch jsonb,
  checks jsonb,
  attempts integer not null default 0,
  question text,
  diff_summary jsonb,
  conversation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index change_requests_tenant_idx on change_requests (tenant_id);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  agent text not null check (agent in ('onboarding','builder','assistant')),
  user_id uuid references users(id),
  title text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index conversations_tenant_idx on conversations (tenant_id);

create table messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','tool')),
  content text not null default '',
  tool_calls jsonb,
  cited jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index messages_tenant_idx on messages (tenant_id);

create table ai_calls (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  agent text,
  model text,
  ms integer,
  tokens_in integer,
  tokens_out integer,
  outcome text,
  request jsonb,
  response jsonb,
  conversation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index ai_calls_tenant_idx on ai_calls (tenant_id);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  at timestamptz not null default now(),
  actor_type text not null check (actor_type in ('user','agent','system')),
  actor_id uuid,
  actor_name text,
  approved_by uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  request_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index audit_log_tenant_idx on audit_log (tenant_id);

create table files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  key text not null,
  name text not null,
  mime text,
  bytes bigint not null default 0 check (bytes >= 0),
  sha256 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index files_tenant_idx on files (tenant_id);

create table doc_sequences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  prefix text not null,
  year integer not null,
  next integer not null default 1 check (next >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, prefix, year)
);
create index doc_sequences_tenant_idx on doc_sequences (tenant_id);

create table custom_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity_key text not null,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index custom_records_tenant_idx on custom_records (tenant_id);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid references users(id),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index notifications_tenant_idx on notifications (tenant_id);

create table scheduled_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  report_key text not null,
  params jsonb not null default '{}'::jsonb,
  cron text,
  recipients text[] not null default '{}',
  last_run_at timestamptz,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index scheduled_reports_tenant_idx on scheduled_reports (tenant_id);

create table action_cards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null,
  title text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  conversation_id uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index action_cards_tenant_idx on action_cards (tenant_id);

create table imports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entity_key text,
  file_id uuid,
  status text not null default 'pending',
  row_count integer not null default 0,
  error_count integer not null default 0,
  errors jsonb,
  mapping jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index imports_tenant_idx on imports (tenant_id);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  type text not null check (type in ('asset','liability','equity','income','expense')),
  subtype text,
  parent_id uuid references accounts(id),
  parent_code text,
  currency char(3) not null default 'PKR',
  is_postable boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, code)
);
create index accounts_tenant_idx on accounts (tenant_id);

create table fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  year integer not null,
  period integer not null check (period between 1 and 12),
  starts_on date not null,
  ends_on date not null,
  status text not null default 'open' check (status in ('open','closing','locked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, year, period),
  check (ends_on >= starts_on)
);
create index fiscal_periods_tenant_idx on fiscal_periods (tenant_id);

create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  journal text not null default 'GJ',
  date date not null,
  period_id uuid references fiscal_periods(id),
  memo text,
  status text not null default 'draft' check (status in ('draft','pending_approval','posted','reversed')),
  source_type text,
  source_id uuid,
  reversed_by_id uuid references journal_entries(id),
  posted_at timestamptz,
  posted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index journal_entries_tenant_idx on journal_entries (tenant_id);

create table journal_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entry_id uuid not null references journal_entries(id) on delete cascade,
  line_no integer not null default 1,
  account_id uuid not null references accounts(id),
  debit numeric(18,2) not null default 0 check (debit >= 0),
  credit numeric(18,2) not null default 0 check (credit >= 0),
  currency char(3) not null default 'PKR',
  fx_rate numeric(9,6) not null default 1 check (fx_rate > 0),
  amount_base numeric(18,2),
  description text,
  partner_type text,
  partner_id uuid,
  location_id uuid references locations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  check ((debit = 0) <> (credit = 0))
);
create index journal_lines_tenant_idx on journal_lines (tenant_id);

create table recurring_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text,
  template jsonb not null default '{}'::jsonb,
  cron text,
  next_run timestamptz,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index recurring_entries_tenant_idx on recurring_entries (tenant_id);

create table bank_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  account_id uuid references accounts(id),
  bank_name text,
  account_title text,
  account_number text,
  iban text,
  currency char(3) not null default 'PKR',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index bank_accounts_tenant_idx on bank_accounts (tenant_id);

create table bank_statements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  bank_account_id uuid not null references bank_accounts(id),
  starts_on date,
  ends_on date,
  opening_balance numeric(18,2) not null default 0,
  closing_balance numeric(18,2) not null default 0,
  status text not null default 'imported',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index bank_statements_tenant_idx on bank_statements (tenant_id);

create table bank_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  statement_id uuid not null references bank_statements(id) on delete cascade,
  date date not null,
  description text,
  amount numeric(18,2) not null,
  matched_journal_line_id uuid references journal_lines(id),
  status text not null default 'unmatched',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index bank_lines_tenant_idx on bank_lines (tenant_id);

create table close_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  period_id uuid references fiscal_periods(id),
  key text,
  title text not null,
  owner_id uuid,
  status text not null default 'open',
  due_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index close_tasks_tenant_idx on close_tasks (tenant_id);

create table price_lists (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  currency char(3) not null default 'PKR',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index price_lists_tenant_idx on price_lists (tenant_id);

create table customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text,
  name text not null,
  phone text,
  email text,
  ntn text,
  address text,
  city text,
  credit_limit numeric(18,2) not null default 0 check (credit_limit >= 0),
  payment_terms_days integer not null default 30 check (payment_terms_days >= 0),
  price_list_id uuid references price_lists(id),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index customers_tenant_idx on customers (tenant_id);

create table contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  customer_id uuid references customers(id) on delete cascade,
  supplier_id uuid,
  name text not null,
  phone text,
  email text,
  role text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index contacts_tenant_idx on contacts (tenant_id);

create table pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  probability numeric(9,6) check (probability is null or (probability >= 0 and probability <= 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index pipeline_stages_tenant_idx on pipeline_stages (tenant_id);

create table deals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  title text not null,
  customer_id uuid references customers(id),
  stage text not null default 'lead',
  stage_id uuid references pipeline_stages(id),
  value numeric(18,2) not null default 0 check (value >= 0),
  probability numeric(9,6),
  owner_id uuid,
  expected_close date,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index deals_tenant_idx on deals (tenant_id);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  issue_date date,
  valid_until date,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index quotes_tenant_idx on quotes (tenant_id);

create table products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  sku text not null,
  name text not null,
  kind text not null default 'stock' check (kind in ('stock','service','consumable')),
  category text,
  category_id uuid,
  base_uom text not null default 'pcs',
  barcode text,
  cost_method text not null default 'avg' check (cost_method in ('avg','fifo')),
  track_lots boolean not null default false,
  reorder_point numeric(18,4) not null default 0,
  reorder_qty numeric(18,4) not null default 0,
  sale_price numeric(18,2) not null default 0 check (sale_price >= 0),
  cost numeric(18,2) not null default 0 check (cost >= 0),
  tax_rate numeric(9,6) not null default 0 check (tax_rate >= 0),
  image_file_id uuid,
  status text not null default 'active',
  uom_conversions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, sku)
);
create index products_tenant_idx on products (tenant_id);

create table quote_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  quote_id uuid not null references quotes(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  uom text,
  price numeric(18,2) not null default 0,
  discount_pct numeric(9,6) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index quote_lines_tenant_idx on quote_lines (tenant_id);

create table sales_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  quote_id uuid references quotes(id),
  status text not null default 'draft' check (status in ('draft','confirmed','partially_delivered','delivered','invoiced','cancelled')),
  order_date date,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index sales_orders_tenant_idx on sales_orders (tenant_id);

create table so_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  sales_order_id uuid not null references sales_orders(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  uom text,
  price numeric(18,2) not null default 0,
  discount_pct numeric(9,6) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index so_lines_tenant_idx on so_lines (tenant_id);

create table deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  sales_order_id uuid references sales_orders(id),
  status text not null default 'draft' check (status in ('draft','picked','delivered','cancelled')),
  delivery_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index deliveries_tenant_idx on deliveries (tenant_id);

create table delivery_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  delivery_id uuid not null references deliveries(id) on delete cascade,
  product_id uuid references products(id),
  so_line_id uuid references so_lines(id),
  qty numeric(18,4) not null default 1 check (qty > 0),
  uom text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index delivery_lines_tenant_idx on delivery_lines (tenant_id);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  sales_order_id uuid references sales_orders(id),
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','void')),
  issue_date date,
  due_date date,
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  tax numeric(18,2) not null default 0 check (tax >= 0),
  total numeric(18,2) not null default 0 check (total >= 0),
  paid numeric(18,2) not null default 0 check (paid >= 0),
  fbr_invoice_no text,
  currency char(3) not null default 'PKR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number),
  check (paid <= total)
);
create index invoices_tenant_idx on invoices (tenant_id);

create table invoice_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  invoice_id uuid not null references invoices(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  uom text,
  price numeric(18,2) not null default 0,
  discount_pct numeric(9,6) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index invoice_lines_tenant_idx on invoice_lines (tenant_id);

create table payments_in (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  invoice_id uuid references invoices(id),
  date date,
  method text not null default 'bank' check (method in ('cash','bank','card','wallet','cheque')),
  amount numeric(18,2) not null check (amount > 0),
  ref text,
  status text not null default 'posted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index payments_in_tenant_idx on payments_in (tenant_id);

create table payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payment_id uuid not null references payments_in(id) on delete cascade,
  invoice_id uuid not null references invoices(id),
  amount numeric(18,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index payment_allocations_tenant_idx on payment_allocations (tenant_id);

create table credit_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  customer_id uuid references customers(id),
  invoice_id uuid references invoices(id),
  status text not null default 'issued' check (status in ('draft','issued','applied','void')),
  issue_date date,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index credit_notes_tenant_idx on credit_notes (tenant_id);

create table product_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  sku text,
  name text,
  attributes jsonb not null default '{}'::jsonb,
  barcode text,
  sale_price numeric(18,2),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index product_variants_tenant_idx on product_variants (tenant_id);

create table uoms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  symbol text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, code)
);
create index uoms_tenant_idx on uoms (tenant_id);

create table uom_conversions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  product_id uuid references products(id) on delete cascade,
  from_uom text not null,
  to_uom text not null,
  factor numeric(18,4) not null check (factor > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index uom_conversions_tenant_idx on uom_conversions (tenant_id);

create table warehouses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  code text,
  location_id uuid references locations(id),
  is_default boolean not null default false,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index warehouses_tenant_idx on warehouses (tenant_id);

create table bins (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id) on delete cascade,
  code text not null,
  name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, warehouse_id, code)
);
create index bins_tenant_idx on bins (tenant_id);

create table lots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  product_id uuid not null references products(id),
  code text not null,
  expiry date,
  received_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, product_id, code)
);
create index lots_tenant_idx on lots (tenant_id);

create table stock_moves (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  product_id uuid not null references products(id),
  warehouse_id uuid references warehouses(id),
  from_bin_id uuid references bins(id),
  to_bin_id uuid references bins(id),
  lot_id uuid references lots(id),
  qty_base numeric(18,4) not null,
  unit_cost numeric(18,2) not null default 0,
  source_type text,
  source_id uuid,
  status text not null default 'done' check (status in ('draft','done','cancelled')),
  date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index stock_moves_tenant_idx on stock_moves (tenant_id);

create table stock_levels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  product_id uuid not null references products(id),
  warehouse_id uuid references warehouses(id),
  bin_id uuid references bins(id),
  lot_id uuid references lots(id),
  qty numeric(18,4) not null default 0,
  avg_cost numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index stock_levels_tenant_idx on stock_levels (tenant_id);

create table stock_counts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  warehouse_id uuid references warehouses(id),
  status text not null default 'draft' check (status in ('draft','counting','review','posted','cancelled')),
  count_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index stock_counts_tenant_idx on stock_counts (tenant_id);

create table count_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  count_id uuid not null references stock_counts(id) on delete cascade,
  product_id uuid not null references products(id),
  bin_id uuid references bins(id),
  expected numeric(18,4) not null default 0,
  counted numeric(18,4),
  variance numeric(18,4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index count_lines_tenant_idx on count_lines (tenant_id);

create table transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  from_warehouse_id uuid references warehouses(id),
  to_warehouse_id uuid references warehouses(id),
  status text not null default 'draft' check (status in ('draft','in_transit','done','cancelled')),
  transfer_date date,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index transfers_tenant_idx on transfers (tenant_id);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text,
  name text not null,
  ntn text,
  phone text,
  email text,
  address text,
  city text,
  payment_terms_days integer not null default 30 check (payment_terms_days >= 0),
  currency char(3) not null default 'PKR',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index suppliers_tenant_idx on suppliers (tenant_id);

create table requisitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','rejected','converted')),
  request_date date,
  needed_by date,
  lines jsonb not null default '[]'::jsonb,
  total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index requisitions_tenant_idx on requisitions (tenant_id);

create table rfqs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  status text not null default 'draft' check (status in ('draft','sent','quoted','closed','cancelled')),
  issue_date date,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index rfqs_tenant_idx on rfqs (tenant_id);

create table rfq_quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  rfq_id uuid not null references rfqs(id) on delete cascade,
  supplier_id uuid references suppliers(id),
  lines jsonb not null default '[]'::jsonb,
  lead_days integer,
  total numeric(18,2) not null default 0,
  status text not null default 'received',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index rfq_quotes_tenant_idx on rfq_quotes (tenant_id);

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  supplier_id uuid references suppliers(id),
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','partially_received','received','billed','closed','cancelled')),
  order_date date,
  expected_date date,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0,
  approval_threshold numeric(18,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index purchase_orders_tenant_idx on purchase_orders (tenant_id);

create table po_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  purchase_order_id uuid not null references purchase_orders(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  received_qty numeric(18,4) not null default 0 check (received_qty >= 0),
  uom text,
  price numeric(18,2) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index po_lines_tenant_idx on po_lines (tenant_id);

create table goods_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  purchase_order_id uuid references purchase_orders(id),
  supplier_id uuid references suppliers(id),
  warehouse_id uuid references warehouses(id),
  status text not null default 'received' check (status in ('draft','received','cancelled')),
  receipt_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index goods_receipts_tenant_idx on goods_receipts (tenant_id);

create table grn_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  goods_receipt_id uuid not null references goods_receipts(id) on delete cascade,
  po_line_id uuid references po_lines(id),
  product_id uuid references products(id),
  qty numeric(18,4) not null check (qty > 0),
  lot_id uuid references lots(id),
  lot_code text,
  unit_cost numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index grn_lines_tenant_idx on grn_lines (tenant_id);

create table supplier_bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  supplier_id uuid references suppliers(id),
  purchase_order_id uuid references purchase_orders(id),
  goods_receipt_id uuid references goods_receipts(id),
  status text not null default 'issued' check (status in ('draft','issued','partially_paid','paid','void')),
  match_status text not null default 'unmatched' check (match_status in ('matched','variance','unmatched')),
  issue_date date,
  due_date date,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0,
  paid numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number),
  check (paid <= total)
);
create index supplier_bills_tenant_idx on supplier_bills (tenant_id);

create table bill_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  bill_id uuid not null references supplier_bills(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  price numeric(18,2) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index bill_lines_tenant_idx on bill_lines (tenant_id);

create table payments_out (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  supplier_id uuid references suppliers(id),
  bill_id uuid references supplier_bills(id),
  date date,
  method text not null default 'bank' check (method in ('cash','bank','card','wallet','cheque')),
  amount numeric(18,2) not null check (amount > 0),
  ref text,
  status text not null default 'posted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index payments_out_tenant_idx on payments_out (tenant_id);

create table registers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid references locations(id),
  warehouse_id uuid references warehouses(id),
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index registers_tenant_idx on registers (tenant_id);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  register_id uuid not null references registers(id),
  opened_by uuid,
  opened_at timestamptz,
  closed_at timestamptz,
  opening_float numeric(18,2) not null default 0,
  counted_cash numeric(18,2),
  expected_cash numeric(18,2),
  variance numeric(18,2),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index shifts_tenant_idx on shifts (tenant_id);

create table pos_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text not null,
  shift_id uuid references shifts(id),
  register_id uuid references registers(id),
  customer_id uuid references customers(id),
  status text not null default 'paid' check (status in ('draft','paid','refunded','void')),
  order_date timestamptz,
  subtotal numeric(18,2) not null default 0,
  tax numeric(18,2) not null default 0,
  discount numeric(18,2) not null default 0,
  total numeric(18,2) not null default 0 check (total >= 0),
  client_uuid uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb,
  unique (tenant_id, number)
);
create index pos_orders_tenant_idx on pos_orders (tenant_id);

create table pos_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  pos_order_id uuid not null references pos_orders(id) on delete cascade,
  product_id uuid references products(id),
  description text,
  qty numeric(18,4) not null default 1 check (qty > 0),
  price numeric(18,2) not null default 0,
  discount_pct numeric(9,6) not null default 0,
  tax_rate numeric(9,6) not null default 0,
  line_total numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index pos_order_lines_tenant_idx on pos_order_lines (tenant_id);

create table pos_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  pos_order_id uuid not null references pos_orders(id) on delete cascade,
  method text not null check (method in ('cash','card','bank','wallet')),
  amount numeric(18,2) not null check (amount > 0),
  ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index pos_payments_tenant_idx on pos_payments (tenant_id);

create table day_end_postings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  shift_id uuid not null references shifts(id),
  journal_entry_id uuid references journal_entries(id),
  posting_date date,
  total numeric(18,2) not null default 0,
  status text not null default 'posted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index day_end_postings_tenant_idx on day_end_postings (tenant_id);

create table departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  manager_id uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index departments_tenant_idx on departments (tenant_id);

create table employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  name text not null,
  department_id uuid references departments(id),
  designation text,
  phone text,
  email text,
  cnic text,
  joined_on date,
  salary numeric(18,2) not null default 0,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index employees_tenant_idx on employees (tenant_id);

create table attendance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  date date not null,
  clock_in timestamptz,
  clock_out timestamptz,
  status text not null default 'present',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index attendance_tenant_idx on attendance (tenant_id);

create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  leave_type text,
  starts_on date,
  ends_on date,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index leave_requests_tenant_idx on leave_requests (tenant_id);

create table payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  period_label text,
  status text not null default 'draft',
  total numeric(18,2) not null default 0,
  run_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index payroll_runs_tenant_idx on payroll_runs (tenant_id);

create table payslips (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payroll_run_id uuid references payroll_runs(id) on delete cascade,
  employee_id uuid references employees(id),
  gross numeric(18,2) not null default 0,
  deductions numeric(18,2) not null default 0,
  net numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index payslips_tenant_idx on payslips (tenant_id);

create table boms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  product_id uuid references products(id),
  version integer not null default 1,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index boms_tenant_idx on boms (tenant_id);

create table bom_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  bom_id uuid not null references boms(id) on delete cascade,
  product_id uuid references products(id),
  qty numeric(18,4) not null check (qty > 0),
  uom text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index bom_lines_tenant_idx on bom_lines (tenant_id);

create table work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  bom_id uuid references boms(id),
  product_id uuid references products(id),
  qty numeric(18,4) not null default 0,
  status text not null default 'draft',
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index work_orders_tenant_idx on work_orders (tenant_id);

create table operations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  work_order_id uuid references work_orders(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index operations_tenant_idx on operations (tenant_id);

create table quality_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  work_order_id uuid references work_orders(id),
  product_id uuid references products(id),
  result text,
  checked_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index quality_checks_tenant_idx on quality_checks (tenant_id);

create table assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  name text not null,
  location_id uuid references locations(id),
  status text not null default 'active',
  purchased_on date,
  cost numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index assets_tenant_idx on assets (tenant_id);

create table maintenance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  asset_id uuid references assets(id),
  title text,
  status text not null default 'open',
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index maintenance_tenant_idx on maintenance (tenant_id);

create table projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  customer_id uuid references customers(id),
  status text not null default 'active',
  budget numeric(18,2) not null default 0,
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index projects_tenant_idx on projects (tenant_id);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  title text not null,
  status text not null default 'todo',
  assignee_id uuid,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index tasks_tenant_idx on tasks (tenant_id);

create table timesheets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  project_id uuid references projects(id),
  task_id uuid references tasks(id),
  employee_id uuid,
  date date,
  hours numeric(18,4) not null default 0 check (hours >= 0),
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index timesheets_tenant_idx on timesheets (tenant_id);

create table project_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  project_id uuid references projects(id),
  invoice_id uuid references invoices(id),
  amount numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index project_invoices_tenant_idx on project_invoices (tenant_id);

create table sla_policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  response_hours integer,
  resolution_hours integer,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index sla_policies_tenant_idx on sla_policies (tenant_id);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  number text,
  customer_id uuid references customers(id),
  sla_policy_id uuid references sla_policies(id),
  title text not null,
  status text not null default 'open',
  priority text not null default 'normal',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index tickets_tenant_idx on tickets (tenant_id);

create table field_visits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  ticket_id uuid references tickets(id),
  employee_id uuid,
  scheduled_at timestamptz,
  status text not null default 'scheduled',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index field_visits_tenant_idx on field_visits (tenant_id);

create table kb_articles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  title text not null,
  body text,
  status text not null default 'draft',
  category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  custom jsonb not null default '{}'::jsonb
);
create index kb_articles_tenant_idx on kb_articles (tenant_id);

-- Offline POS idempotency: one order per client-generated uuid per tenant.
create unique index pos_orders_client_uuid_uidx on pos_orders (tenant_id, client_uuid) where client_uuid is not null;
create index journal_entries_tenant_date_idx on journal_entries (tenant_id, date);
create index journal_lines_entry_idx on journal_lines (entry_id);
create index journal_lines_account_idx on journal_lines (tenant_id, account_id);
create index invoices_tenant_status_due_idx on invoices (tenant_id, status, due_date);
create index stock_moves_product_idx on stock_moves (tenant_id, product_id, date);
create index stock_levels_product_idx on stock_levels (tenant_id, product_id, warehouse_id);
create index audit_log_tenant_at_idx on audit_log (tenant_id, at);
create index messages_conversation_idx on messages (conversation_id, created_at);


-- Tenant isolation for references ------------------------------------------------
-- RLS checks a row's own tenant_id only; a single-column FK would still let
-- tenant A point at tenant B's account/product/role. Composite FKs
-- (tenant_id, <col>) -> (tenant_id, id) close that hole for every reference
-- to a tenant-scoped table, including the reference columns that had no FK.
create unique index roles_tenant_id_id_uidx on roles (tenant_id, id);
create unique index locations_tenant_id_id_uidx on locations (tenant_id, id);
create unique index memberships_tenant_id_id_uidx on memberships (tenant_id, id);
create unique index usage_counters_tenant_id_id_uidx on usage_counters (tenant_id, id);
create unique index business_profiles_tenant_id_id_uidx on business_profiles (tenant_id, id);
create unique index module_installs_tenant_id_id_uidx on module_installs (tenant_id, id);
create unique index module_specs_tenant_id_id_uidx on module_specs (tenant_id, id);
create unique index change_requests_tenant_id_id_uidx on change_requests (tenant_id, id);
create unique index conversations_tenant_id_id_uidx on conversations (tenant_id, id);
create unique index messages_tenant_id_id_uidx on messages (tenant_id, id);
create unique index ai_calls_tenant_id_id_uidx on ai_calls (tenant_id, id);
create unique index audit_log_tenant_id_id_uidx on audit_log (tenant_id, id);
create unique index files_tenant_id_id_uidx on files (tenant_id, id);
create unique index doc_sequences_tenant_id_id_uidx on doc_sequences (tenant_id, id);
create unique index custom_records_tenant_id_id_uidx on custom_records (tenant_id, id);
create unique index notifications_tenant_id_id_uidx on notifications (tenant_id, id);
create unique index scheduled_reports_tenant_id_id_uidx on scheduled_reports (tenant_id, id);
create unique index action_cards_tenant_id_id_uidx on action_cards (tenant_id, id);
create unique index imports_tenant_id_id_uidx on imports (tenant_id, id);
create unique index accounts_tenant_id_id_uidx on accounts (tenant_id, id);
create unique index fiscal_periods_tenant_id_id_uidx on fiscal_periods (tenant_id, id);
create unique index journal_entries_tenant_id_id_uidx on journal_entries (tenant_id, id);
create unique index journal_lines_tenant_id_id_uidx on journal_lines (tenant_id, id);
create unique index recurring_entries_tenant_id_id_uidx on recurring_entries (tenant_id, id);
create unique index bank_accounts_tenant_id_id_uidx on bank_accounts (tenant_id, id);
create unique index bank_statements_tenant_id_id_uidx on bank_statements (tenant_id, id);
create unique index bank_lines_tenant_id_id_uidx on bank_lines (tenant_id, id);
create unique index close_tasks_tenant_id_id_uidx on close_tasks (tenant_id, id);
create unique index price_lists_tenant_id_id_uidx on price_lists (tenant_id, id);
create unique index customers_tenant_id_id_uidx on customers (tenant_id, id);
create unique index contacts_tenant_id_id_uidx on contacts (tenant_id, id);
create unique index pipeline_stages_tenant_id_id_uidx on pipeline_stages (tenant_id, id);
create unique index deals_tenant_id_id_uidx on deals (tenant_id, id);
create unique index quotes_tenant_id_id_uidx on quotes (tenant_id, id);
create unique index products_tenant_id_id_uidx on products (tenant_id, id);
create unique index quote_lines_tenant_id_id_uidx on quote_lines (tenant_id, id);
create unique index sales_orders_tenant_id_id_uidx on sales_orders (tenant_id, id);
create unique index so_lines_tenant_id_id_uidx on so_lines (tenant_id, id);
create unique index deliveries_tenant_id_id_uidx on deliveries (tenant_id, id);
create unique index delivery_lines_tenant_id_id_uidx on delivery_lines (tenant_id, id);
create unique index invoices_tenant_id_id_uidx on invoices (tenant_id, id);
create unique index invoice_lines_tenant_id_id_uidx on invoice_lines (tenant_id, id);
create unique index payments_in_tenant_id_id_uidx on payments_in (tenant_id, id);
create unique index payment_allocations_tenant_id_id_uidx on payment_allocations (tenant_id, id);
create unique index credit_notes_tenant_id_id_uidx on credit_notes (tenant_id, id);
create unique index product_variants_tenant_id_id_uidx on product_variants (tenant_id, id);
create unique index uoms_tenant_id_id_uidx on uoms (tenant_id, id);
create unique index uom_conversions_tenant_id_id_uidx on uom_conversions (tenant_id, id);
create unique index warehouses_tenant_id_id_uidx on warehouses (tenant_id, id);
create unique index bins_tenant_id_id_uidx on bins (tenant_id, id);
create unique index lots_tenant_id_id_uidx on lots (tenant_id, id);
create unique index stock_moves_tenant_id_id_uidx on stock_moves (tenant_id, id);
create unique index stock_levels_tenant_id_id_uidx on stock_levels (tenant_id, id);
create unique index stock_counts_tenant_id_id_uidx on stock_counts (tenant_id, id);
create unique index count_lines_tenant_id_id_uidx on count_lines (tenant_id, id);
create unique index transfers_tenant_id_id_uidx on transfers (tenant_id, id);
create unique index suppliers_tenant_id_id_uidx on suppliers (tenant_id, id);
create unique index requisitions_tenant_id_id_uidx on requisitions (tenant_id, id);
create unique index rfqs_tenant_id_id_uidx on rfqs (tenant_id, id);
create unique index rfq_quotes_tenant_id_id_uidx on rfq_quotes (tenant_id, id);
create unique index purchase_orders_tenant_id_id_uidx on purchase_orders (tenant_id, id);
create unique index po_lines_tenant_id_id_uidx on po_lines (tenant_id, id);
create unique index goods_receipts_tenant_id_id_uidx on goods_receipts (tenant_id, id);
create unique index grn_lines_tenant_id_id_uidx on grn_lines (tenant_id, id);
create unique index supplier_bills_tenant_id_id_uidx on supplier_bills (tenant_id, id);
create unique index bill_lines_tenant_id_id_uidx on bill_lines (tenant_id, id);
create unique index payments_out_tenant_id_id_uidx on payments_out (tenant_id, id);
create unique index registers_tenant_id_id_uidx on registers (tenant_id, id);
create unique index shifts_tenant_id_id_uidx on shifts (tenant_id, id);
create unique index pos_orders_tenant_id_id_uidx on pos_orders (tenant_id, id);
create unique index pos_order_lines_tenant_id_id_uidx on pos_order_lines (tenant_id, id);
create unique index pos_payments_tenant_id_id_uidx on pos_payments (tenant_id, id);
create unique index day_end_postings_tenant_id_id_uidx on day_end_postings (tenant_id, id);
create unique index departments_tenant_id_id_uidx on departments (tenant_id, id);
create unique index employees_tenant_id_id_uidx on employees (tenant_id, id);
create unique index attendance_tenant_id_id_uidx on attendance (tenant_id, id);
create unique index leave_requests_tenant_id_id_uidx on leave_requests (tenant_id, id);
create unique index payroll_runs_tenant_id_id_uidx on payroll_runs (tenant_id, id);
create unique index payslips_tenant_id_id_uidx on payslips (tenant_id, id);
create unique index boms_tenant_id_id_uidx on boms (tenant_id, id);
create unique index bom_lines_tenant_id_id_uidx on bom_lines (tenant_id, id);
create unique index work_orders_tenant_id_id_uidx on work_orders (tenant_id, id);
create unique index operations_tenant_id_id_uidx on operations (tenant_id, id);
create unique index quality_checks_tenant_id_id_uidx on quality_checks (tenant_id, id);
create unique index assets_tenant_id_id_uidx on assets (tenant_id, id);
create unique index maintenance_tenant_id_id_uidx on maintenance (tenant_id, id);
create unique index projects_tenant_id_id_uidx on projects (tenant_id, id);
create unique index tasks_tenant_id_id_uidx on tasks (tenant_id, id);
create unique index timesheets_tenant_id_id_uidx on timesheets (tenant_id, id);
create unique index project_invoices_tenant_id_id_uidx on project_invoices (tenant_id, id);
create unique index sla_policies_tenant_id_id_uidx on sla_policies (tenant_id, id);
create unique index tickets_tenant_id_id_uidx on tickets (tenant_id, id);
create unique index field_visits_tenant_id_id_uidx on field_visits (tenant_id, id);
create unique index kb_articles_tenant_id_id_uidx on kb_articles (tenant_id, id);
alter table memberships add constraint memberships_role_id_tenant_fk foreign key (tenant_id, role_id) references roles (tenant_id, id);
alter table messages add constraint messages_conversation_id_tenant_fk foreign key (tenant_id, conversation_id) references conversations (tenant_id, id) on delete cascade;
alter table accounts add constraint accounts_parent_id_tenant_fk foreign key (tenant_id, parent_id) references accounts (tenant_id, id);
alter table journal_entries add constraint journal_entries_period_id_tenant_fk foreign key (tenant_id, period_id) references fiscal_periods (tenant_id, id);
alter table journal_entries add constraint journal_entries_reversed_by_id_tenant_fk foreign key (tenant_id, reversed_by_id) references journal_entries (tenant_id, id);
alter table journal_lines add constraint journal_lines_entry_id_tenant_fk foreign key (tenant_id, entry_id) references journal_entries (tenant_id, id) on delete cascade;
alter table journal_lines add constraint journal_lines_account_id_tenant_fk foreign key (tenant_id, account_id) references accounts (tenant_id, id);
alter table journal_lines add constraint journal_lines_location_id_tenant_fk foreign key (tenant_id, location_id) references locations (tenant_id, id);
alter table bank_accounts add constraint bank_accounts_account_id_tenant_fk foreign key (tenant_id, account_id) references accounts (tenant_id, id);
alter table bank_statements add constraint bank_statements_bank_account_id_tenant_fk foreign key (tenant_id, bank_account_id) references bank_accounts (tenant_id, id);
alter table bank_lines add constraint bank_lines_statement_id_tenant_fk foreign key (tenant_id, statement_id) references bank_statements (tenant_id, id) on delete cascade;
alter table bank_lines add constraint bank_lines_matched_journal_line_id_tenant_fk foreign key (tenant_id, matched_journal_line_id) references journal_lines (tenant_id, id);
alter table close_tasks add constraint close_tasks_period_id_tenant_fk foreign key (tenant_id, period_id) references fiscal_periods (tenant_id, id);
alter table customers add constraint customers_price_list_id_tenant_fk foreign key (tenant_id, price_list_id) references price_lists (tenant_id, id);
alter table contacts add constraint contacts_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id) on delete cascade;
alter table deals add constraint deals_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table deals add constraint deals_stage_id_tenant_fk foreign key (tenant_id, stage_id) references pipeline_stages (tenant_id, id);
alter table quotes add constraint quotes_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table quote_lines add constraint quote_lines_quote_id_tenant_fk foreign key (tenant_id, quote_id) references quotes (tenant_id, id) on delete cascade;
alter table quote_lines add constraint quote_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table sales_orders add constraint sales_orders_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table sales_orders add constraint sales_orders_quote_id_tenant_fk foreign key (tenant_id, quote_id) references quotes (tenant_id, id);
alter table so_lines add constraint so_lines_sales_order_id_tenant_fk foreign key (tenant_id, sales_order_id) references sales_orders (tenant_id, id) on delete cascade;
alter table so_lines add constraint so_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table deliveries add constraint deliveries_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table deliveries add constraint deliveries_sales_order_id_tenant_fk foreign key (tenant_id, sales_order_id) references sales_orders (tenant_id, id);
alter table delivery_lines add constraint delivery_lines_delivery_id_tenant_fk foreign key (tenant_id, delivery_id) references deliveries (tenant_id, id) on delete cascade;
alter table delivery_lines add constraint delivery_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table delivery_lines add constraint delivery_lines_so_line_id_tenant_fk foreign key (tenant_id, so_line_id) references so_lines (tenant_id, id);
alter table invoices add constraint invoices_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table invoices add constraint invoices_sales_order_id_tenant_fk foreign key (tenant_id, sales_order_id) references sales_orders (tenant_id, id);
alter table invoice_lines add constraint invoice_lines_invoice_id_tenant_fk foreign key (tenant_id, invoice_id) references invoices (tenant_id, id) on delete cascade;
alter table invoice_lines add constraint invoice_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table payments_in add constraint payments_in_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table payments_in add constraint payments_in_invoice_id_tenant_fk foreign key (tenant_id, invoice_id) references invoices (tenant_id, id);
alter table payment_allocations add constraint payment_allocations_payment_id_tenant_fk foreign key (tenant_id, payment_id) references payments_in (tenant_id, id) on delete cascade;
alter table payment_allocations add constraint payment_allocations_invoice_id_tenant_fk foreign key (tenant_id, invoice_id) references invoices (tenant_id, id);
alter table credit_notes add constraint credit_notes_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table credit_notes add constraint credit_notes_invoice_id_tenant_fk foreign key (tenant_id, invoice_id) references invoices (tenant_id, id);
alter table product_variants add constraint product_variants_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id) on delete cascade;
alter table uom_conversions add constraint uom_conversions_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id) on delete cascade;
alter table warehouses add constraint warehouses_location_id_tenant_fk foreign key (tenant_id, location_id) references locations (tenant_id, id);
alter table bins add constraint bins_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id) on delete cascade;
alter table lots add constraint lots_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table stock_moves add constraint stock_moves_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table stock_moves add constraint stock_moves_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id);
alter table stock_moves add constraint stock_moves_from_bin_id_tenant_fk foreign key (tenant_id, from_bin_id) references bins (tenant_id, id);
alter table stock_moves add constraint stock_moves_to_bin_id_tenant_fk foreign key (tenant_id, to_bin_id) references bins (tenant_id, id);
alter table stock_moves add constraint stock_moves_lot_id_tenant_fk foreign key (tenant_id, lot_id) references lots (tenant_id, id);
alter table stock_levels add constraint stock_levels_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table stock_levels add constraint stock_levels_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id);
alter table stock_levels add constraint stock_levels_bin_id_tenant_fk foreign key (tenant_id, bin_id) references bins (tenant_id, id);
alter table stock_levels add constraint stock_levels_lot_id_tenant_fk foreign key (tenant_id, lot_id) references lots (tenant_id, id);
alter table stock_counts add constraint stock_counts_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id);
alter table count_lines add constraint count_lines_count_id_tenant_fk foreign key (tenant_id, count_id) references stock_counts (tenant_id, id) on delete cascade;
alter table count_lines add constraint count_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table count_lines add constraint count_lines_bin_id_tenant_fk foreign key (tenant_id, bin_id) references bins (tenant_id, id);
alter table transfers add constraint transfers_from_warehouse_id_tenant_fk foreign key (tenant_id, from_warehouse_id) references warehouses (tenant_id, id);
alter table transfers add constraint transfers_to_warehouse_id_tenant_fk foreign key (tenant_id, to_warehouse_id) references warehouses (tenant_id, id);
alter table rfq_quotes add constraint rfq_quotes_rfq_id_tenant_fk foreign key (tenant_id, rfq_id) references rfqs (tenant_id, id) on delete cascade;
alter table rfq_quotes add constraint rfq_quotes_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table purchase_orders add constraint purchase_orders_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table po_lines add constraint po_lines_purchase_order_id_tenant_fk foreign key (tenant_id, purchase_order_id) references purchase_orders (tenant_id, id) on delete cascade;
alter table po_lines add constraint po_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table goods_receipts add constraint goods_receipts_purchase_order_id_tenant_fk foreign key (tenant_id, purchase_order_id) references purchase_orders (tenant_id, id);
alter table goods_receipts add constraint goods_receipts_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table goods_receipts add constraint goods_receipts_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id);
alter table grn_lines add constraint grn_lines_goods_receipt_id_tenant_fk foreign key (tenant_id, goods_receipt_id) references goods_receipts (tenant_id, id) on delete cascade;
alter table grn_lines add constraint grn_lines_po_line_id_tenant_fk foreign key (tenant_id, po_line_id) references po_lines (tenant_id, id);
alter table grn_lines add constraint grn_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table grn_lines add constraint grn_lines_lot_id_tenant_fk foreign key (tenant_id, lot_id) references lots (tenant_id, id);
alter table supplier_bills add constraint supplier_bills_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table supplier_bills add constraint supplier_bills_purchase_order_id_tenant_fk foreign key (tenant_id, purchase_order_id) references purchase_orders (tenant_id, id);
alter table supplier_bills add constraint supplier_bills_goods_receipt_id_tenant_fk foreign key (tenant_id, goods_receipt_id) references goods_receipts (tenant_id, id);
alter table bill_lines add constraint bill_lines_bill_id_tenant_fk foreign key (tenant_id, bill_id) references supplier_bills (tenant_id, id) on delete cascade;
alter table bill_lines add constraint bill_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table payments_out add constraint payments_out_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table payments_out add constraint payments_out_bill_id_tenant_fk foreign key (tenant_id, bill_id) references supplier_bills (tenant_id, id);
alter table registers add constraint registers_location_id_tenant_fk foreign key (tenant_id, location_id) references locations (tenant_id, id);
alter table registers add constraint registers_warehouse_id_tenant_fk foreign key (tenant_id, warehouse_id) references warehouses (tenant_id, id);
alter table shifts add constraint shifts_register_id_tenant_fk foreign key (tenant_id, register_id) references registers (tenant_id, id);
alter table pos_orders add constraint pos_orders_shift_id_tenant_fk foreign key (tenant_id, shift_id) references shifts (tenant_id, id);
alter table pos_orders add constraint pos_orders_register_id_tenant_fk foreign key (tenant_id, register_id) references registers (tenant_id, id);
alter table pos_orders add constraint pos_orders_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table pos_order_lines add constraint pos_order_lines_pos_order_id_tenant_fk foreign key (tenant_id, pos_order_id) references pos_orders (tenant_id, id) on delete cascade;
alter table pos_order_lines add constraint pos_order_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table pos_payments add constraint pos_payments_pos_order_id_tenant_fk foreign key (tenant_id, pos_order_id) references pos_orders (tenant_id, id) on delete cascade;
alter table day_end_postings add constraint day_end_postings_shift_id_tenant_fk foreign key (tenant_id, shift_id) references shifts (tenant_id, id);
alter table day_end_postings add constraint day_end_postings_journal_entry_id_tenant_fk foreign key (tenant_id, journal_entry_id) references journal_entries (tenant_id, id);
alter table employees add constraint employees_department_id_tenant_fk foreign key (tenant_id, department_id) references departments (tenant_id, id);
alter table attendance add constraint attendance_employee_id_tenant_fk foreign key (tenant_id, employee_id) references employees (tenant_id, id) on delete cascade;
alter table leave_requests add constraint leave_requests_employee_id_tenant_fk foreign key (tenant_id, employee_id) references employees (tenant_id, id) on delete cascade;
alter table payslips add constraint payslips_payroll_run_id_tenant_fk foreign key (tenant_id, payroll_run_id) references payroll_runs (tenant_id, id) on delete cascade;
alter table payslips add constraint payslips_employee_id_tenant_fk foreign key (tenant_id, employee_id) references employees (tenant_id, id);
alter table boms add constraint boms_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table bom_lines add constraint bom_lines_bom_id_tenant_fk foreign key (tenant_id, bom_id) references boms (tenant_id, id) on delete cascade;
alter table bom_lines add constraint bom_lines_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table work_orders add constraint work_orders_bom_id_tenant_fk foreign key (tenant_id, bom_id) references boms (tenant_id, id);
alter table work_orders add constraint work_orders_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table operations add constraint operations_work_order_id_tenant_fk foreign key (tenant_id, work_order_id) references work_orders (tenant_id, id) on delete cascade;
alter table quality_checks add constraint quality_checks_work_order_id_tenant_fk foreign key (tenant_id, work_order_id) references work_orders (tenant_id, id);
alter table quality_checks add constraint quality_checks_product_id_tenant_fk foreign key (tenant_id, product_id) references products (tenant_id, id);
alter table assets add constraint assets_location_id_tenant_fk foreign key (tenant_id, location_id) references locations (tenant_id, id);
alter table maintenance add constraint maintenance_asset_id_tenant_fk foreign key (tenant_id, asset_id) references assets (tenant_id, id);
alter table projects add constraint projects_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table tasks add constraint tasks_project_id_tenant_fk foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade;
alter table timesheets add constraint timesheets_project_id_tenant_fk foreign key (tenant_id, project_id) references projects (tenant_id, id);
alter table timesheets add constraint timesheets_task_id_tenant_fk foreign key (tenant_id, task_id) references tasks (tenant_id, id);
alter table project_invoices add constraint project_invoices_project_id_tenant_fk foreign key (tenant_id, project_id) references projects (tenant_id, id);
alter table project_invoices add constraint project_invoices_invoice_id_tenant_fk foreign key (tenant_id, invoice_id) references invoices (tenant_id, id);
alter table tickets add constraint tickets_customer_id_tenant_fk foreign key (tenant_id, customer_id) references customers (tenant_id, id);
alter table tickets add constraint tickets_sla_policy_id_tenant_fk foreign key (tenant_id, sla_policy_id) references sla_policies (tenant_id, id);
alter table field_visits add constraint field_visits_ticket_id_tenant_fk foreign key (tenant_id, ticket_id) references tickets (tenant_id, id);
alter table business_profiles add constraint business_profiles_source_conversation_id_tenant_fk foreign key (tenant_id, source_conversation_id) references conversations (tenant_id, id);
alter table change_requests add constraint change_requests_conversation_id_tenant_fk foreign key (tenant_id, conversation_id) references conversations (tenant_id, id);
alter table ai_calls add constraint ai_calls_conversation_id_tenant_fk foreign key (tenant_id, conversation_id) references conversations (tenant_id, id);
alter table action_cards add constraint action_cards_conversation_id_tenant_fk foreign key (tenant_id, conversation_id) references conversations (tenant_id, id);
alter table imports add constraint imports_file_id_tenant_fk foreign key (tenant_id, file_id) references files (tenant_id, id);
alter table contacts add constraint contacts_supplier_id_tenant_fk foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id);
alter table timesheets add constraint timesheets_employee_id_tenant_fk foreign key (tenant_id, employee_id) references employees (tenant_id, id);
alter table field_visits add constraint field_visits_employee_id_tenant_fk foreign key (tenant_id, employee_id) references employees (tenant_id, id);

-- Natural-key uniqueness the numbering/code contracts rely on -------------------
create unique index stock_moves_tenant_number_uidx on stock_moves (tenant_id, number) where number is not null;
create unique index employees_tenant_number_uidx on employees (tenant_id, number) where number is not null;
create unique index boms_tenant_number_uidx on boms (tenant_id, number) where number is not null;
create unique index work_orders_tenant_number_uidx on work_orders (tenant_id, number) where number is not null;
create unique index assets_tenant_number_uidx on assets (tenant_id, number) where number is not null;
create unique index maintenance_tenant_number_uidx on maintenance (tenant_id, number) where number is not null;
create unique index tickets_tenant_number_uidx on tickets (tenant_id, number) where number is not null;
create unique index customers_tenant_code_uidx on customers (tenant_id, code) where code is not null;
create unique index suppliers_tenant_code_uidx on suppliers (tenant_id, code) where code is not null;
create unique index warehouses_tenant_code_uidx on warehouses (tenant_id, code) where code is not null;
create unique index products_tenant_barcode_uidx on products (tenant_id, barcode) where barcode is not null;
create unique index files_tenant_key_uidx on files (tenant_id, key);
create unique index journal_lines_entry_line_uidx on journal_lines (tenant_id, entry_id, line_no);
create unique index payment_allocations_payment_invoice_uidx on payment_allocations (tenant_id, payment_id, invoice_id);
create unique index stock_levels_identity_uidx on stock_levels (tenant_id, product_id, warehouse_id, coalesce(bin_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(lot_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- updated_at maintenance -------------------------------------------------------
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger tenants_set_updated_at before update on tenants for each row execute function set_updated_at();
create trigger users_set_updated_at before update on users for each row execute function set_updated_at();
create trigger sessions_set_updated_at before update on sessions for each row execute function set_updated_at();
create trigger verification_tokens_set_updated_at before update on verification_tokens for each row execute function set_updated_at();
create trigger otps_set_updated_at before update on otps for each row execute function set_updated_at();
create trigger waitlist_set_updated_at before update on waitlist for each row execute function set_updated_at();
create trigger plan_limits_set_updated_at before update on plan_limits for each row execute function set_updated_at();
create trigger roles_set_updated_at before update on roles for each row execute function set_updated_at();
create trigger locations_set_updated_at before update on locations for each row execute function set_updated_at();
create trigger memberships_set_updated_at before update on memberships for each row execute function set_updated_at();
create trigger usage_counters_set_updated_at before update on usage_counters for each row execute function set_updated_at();
create trigger business_profiles_set_updated_at before update on business_profiles for each row execute function set_updated_at();
create trigger module_installs_set_updated_at before update on module_installs for each row execute function set_updated_at();
create trigger module_specs_set_updated_at before update on module_specs for each row execute function set_updated_at();
create trigger change_requests_set_updated_at before update on change_requests for each row execute function set_updated_at();
create trigger conversations_set_updated_at before update on conversations for each row execute function set_updated_at();
create trigger messages_set_updated_at before update on messages for each row execute function set_updated_at();
create trigger ai_calls_set_updated_at before update on ai_calls for each row execute function set_updated_at();
create trigger audit_log_set_updated_at before update on audit_log for each row execute function set_updated_at();
create trigger files_set_updated_at before update on files for each row execute function set_updated_at();
create trigger doc_sequences_set_updated_at before update on doc_sequences for each row execute function set_updated_at();
create trigger custom_records_set_updated_at before update on custom_records for each row execute function set_updated_at();
create trigger notifications_set_updated_at before update on notifications for each row execute function set_updated_at();
create trigger scheduled_reports_set_updated_at before update on scheduled_reports for each row execute function set_updated_at();
create trigger action_cards_set_updated_at before update on action_cards for each row execute function set_updated_at();
create trigger imports_set_updated_at before update on imports for each row execute function set_updated_at();
create trigger accounts_set_updated_at before update on accounts for each row execute function set_updated_at();
create trigger fiscal_periods_set_updated_at before update on fiscal_periods for each row execute function set_updated_at();
create trigger journal_entries_set_updated_at before update on journal_entries for each row execute function set_updated_at();
create trigger journal_lines_set_updated_at before update on journal_lines for each row execute function set_updated_at();
create trigger recurring_entries_set_updated_at before update on recurring_entries for each row execute function set_updated_at();
create trigger bank_accounts_set_updated_at before update on bank_accounts for each row execute function set_updated_at();
create trigger bank_statements_set_updated_at before update on bank_statements for each row execute function set_updated_at();
create trigger bank_lines_set_updated_at before update on bank_lines for each row execute function set_updated_at();
create trigger close_tasks_set_updated_at before update on close_tasks for each row execute function set_updated_at();
create trigger price_lists_set_updated_at before update on price_lists for each row execute function set_updated_at();
create trigger customers_set_updated_at before update on customers for each row execute function set_updated_at();
create trigger contacts_set_updated_at before update on contacts for each row execute function set_updated_at();
create trigger pipeline_stages_set_updated_at before update on pipeline_stages for each row execute function set_updated_at();
create trigger deals_set_updated_at before update on deals for each row execute function set_updated_at();
create trigger quotes_set_updated_at before update on quotes for each row execute function set_updated_at();
create trigger products_set_updated_at before update on products for each row execute function set_updated_at();
create trigger quote_lines_set_updated_at before update on quote_lines for each row execute function set_updated_at();
create trigger sales_orders_set_updated_at before update on sales_orders for each row execute function set_updated_at();
create trigger so_lines_set_updated_at before update on so_lines for each row execute function set_updated_at();
create trigger deliveries_set_updated_at before update on deliveries for each row execute function set_updated_at();
create trigger delivery_lines_set_updated_at before update on delivery_lines for each row execute function set_updated_at();
create trigger invoices_set_updated_at before update on invoices for each row execute function set_updated_at();
create trigger invoice_lines_set_updated_at before update on invoice_lines for each row execute function set_updated_at();
create trigger payments_in_set_updated_at before update on payments_in for each row execute function set_updated_at();
create trigger payment_allocations_set_updated_at before update on payment_allocations for each row execute function set_updated_at();
create trigger credit_notes_set_updated_at before update on credit_notes for each row execute function set_updated_at();
create trigger product_variants_set_updated_at before update on product_variants for each row execute function set_updated_at();
create trigger uoms_set_updated_at before update on uoms for each row execute function set_updated_at();
create trigger uom_conversions_set_updated_at before update on uom_conversions for each row execute function set_updated_at();
create trigger warehouses_set_updated_at before update on warehouses for each row execute function set_updated_at();
create trigger bins_set_updated_at before update on bins for each row execute function set_updated_at();
create trigger lots_set_updated_at before update on lots for each row execute function set_updated_at();
create trigger stock_moves_set_updated_at before update on stock_moves for each row execute function set_updated_at();
create trigger stock_levels_set_updated_at before update on stock_levels for each row execute function set_updated_at();
create trigger stock_counts_set_updated_at before update on stock_counts for each row execute function set_updated_at();
create trigger count_lines_set_updated_at before update on count_lines for each row execute function set_updated_at();
create trigger transfers_set_updated_at before update on transfers for each row execute function set_updated_at();
create trigger suppliers_set_updated_at before update on suppliers for each row execute function set_updated_at();
create trigger requisitions_set_updated_at before update on requisitions for each row execute function set_updated_at();
create trigger rfqs_set_updated_at before update on rfqs for each row execute function set_updated_at();
create trigger rfq_quotes_set_updated_at before update on rfq_quotes for each row execute function set_updated_at();
create trigger purchase_orders_set_updated_at before update on purchase_orders for each row execute function set_updated_at();
create trigger po_lines_set_updated_at before update on po_lines for each row execute function set_updated_at();
create trigger goods_receipts_set_updated_at before update on goods_receipts for each row execute function set_updated_at();
create trigger grn_lines_set_updated_at before update on grn_lines for each row execute function set_updated_at();
create trigger supplier_bills_set_updated_at before update on supplier_bills for each row execute function set_updated_at();
create trigger bill_lines_set_updated_at before update on bill_lines for each row execute function set_updated_at();
create trigger payments_out_set_updated_at before update on payments_out for each row execute function set_updated_at();
create trigger registers_set_updated_at before update on registers for each row execute function set_updated_at();
create trigger shifts_set_updated_at before update on shifts for each row execute function set_updated_at();
create trigger pos_orders_set_updated_at before update on pos_orders for each row execute function set_updated_at();
create trigger pos_order_lines_set_updated_at before update on pos_order_lines for each row execute function set_updated_at();
create trigger pos_payments_set_updated_at before update on pos_payments for each row execute function set_updated_at();
create trigger day_end_postings_set_updated_at before update on day_end_postings for each row execute function set_updated_at();
create trigger departments_set_updated_at before update on departments for each row execute function set_updated_at();
create trigger employees_set_updated_at before update on employees for each row execute function set_updated_at();
create trigger attendance_set_updated_at before update on attendance for each row execute function set_updated_at();
create trigger leave_requests_set_updated_at before update on leave_requests for each row execute function set_updated_at();
create trigger payroll_runs_set_updated_at before update on payroll_runs for each row execute function set_updated_at();
create trigger payslips_set_updated_at before update on payslips for each row execute function set_updated_at();
create trigger boms_set_updated_at before update on boms for each row execute function set_updated_at();
create trigger bom_lines_set_updated_at before update on bom_lines for each row execute function set_updated_at();
create trigger work_orders_set_updated_at before update on work_orders for each row execute function set_updated_at();
create trigger operations_set_updated_at before update on operations for each row execute function set_updated_at();
create trigger quality_checks_set_updated_at before update on quality_checks for each row execute function set_updated_at();
create trigger assets_set_updated_at before update on assets for each row execute function set_updated_at();
create trigger maintenance_set_updated_at before update on maintenance for each row execute function set_updated_at();
create trigger projects_set_updated_at before update on projects for each row execute function set_updated_at();
create trigger tasks_set_updated_at before update on tasks for each row execute function set_updated_at();
create trigger timesheets_set_updated_at before update on timesheets for each row execute function set_updated_at();
create trigger project_invoices_set_updated_at before update on project_invoices for each row execute function set_updated_at();
create trigger sla_policies_set_updated_at before update on sla_policies for each row execute function set_updated_at();
create trigger tickets_set_updated_at before update on tickets for each row execute function set_updated_at();
create trigger field_visits_set_updated_at before update on field_visits for each row execute function set_updated_at();
create trigger kb_articles_set_updated_at before update on kb_articles for each row execute function set_updated_at();

-- Journal balance (deferred, so lines may be inserted in any order) -----------
create or replace function assert_journal_balanced() returns trigger language plpgsql as $$
declare v_entry uuid; v_status text; v_debit numeric; v_credit numeric;
begin
  if tg_table_name = 'journal_entries' then
    v_entry := new.id;
  elsif tg_op = 'DELETE' then
    v_entry := old.entry_id;
  else
    v_entry := new.entry_id;
  end if;
  select status into v_status from journal_entries where id = v_entry;
  if v_status in ('posted','reversed') then
    select coalesce(sum(debit),0), coalesce(sum(credit),0) into v_debit, v_credit
      from journal_lines where entry_id = v_entry;
    if v_debit <> v_credit or v_debit = 0 then
      raise exception 'journal entry % is unbalanced: debit % <> credit %', v_entry, v_debit, v_credit
        using errcode = 'check_violation';
    end if;
  end if;
  return null;
end $$;
create constraint trigger journal_lines_balance_trg
  after insert or update or delete on journal_lines
  deferrable initially deferred for each row execute function assert_journal_balanced();
create constraint trigger journal_entries_balance_trg
  after insert or update of status on journal_entries
  deferrable initially deferred for each row execute function assert_journal_balanced();

-- Posted journal immutability (reversal = new entry; only status/reversed_by_id
-- may change on the original when it moves posted -> reversed) -----------------
create or replace function guard_posted_journal_entry() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('posted','reversed') then
      raise exception 'posted journal entry % cannot be deleted', old.id using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if old.status in ('posted','reversed') then
    if old.status = 'posted' and new.status = 'reversed'
       and (to_jsonb(old) - 'status' - 'reversed_by_id' - 'updated_at')
         = (to_jsonb(new) - 'status' - 'reversed_by_id' - 'updated_at') then
      return new;
    end if;
    raise exception 'posted journal entry % is immutable; post a reversal instead', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger journal_entries_immutable_trg before update or delete on journal_entries
  for each row execute function guard_posted_journal_entry();

create or replace function guard_posted_journal_line() returns trigger language plpgsql as $$
declare v_entry uuid;
begin
  -- Check both sides: updating entry_id must not move a line out of a posted
  -- entry into a draft (or into a posted entry from a draft).
  foreach v_entry in array array[
    case when tg_op in ('UPDATE','DELETE') then old.entry_id end,
    case when tg_op in ('INSERT','UPDATE') then new.entry_id end
  ] loop
    if v_entry is not null and exists (
      select 1 from journal_entries
      where id = v_entry and status in ('posted','reversed')) then
      raise exception 'lines of posted journal entry % are immutable', v_entry using errcode = 'check_violation';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger journal_lines_immutable_trg before insert or update or delete on journal_lines
  for each row execute function guard_posted_journal_line();

-- Posting date must fall in an open fiscal period ------------------------------
create or replace function guard_journal_period_open() returns trigger language plpgsql as $$
begin
  if new.period_id is not null and not exists (
    select 1 from fiscal_periods p
    where p.id = new.period_id and p.tenant_id = new.tenant_id
      and new.date between p.starts_on and p.ends_on) then
    raise exception 'fiscal period % does not cover % for tenant %', new.period_id, new.date, new.tenant_id
      using errcode = 'check_violation';
  end if;
  if new.status = 'posted' then
    if not exists (select 1 from fiscal_periods p
                    where p.tenant_id = new.tenant_id and p.status = 'open'
                      and new.date between p.starts_on and p.ends_on
                      and (new.period_id is null or p.id = new.period_id)) then
      raise exception 'no open fiscal period covers % for tenant %', new.date, new.tenant_id
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger journal_entries_period_trg before insert or update of date, status, period_id on journal_entries
  for each row execute function guard_journal_period_open();

-- Done stock moves are immutable; audit log is append-only ---------------------
create or replace function guard_done_stock_move() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'done' then
      raise exception 'done stock move % cannot be deleted', old.id using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if old.status = 'done' then
    raise exception 'done stock move % is immutable; post a correcting move', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger stock_moves_immutable_trg before update or delete on stock_moves
  for each row execute function guard_done_stock_move();

create or replace function guard_audit_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only' using errcode = 'check_violation';
end $$;
create trigger audit_log_append_only_trg before update or delete on audit_log
  for each row execute function guard_audit_append_only();

-- Negative stock only when the tenant opted in ---------------------------------
create or replace function guard_stock_level_nonnegative() returns trigger language plpgsql as $$
declare v_allow boolean;
begin
  if new.qty < 0 then
    select coalesce((settings #>> '{inventory,allow_negative}')::boolean,
                    (settings ->> 'allowNegative')::boolean, false)
      into v_allow from tenants where id = new.tenant_id;
    if not coalesce(v_allow, false) then
      raise exception 'stock level for product % would go negative', new.product_id
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger stock_levels_nonnegative_trg before insert or update on stock_levels
  for each row execute function guard_stock_level_nonnegative();

-- Membership role/location references must stay inside the tenant -------------
-- role_id is covered by its composite FK, but role_key is a denormalised copy
-- the app also reads, and location_ids is an array no FK can check.
create or replace function guard_membership_tenant_refs() returns trigger language plpgsql as $$
declare v_role_key text;
begin
  if new.role_id is not null then
    select key into v_role_key from roles
      where id = new.role_id and tenant_id = new.tenant_id;
    if v_role_key is null then
      raise exception 'role % is not in tenant %', new.role_id, new.tenant_id
        using errcode = 'check_violation';
    end if;
    if new.role_key is not null and new.role_key <> v_role_key then
      raise exception 'membership role_key % does not match role %', new.role_key, v_role_key
        using errcode = 'check_violation';
    end if;
  end if;
  if exists (
    select 1 from unnest(new.location_ids) as loc(id)
    where loc.id is null or not exists (
      select 1 from locations l where l.id = loc.id and l.tenant_id = new.tenant_id)
  ) then
    raise exception 'membership location_ids must belong to tenant %', new.tenant_id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger memberships_tenant_refs_trg before insert or update on memberships
  for each row execute function guard_membership_tenant_refs();

-- Fiscal periods of one tenant must not overlap -------------------------------
create or replace function guard_fiscal_period_overlap() returns trigger language plpgsql as $$
begin
  if exists (
    select 1 from fiscal_periods p
    where p.tenant_id = new.tenant_id and p.id <> new.id
      and new.starts_on <= p.ends_on and p.starts_on <= new.ends_on
  ) then
    raise exception 'fiscal period %-% overlaps an existing period for tenant %',
      new.starts_on, new.ends_on, new.tenant_id using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger fiscal_periods_overlap_trg before insert or update on fiscal_periods
  for each row execute function guard_fiscal_period_overlap();

-- school_pay_items_v1
-- What is added to or taken from a person's pay in one month: money to pay back (reimbursement),
-- food taken at the canteen, a salary advance, or another deduction. Written down during the month,
-- and put on the payroll when the month is prepared. Also the account each person is paid on.
-- Additive only. RLS on, service_role only: the school API checks finance rights.
create table if not exists public.school_pay_items (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 auth_user_id uuid not null references auth.users(id) on delete restrict,
 period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 kind text not null check (kind in ('reimbursement','canteen','advance','other')),
 title text not null check (length(btrim(title)) between 2 and 160),
 amount_rwf bigint not null check (amount_rwf between 1 and 10000000000),
 item_on date not null,
 recorded_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 cancelled_by uuid references auth.users(id) on delete restrict,
 cancelled_at timestamptz
);
create index if not exists school_pay_items_month_idx on public.school_pay_items(school_id,period,auth_user_id) where cancelled_at is null;
alter table public.school_pay_items enable row level security;
revoke all on table public.school_pay_items from public,anon,authenticated;
grant all on table public.school_pay_items to service_role;

alter table public.school_staff_pay add column if not exists account_number text not null default '' check (length(account_number)<=60);
alter table public.school_staff_pay add column if not exists account_name text not null default '' check (length(account_name)<=120);
alter table public.school_payroll_lines add column if not exists reimburse_rwf bigint not null default 0 check (reimburse_rwf>=0);
alter table public.school_payroll_lines add column if not exists charges_rwf bigint not null default 0 check (charges_rwf>=0);

do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur;
begin
 if not 'school_pay_items' = any(nw) then nw := nw || 'school_pay_items'::text; end if;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

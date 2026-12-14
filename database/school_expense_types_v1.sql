-- school_expense_types_v1
--
-- Expense types are now one thing each (food, kitchen, electricity, water ... see lib/expense-types.mjs),
-- and a school can add its own types.
-- 1. school_expenses.category no longer has a fixed list in the database: the API checks it against
--    the built-in list or the school's own types. Stored as a short key or "custom:<uuid>".
-- 2. school_expense_types holds each school's own types. RLS on, service_role only (the school API checks rights).
-- 3. The new table is added to the tenant purge manifest so deleting a demo school still works.
-- Existing expenses are not changed.

alter table public.school_expenses drop constraint if exists school_expenses_category_check;
alter table public.school_expenses drop constraint if exists school_expenses_category_format_chk;
alter table public.school_expenses add constraint school_expenses_category_format_chk
 check (category ~ '^[a-z_]{2,40}$' or category ~ '^custom:[0-9a-f-]{36}$');

create table if not exists public.school_expense_types (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 name text not null check (length(btrim(name)) between 2 and 60),
 active boolean not null default true,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now()
);
create unique index if not exists school_expense_types_name_uq on public.school_expense_types(school_id,lower(name));
alter table public.school_expense_types enable row level security;
revoke all on table public.school_expense_types from public,anon,authenticated;
grant all on table public.school_expense_types to service_role;

do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur;
begin
 if not 'school_expense_types' = any(nw) then nw := nw || 'school_expense_types'::text; end if;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

select (select count(*) from public.school_expenses) as expenses_kept,
 (select count(*) from information_schema.columns c where c.table_schema='public' and c.column_name='school_id'
   and c.table_name in (select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE')) as school_id_tables,
 array_length(public.platform_tenant_scope_manifest(),1) as manifest;

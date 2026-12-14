-- school_report_settings_v1
--
-- Each school's report design (lib/report-design.mjs): the words printed on its learner's
-- assessment report, the Max of each module, the pass lines, the conduct maximum and whether
-- positions are worked out from the marks. One row per school. RLS on, service_role only (the
-- school API checks that the person is the owner or a report approver). Added to the tenant
-- purge manifest so deleting a demo school still works. No existing data is changed.

create table if not exists public.school_report_settings (
 school_id uuid primary key references public.platform_schools(id) on delete restrict,
 design jsonb not null default '{}'::jsonb check (jsonb_typeof(design)='object' and octet_length(design::text) <= 40000),
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now()
);
alter table public.school_report_settings enable row level security;
revoke all on table public.school_report_settings from public,anon,authenticated;
grant all on table public.school_report_settings to service_role;

do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur;
begin
 if not 'school_report_settings' = any(nw) then nw := nw || 'school_report_settings'::text; end if;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

select (select count(*) from public.school_term_reports) as term_reports_kept,
 (select count(*) from information_schema.columns c where c.table_schema='public' and c.column_name='school_id'
   and c.table_name in (select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE')) as school_id_tables,
 array_length(public.platform_tenant_scope_manifest(),1) as manifest;

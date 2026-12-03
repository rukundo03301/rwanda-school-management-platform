-- school_student_contacts_v1
-- Parent phone numbers the school gives at registration, kept per student even before a
-- parent has an online account. Read and written only through the school API (service role).

create table if not exists public.school_student_contacts (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 student_id uuid not null references public.school_students(id) on delete cascade,
 phone text not null check (phone ~ '^07[0-9]{8}$'),
 label text not null default 'Parent' check (length(label) between 1 and 60),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique (student_id,phone)
);
create index if not exists school_student_contacts_school_idx on public.school_student_contacts(school_id,student_id);
alter table public.school_student_contacts enable row level security;
revoke all on table public.school_student_contacts from public,anon,authenticated;
grant all on table public.school_student_contacts to service_role;

do $$
declare current_list text[]; merged text; want text[]:=array['school_student_contacts'];
begin
 current_list:=public.platform_tenant_scope_manifest();
 if not (want<@current_list) then
  select 'select array['||string_agg(quote_literal(t),',' order by t)||']::text[]' into merged
  from (select distinct t from unnest(current_list||want) as t) u;
  execute 'create or replace function public.platform_tenant_scope_manifest() '||
   'returns text[] language sql immutable security invoker set search_path=pg_catalog,public as '||quote_literal(merged);
 end if;
end $$;
revoke all on function public.platform_tenant_scope_manifest() from public,anon,authenticated;
grant execute on function public.platform_tenant_scope_manifest() to service_role;

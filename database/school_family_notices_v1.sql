-- school_family_notices_v1
-- Messages from the school office to the parents of one student ("Please send the exam fee").
-- Written by the owner, principals and office staff through the Student Records API; every
-- verified parent of that student sees them on the family dashboard and in the bell.
-- Read and written only through the school API (service role).

create table if not exists public.school_family_notices (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 student_id uuid not null references public.school_students(id) on delete cascade,
 body text not null check (length(btrim(body)) between 2 and 2000),
 sent_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now()
);
create index if not exists school_family_notices_student_idx on public.school_family_notices(school_id,student_id,created_at desc);

create table if not exists public.school_family_notice_reads (
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 notice_id uuid not null references public.school_family_notices(id) on delete cascade,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key (notice_id,auth_user_id)
);

alter table public.school_family_notices enable row level security;
alter table public.school_family_notice_reads enable row level security;
revoke all on table public.school_family_notices from public,anon,authenticated;
revoke all on table public.school_family_notice_reads from public,anon,authenticated;
grant all on table public.school_family_notices to service_role;
grant all on table public.school_family_notice_reads to service_role;

do $$
declare current_list text[]; merged text; want text[]:=array['school_family_notices','school_family_notice_reads'];
begin
 current_list:=public.platform_tenant_scope_manifest();
 if not (want<@current_list) then
  select 'select array['||string_agg(quote_literal(t),',' order by t)||']::text[]' into merged
  from (select distinct t from unnest(current_list||want) as t) u;
  execute 'create or replace function public.platform_tenant_scope_manifest() '||
   'returns text[] language sql immutable security invoker set search_path=pg_catalog,public as '||quote_literal(merged);
 end if;
end $$;

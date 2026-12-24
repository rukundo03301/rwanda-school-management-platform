-- school_staff_qr_v1
-- A QR code for every staff member (principals, teachers and other staff): everyone already working gets
-- one here, and a new person gets one automatically when they join. The code is random letters and
-- numbers and holds nothing about the person. The owner or a principal scans it when the person comes
-- to work, and the day and time are saved. Needs school_student_qr_v1.
-- Additive only. RLS on, service_role only: the school API checks who is scanning.

create table if not exists public.school_staff_qr (
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 token text not null unique check (token ~ '^[0-9A-F]{20}$'),
 created_at timestamptz not null default now(),
 primary key(school_id,auth_user_id)
);
create table if not exists public.school_staff_arrivals (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 arrived_on date not null,
 arrived_at timestamptz not null default now(),
 scanned_by uuid not null references auth.users(id) on delete restrict,
 unique(school_id,auth_user_id,arrived_on)
);
create index if not exists school_staff_arrivals_day_idx on public.school_staff_arrivals(school_id,arrived_on);
do $do$
declare t text;
begin
 foreach t in array array['school_staff_qr','school_staff_arrivals'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated',t);
  execute format('grant all on table public.%I to service_role',t);
 end loop;
end $do$;

create or replace function public.school_staff_qr_on_join() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $fn$
begin
 if new.role in ('school_admin','teacher','staff') then
  insert into public.school_staff_qr(school_id,auth_user_id,token)
  values(new.school_id,new.auth_user_id,public.school_new_student_qr()) on conflict(school_id,auth_user_id) do nothing;
 end if;
 return new;
end;
$fn$;
drop trigger if exists school_staff_qr_new on public.school_memberships;
create trigger school_staff_qr_new after insert or update of role on public.school_memberships
 for each row execute function public.school_staff_qr_on_join();

-- Everyone already working at a school gets a code now.
insert into public.school_staff_qr(school_id,auth_user_id,token)
select m.school_id,m.auth_user_id,public.school_new_student_qr()
from (select distinct school_id,auth_user_id from public.school_memberships where role in ('school_admin','teacher','staff')) m
on conflict(school_id,auth_user_id) do nothing;

-- One arrival per person per day, for today in Rwanda. A second scan keeps the first time.
-- Only the school owner and principals may save it.
create or replace function public.school_scan_staff(p_school uuid,p_user uuid,p_actor uuid) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $fn$
declare today date:=(now() at time zone 'Africa/Kigali')::date; t timestamptz;
begin
 if not exists(select 1 from public.platform_schools where id=p_school and status='active')
  or not exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_actor
   and active and role in ('school_owner','school_admin'))
  then raise exception 'Only the school owner and principals scan staff cards'; end if;
 if not exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_user
  and active and role in ('school_admin','teacher','staff'))
  then raise exception 'This person no longer works at the school'; end if;
 insert into public.school_staff_arrivals(school_id,auth_user_id,arrived_on,scanned_by)
 values(p_school,p_user,today,p_actor)
 on conflict(school_id,auth_user_id,arrived_on) do nothing returning arrived_at into t;
 if t is not null then return jsonb_build_object('already',false,'at',t,'on',today); end if;
 select arrived_at into t from public.school_staff_arrivals where school_id=p_school and auth_user_id=p_user and arrived_on=today;
 return jsonb_build_object('already',true,'at',t,'on',today);
end;
$fn$;
revoke all on function public.school_staff_qr_on_join() from public,anon,authenticated;
revoke all on function public.school_scan_staff(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.school_scan_staff(uuid,uuid,uuid) to service_role;

do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur; t text;
begin
 foreach t in array array['school_staff_qr','school_staff_arrivals'] loop
  if not t = any(nw) then nw := nw || t; end if;
 end loop;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

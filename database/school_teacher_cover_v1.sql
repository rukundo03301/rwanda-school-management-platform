-- school_teacher_cover_v1
-- Teachers page: class teacher per class, temporary cover while a teacher is away, and class requests
-- from teachers that a principal approves. Read and written only through the school API (service role).
--
-- school_teacher_assignments keeps ONE switch, "active", which every feature already reads. A cover row is a
-- normal assignment row with kind='cover' and dates; school_sync_teacher_covers() turns it on inside its dates
-- and off after them, so homework, attendance, marks and reports work for the cover teacher without changes.
-- Cover writes run with app.teacher_cover='on'. Outside that, the guard trigger makes the existing assign and
-- revoke functions do the right thing: assigning a class for good turns a cover row into a normal one, and
-- removing a cover row ends it so the sync never switches it back on.
-- Safe to run twice.

alter table public.school_teacher_assignments
 add column if not exists kind text not null default 'regular',
 add column if not exists starts_on date,
 add column if not exists ends_on date,
 add column if not exists covering_for uuid references auth.users(id) on delete set null,
 add column if not exists cover_reason text,
 add column if not exists ended_at timestamptz,
 add column if not exists paused_until date;

do $do$ begin
 if not exists(select 1 from pg_constraint where conname='school_teacher_assignments_kind_chk') then
  alter table public.school_teacher_assignments add constraint school_teacher_assignments_kind_chk
   check (kind in ('regular','cover') and (kind='regular' or (starts_on is not null and ends_on is not null and ends_on>=starts_on)));
 end if;
end $do$;

alter table public.school_classes
 add column if not exists class_teacher_id uuid references auth.users(id) on delete set null;

-- A teacher who is away (sick, leave, training). Covers made for the absence point back to it.
create table if not exists public.school_teacher_absences (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 teacher_id uuid not null references auth.users(id) on delete cascade,
 reason text not null check (reason in ('sick','maternity','leave','training','other')),
 note text check (note is null or length(note)<=500),
 starts_on date not null,
 ends_on date not null,
 pause_access boolean not null default false,
 status text not null default 'active' check (status in ('active','ended','cancelled')),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 changed_by uuid references auth.users(id) on delete set null,
 changed_at timestamptz,
 check (ends_on>=starts_on)
);
create index if not exists school_teacher_absences_school_idx on public.school_teacher_absences(school_id,status,ends_on);

alter table public.school_teacher_assignments
 add column if not exists absence_id uuid references public.school_teacher_absences(id) on delete set null;
create index if not exists school_teacher_assignments_cover_idx
 on public.school_teacher_assignments(school_id,kind) where kind='cover' or paused_until is not null;

-- A teacher asks for a class (one or more subjects); a principal approves or declines.
create table if not exists public.school_teacher_class_requests (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 teacher_id uuid not null references auth.users(id) on delete cascade,
 class_id uuid not null,
 subject_ids uuid[] not null check (cardinality(subject_ids) between 1 and 30),
 note text check (note is null or length(note)<=500),
 status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
 decided_by uuid references auth.users(id) on delete set null,
 decided_at timestamptz,
 decision_note text check (decision_note is null or length(decision_note)<=500),
 created_at timestamptz not null default now()
);
create index if not exists school_teacher_class_requests_school_idx on public.school_teacher_class_requests(school_id,status,created_at desc);

alter table public.school_teacher_absences enable row level security;
alter table public.school_teacher_class_requests enable row level security;
revoke all on table public.school_teacher_absences from public,anon,authenticated;
revoke all on table public.school_teacher_class_requests from public,anon,authenticated;
grant all on table public.school_teacher_absences to service_role;
grant all on table public.school_teacher_class_requests to service_role;

create or replace function public.school_teacher_assignment_guard() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
 if coalesce(current_setting('app.teacher_cover',true),'off')='on' then return new; end if;
 if new.active and not old.active then
  -- Assigned for good (existing assign function): no longer a cover, no longer paused.
  new.kind:='regular'; new.starts_on:=null; new.ends_on:=null; new.covering_for:=null;
  new.cover_reason:=null; new.absence_id:=null; new.ended_at:=null; new.paused_until:=null;
 elsif old.active and not new.active and new.kind='cover' and new.ended_at is null then
  new.ended_at:=now(); -- removed by hand: the cover is over
 end if;
 return new;
end $$;
drop trigger if exists school_teacher_assignment_guard on public.school_teacher_assignments;
create trigger school_teacher_assignment_guard before update on public.school_teacher_assignments
 for each row execute function public.school_teacher_assignment_guard();

-- Turns covers and paused classes on and off for today's date (Kigali). Cheap; the API calls it now and then.
create or replace function public.school_sync_teacher_covers(p_school uuid) returns integer
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare d date:=(now() at time zone 'Africa/Kigali')::date; n integer:=0; k integer;
begin
 perform set_config('app.teacher_cover','on',true);
 update public.school_teacher_absences set status='ended',changed_at=now()
  where school_id=p_school and status='active' and ends_on<d;
 update public.school_teacher_assignments set active=false,ended_at=now()
  where school_id=p_school and kind='cover' and ended_at is null and ends_on<d;
 get diagnostics k=row_count; n:=n+k;
 update public.school_teacher_assignments set active=(d between starts_on and ends_on)
  where school_id=p_school and kind='cover' and ended_at is null and active is distinct from (d between starts_on and ends_on);
 get diagnostics k=row_count; n:=n+k;
 update public.school_teacher_assignments a set active=false,paused_until=x.ends_on,absence_id=x.id
  from public.school_teacher_absences x
  where a.school_id=p_school and x.school_id=p_school and x.teacher_id=a.teacher_id and x.status='active'
   and x.pause_access and d between x.starts_on and x.ends_on and a.kind='regular' and a.active;
 get diagnostics k=row_count; n:=n+k;
 update public.school_teacher_assignments a set active=true,paused_until=null,absence_id=null
  where a.school_id=p_school and a.kind='regular' and a.paused_until is not null
   and (a.paused_until<d or not exists(select 1 from public.school_teacher_absences x
        where x.id=a.absence_id and x.status='active' and x.pause_access));
 get diagnostics k=row_count; n:=n+k;
 perform set_config('app.teacher_cover','off',true);
 return n;
end $$;

-- Gives one class and subject to a cover teacher between two dates.
create or replace function public.school_put_teacher_cover(
 p_school uuid,p_teacher uuid,p_class uuid,p_subject uuid,p_starts date,p_ends date,
 p_for uuid,p_absence uuid,p_reason text,p_actor uuid
) returns text language plpgsql security invoker set search_path=pg_catalog,public as $$
declare cur record;
begin
 if p_ends<p_starts then raise exception 'The end date is before the start date'; end if;
 select * into cur from public.school_teacher_assignments
  where school_id=p_school and teacher_id=p_teacher and class_id=p_class and subject_id=p_subject for update;
 if found and cur.kind='regular' and (cur.active or cur.paused_until is not null) then return 'already'; end if;
 perform set_config('app.teacher_cover','on',true);
 insert into public.school_teacher_assignments(school_id,teacher_id,class_id,subject_id,active,assigned_by,assigned_at,
   kind,starts_on,ends_on,covering_for,cover_reason,absence_id,ended_at,paused_until)
 values(p_school,p_teacher,p_class,p_subject,false,p_actor,now(),'cover',p_starts,p_ends,p_for,left(p_reason,200),p_absence,null,null)
 on conflict(school_id,teacher_id,class_id,subject_id) do update set
   kind='cover',active=false,assigned_by=excluded.assigned_by,assigned_at=now(),starts_on=excluded.starts_on,
   ends_on=excluded.ends_on,covering_for=excluded.covering_for,cover_reason=excluded.cover_reason,
   absence_id=excluded.absence_id,ended_at=null,paused_until=null;
 insert into public.school_classroom_audit(school_id,actor_id,event,metadata)
 values(p_school,p_actor,'teacher.cover_given',jsonb_build_object('teacher_id',p_teacher,'class_id',p_class,
  'subject_id',p_subject,'starts_on',p_starts,'ends_on',p_ends,'covering_for',p_for,'absence_id',p_absence));
 perform public.school_sync_teacher_covers(p_school);
 return 'added';
end $$;

-- Ends an absence now (p_ends before today) or moves its end date; its covers and paused classes follow.
create or replace function public.school_change_teacher_absence(p_school uuid,p_absence uuid,p_ends date,p_actor uuid)
returns text language plpgsql security invoker set search_path=pg_catalog,public as $$
declare d date:=(now() at time zone 'Africa/Kigali')::date; x record; result text;
begin
 select * into x from public.school_teacher_absences where id=p_absence and school_id=p_school for update;
 if not found then raise exception 'Absence not found'; end if;
 if x.status<>'active' then raise exception 'This absence has already ended'; end if;
 perform set_config('app.teacher_cover','on',true);
 if p_ends<d then
  result:=case when x.starts_on>p_ends then 'cancelled' else 'ended' end;
  update public.school_teacher_absences set status=result,ends_on=greatest(starts_on,least(ends_on,p_ends)),
   changed_by=p_actor,changed_at=now() where id=p_absence;
  update public.school_teacher_assignments set active=false,ended_at=now(),ends_on=greatest(starts_on,least(ends_on,p_ends))
   where school_id=p_school and absence_id=p_absence and kind='cover' and ended_at is null;
  update public.school_teacher_assignments set active=true,paused_until=null,absence_id=null
   where school_id=p_school and absence_id=p_absence and kind='regular' and paused_until is not null;
 else
  if p_ends<x.starts_on then raise exception 'The end date is before the start date'; end if;
  result:='changed';
  update public.school_teacher_absences set ends_on=p_ends,changed_by=p_actor,changed_at=now() where id=p_absence;
  update public.school_teacher_assignments set ends_on=greatest(starts_on,p_ends)
   where school_id=p_school and absence_id=p_absence and kind='cover' and ended_at is null;
  update public.school_teacher_assignments set paused_until=p_ends
   where school_id=p_school and absence_id=p_absence and kind='regular' and paused_until is not null;
 end if;
 insert into public.school_classroom_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'teacher.absence_'||result,p_absence,jsonb_build_object('teacher_id',x.teacher_id,'ends_on',p_ends));
 perform public.school_sync_teacher_covers(p_school);
 return result;
end $$;

revoke all on function public.school_teacher_assignment_guard() from public,anon,authenticated;
revoke all on function public.school_sync_teacher_covers(uuid) from public,anon,authenticated;
revoke all on function public.school_put_teacher_cover(uuid,uuid,uuid,uuid,date,date,uuid,uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.school_change_teacher_absence(uuid,uuid,date,uuid) from public,anon,authenticated;
grant execute on function public.school_sync_teacher_covers(uuid) to service_role;
grant execute on function public.school_put_teacher_cover(uuid,uuid,uuid,uuid,date,date,uuid,uuid,text,uuid) to service_role;
grant execute on function public.school_change_teacher_absence(uuid,uuid,date,uuid) to service_role;

-- The demo-school delete refuses to run while a school_id table is missing from this list.
do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur; t text;
begin
 foreach t in array array['school_teacher_absences','school_teacher_class_requests'] loop
  if not t = any(nw) then nw := nw || t; end if;
 end loop;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

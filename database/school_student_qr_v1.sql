-- school_student_qr_v1
-- A QR code for every student: every current student gets one here, and every new student gets one
-- automatically when they are registered. The code is random letters and numbers. It holds no name,
-- no class and no fee information: only a signed-in member of the school can turn it into a student.
-- Scanning it takes class attendance (with the time) and records who ate (breakfast, lunch, dinner).
-- Additive only. RLS on, service_role only: the school API checks who is scanning.

create table if not exists public.school_student_qr (
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 student_id uuid not null,
 token text not null unique check (token ~ '^[0-9A-F]{20}$'),
 created_at timestamptz not null default now(),
 primary key(school_id,student_id),
 foreign key(school_id,student_id) references public.school_students(school_id,id) on delete cascade
);
create table if not exists public.school_meal_scans (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 student_id uuid not null,
 meal text not null check (meal in ('breakfast','lunch','dinner')),
 served_on date not null,
 served_at timestamptz not null default now(),
 served_by uuid not null references auth.users(id) on delete restrict,
 unique(school_id,student_id,served_on,meal),
 foreign key(school_id,student_id) references public.school_students(school_id,id) on delete cascade
);
create index if not exists school_meal_scans_day_idx on public.school_meal_scans(school_id,served_on,meal);
do $do$
declare t text;
begin
 foreach t in array array['school_student_qr','school_meal_scans'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated',t);
  execute format('grant all on table public.%I to service_role',t);
 end loop;
end $do$;

-- The moment a student's card was scanned in class. Empty when the teacher marked the list by hand.
alter table public.school_attendance_records add column if not exists scanned_at timestamptz;

create or replace function public.school_new_student_qr() returns text
language sql volatile set search_path=pg_catalog,public as $fn$
 select upper(substr(md5(gen_random_uuid()::text||gen_random_uuid()::text),1,20))
$fn$;
create or replace function public.school_student_qr_on_insert() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $fn$
begin
 insert into public.school_student_qr(school_id,student_id,token)
 values(new.school_id,new.id,public.school_new_student_qr()) on conflict(school_id,student_id) do nothing;
 return new;
end;
$fn$;
drop trigger if exists school_student_qr_new on public.school_students;
create trigger school_student_qr_new after insert on public.school_students
 for each row execute function public.school_student_qr_on_insert();

-- Everyone already in the system gets a code now.
insert into public.school_student_qr(school_id,student_id,token)
select s.school_id,s.id,public.school_new_student_qr() from public.school_students s
on conflict(school_id,student_id) do nothing;

-- Who may scan: the owner, principals and vice principals (all classes), staff in charge of discipline
-- (all classes), and teachers (attendance for the classes they teach). Null: may not scan.
create or replace function public.school_scan_level(p_school uuid,p_actor uuid) returns text
language sql stable security invoker set search_path=pg_catalog,public as $fn$
 select case
  when not exists(select 1 from public.platform_schools where id=p_school and status='active') then null
  when exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_actor
    and active and role in ('school_owner','school_admin')) then 'all'
  when exists(select 1 from public.school_memberships m join public.school_report_roles r
    on r.school_id=m.school_id and r.auth_user_id=m.auth_user_id
    where m.school_id=p_school and m.auth_user_id=p_actor and m.active and m.role in ('staff','teacher')
    and 'reports.conduct'=any(r.permissions)) then 'all'
  when exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_actor
    and active and role='teacher') then 'teacher'
  else null end
$fn$;

-- Attendance from a scan, for today in Rwanda. A second scan the same day keeps the first time.
create or replace function public.school_scan_attendance(
 p_school uuid,p_student uuid,p_status text,p_actor uuid
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $fn$
declare lvl text:=public.school_scan_level(p_school,p_actor); today date:=(now() at time zone 'Africa/Kigali')::date;
 cls uuid; cname text; old public.school_attendance_records; rec public.school_attendance_records;
begin
 if lvl is null then raise exception 'You are not allowed to scan student cards'; end if;
 if p_status is null or p_status not in ('present','late') then raise exception 'Choose Present or Late'; end if;
 if not exists(select 1 from public.school_students where school_id=p_school and id=p_student and status='active')
  then raise exception 'This student is no longer at the school'; end if;
 select c.id,c.name||coalesce(' '||nullif(btrim(c.section),''),'') into cls,cname
 from public.school_student_enrollments e
 join public.school_classes c on c.school_id=e.school_id and c.id=e.class_id and c.status='active'
 join public.school_academic_years y on y.school_id=e.school_id and y.id=e.academic_year_id and y.status='current'
 where e.school_id=p_school and e.student_id=p_student and e.status='active'
  and today between y.starts_on and y.ends_on;
 if cls is null then raise exception 'This student is not in a class for the current school year'; end if;
 if lvl='teacher' and not exists(select 1 from public.school_teacher_assignments where school_id=p_school
   and class_id=cls and teacher_id=p_actor and active)
  then raise exception 'This student is in %, which is not one of your classes',cname; end if;
 insert into public.school_attendance_records(school_id,class_id,student_id,attendance_on,status,taken_by,scanned_at)
 values(p_school,cls,p_student,today,p_status,p_actor,now())
 on conflict(school_id,class_id,student_id,attendance_on) do nothing returning * into rec;
 if rec.id is null then
  select * into old from public.school_attendance_records where school_id=p_school and class_id=cls
   and student_id=p_student and attendance_on=today for update;
  if old.scanned_at is not null and old.status in ('present','late') then
   return jsonb_build_object('already',true,'status',old.status,'at',old.scanned_at,'on',today,'class',cname);
  end if;
  update public.school_attendance_records set status=p_status,taken_by=p_actor,scanned_at=now(),recorded_at=now()
  where id=old.id returning * into rec;
 end if;
 insert into public.school_classroom_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'attendance.scanned',p_student,jsonb_build_object('class_id',cls,'on',today,'status',p_status));
 return jsonb_build_object('already',false,'status',rec.status,'at',rec.scanned_at,'on',today,'class',cname);
end;
$fn$;

-- One meal for one student today. A second scan says when they already ate.
create or replace function public.school_scan_meal(
 p_school uuid,p_student uuid,p_meal text,p_actor uuid
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $fn$
declare today date:=(now() at time zone 'Africa/Kigali')::date; t timestamptz;
begin
 if public.school_scan_level(p_school,p_actor) is null then raise exception 'You are not allowed to scan student cards'; end if;
 if p_meal is null or p_meal not in ('breakfast','lunch','dinner') then raise exception 'Choose breakfast, lunch or dinner'; end if;
 if not exists(select 1 from public.school_students where school_id=p_school and id=p_student and status='active')
  then raise exception 'This student is no longer at the school'; end if;
 insert into public.school_meal_scans(school_id,student_id,meal,served_on,served_by)
 values(p_school,p_student,p_meal,today,p_actor)
 on conflict(school_id,student_id,served_on,meal) do nothing returning served_at into t;
 if t is not null then return jsonb_build_object('already',false,'meal',p_meal,'at',t); end if;
 select served_at into t from public.school_meal_scans where school_id=p_school and student_id=p_student
  and served_on=today and meal=p_meal;
 return jsonb_build_object('already',true,'meal',p_meal,'at',t);
end;
$fn$;

revoke all on function public.school_new_student_qr() from public,anon,authenticated;
revoke all on function public.school_student_qr_on_insert() from public,anon,authenticated;
revoke all on function public.school_scan_level(uuid,uuid) from public,anon,authenticated;
revoke all on function public.school_scan_attendance(uuid,uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.school_scan_meal(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.school_new_student_qr() to service_role;
grant execute on function public.school_scan_level(uuid,uuid) to service_role;
grant execute on function public.school_scan_attendance(uuid,uuid,text,uuid) to service_role;
grant execute on function public.school_scan_meal(uuid,uuid,text,uuid) to service_role;

do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur; t text;
begin
 foreach t in array array['school_student_qr','school_meal_scans'] loop
  if not t = any(nw) then nw := nw || t; end if;
 end loop;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;

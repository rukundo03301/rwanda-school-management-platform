-- Complete staff access (2026-12-18).
-- 1. Job roles carry Money (finance) and Messages (announcements, timetable) switches too, so a
--    Bursar / Accountant, Secretary or Legal Representative position really opens those pages.
-- 2. A new report permission "reports.conduct": the person in charge of discipline (DOD) enters the
--    conduct marks of every learner in every class, and nothing else on the report.
-- Safe to run more than once.

alter table public.school_custom_roles
 add column if not exists finance_permissions text[] not null default '{}',
 add column if not exists comms_permissions text[] not null default '{}';

do $do$
begin
 alter table public.school_custom_roles drop constraint if exists school_custom_roles_finance_permissions_check;
 alter table public.school_custom_roles add constraint school_custom_roles_finance_permissions_check
  check (finance_permissions <@ array['finance.read','fees.manage','invoices.issue','payments.record','payments.approve']::text[]);
 alter table public.school_custom_roles drop constraint if exists school_custom_roles_comms_permissions_check;
 alter table public.school_custom_roles add constraint school_custom_roles_comms_permissions_check
  check (comms_permissions <@ array['timetable.manage','announcements.manage']::text[]);
 alter table public.school_custom_roles drop constraint if exists school_custom_roles_report_permissions_check;
 alter table public.school_custom_roles add constraint school_custom_roles_report_permissions_check
  check (report_permissions <@ array['reports.review','reports.approve','reports.publish','reports.conduct']::text[]);
 alter table public.school_report_roles drop constraint if exists school_report_roles_permissions_check;
 alter table public.school_report_roles add constraint school_report_roles_permissions_check
  check (permissions <@ array['reports.review','reports.approve','reports.publish','reports.conduct']::text[]);
end $do$;

create or replace function public.school_set_report_roles(
 p_school uuid,p_target uuid,p_permissions text[],p_actor uuid
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_actor
   and role='school_owner' and active)
 then raise exception 'Only the school owner can decide who reviews, approves and publishes reports'; end if;
 if not exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_target
   and active and role in ('school_admin','teacher','staff'))
 then raise exception 'Choose an active principal, teacher or staff member of this school'; end if;
 if p_permissions is null or not (p_permissions <@ array['reports.review','reports.approve','reports.publish','reports.conduct']::text[])
 then raise exception 'Unknown report permission'; end if;
 insert into public.school_report_roles(school_id,auth_user_id,permissions,updated_by,updated_at)
 values(p_school,p_target,p_permissions,p_actor,now())
 on conflict(school_id,auth_user_id) do update set permissions=excluded.permissions,updated_by=p_actor,updated_at=now();
 insert into public.school_report_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'report_roles.updated',p_target,jsonb_build_object('permissions',p_permissions));
 return jsonb_build_object('permissions',p_permissions);
end $$;

-- Conduct marks for one learner and term. Only the conduct fields change; a report that does not
-- exist yet is started as a draft for the class teacher. Submitted reports are left alone.
create or replace function public.school_term_report_set_conduct(
 p_school uuid,p_class uuid,p_student uuid,p_term smallint,p_marks numeric,p_comment text,p_actor uuid
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare yr uuid; band text; rid uuid; cur text; c jsonb;
begin
 if not public.school_report_allowed(p_school,p_actor,'reports.conduct')
 then raise exception 'Only the person in charge of discipline can enter conduct marks'; end if;
 if p_term not in (1,2,3) then raise exception 'Choose term 1, 2 or 3'; end if;
 select cl.academic_year_id,cl.level_band into yr,band from public.school_classes cl
  where cl.school_id=p_school and cl.id=p_class and cl.status='active';
 if yr is null then raise exception 'Class not found'; end if;
 if band is null then raise exception 'Set this class''s education level first'; end if;
 if not exists(select 1 from public.school_student_enrollments where school_id=p_school and class_id=p_class
   and student_id=p_student and academic_year_id=yr and status='active')
 then raise exception 'Student is not currently enrolled in this class'; end if;
 select id,status,content into rid,cur,c from public.school_term_reports
  where school_id=p_school and student_id=p_student and academic_year_id=yr and term_number=p_term for update;
 if rid is not null and cur not in ('draft','returned')
 then raise exception 'This report has already been submitted. Conduct can change only after it is returned.'; end if;
 c:=coalesce(c,'{}'::jsonb)||jsonb_build_object('conduct',left(coalesce(btrim(p_comment),''),300),'conductBy',p_actor::text);
 if p_marks is null then c:=c-'conductMarks'; else c:=c||jsonb_build_object('conductMarks',p_marks); end if;
 if rid is null then
  insert into public.school_term_reports(school_id,academic_year_id,class_id,student_id,term_number,template,content,teacher_comment,drafted_by)
  values(p_school,yr,p_class,p_student,p_term,band,c,'',p_actor) returning id into rid;
 else
  update public.school_term_reports set content=c,updated_at=now() where id=rid;
 end if;
 insert into public.school_report_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'term_report.conduct_saved',rid,jsonb_build_object('term',p_term,'marks',p_marks));
 return jsonb_build_object('id',rid,'status',coalesce(cur,'draft'));
end $$;
revoke all on function public.school_term_report_set_conduct(uuid,uuid,uuid,smallint,numeric,text,uuid) from public,anon,authenticated;
grant execute on function public.school_term_report_set_conduct(uuid,uuid,uuid,smallint,numeric,text,uuid) to service_role;

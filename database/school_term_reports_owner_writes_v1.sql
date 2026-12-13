-- The school owner can write, submit and sign term reports for every class, not only classes they are
-- assigned to teach. Used by school_term_report_save, school_term_report_advance('submit') and the
-- teacher signature. Grants are unchanged (create or replace keeps them).
create or replace function public.school_report_teacher_ok(p_school uuid,p_class uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path=pg_catalog,public as $$
 select exists(select 1 from public.school_teacher_assignments where school_id=p_school and class_id=p_class
   and teacher_id=p_actor and active)
 or (exists(select 1 from public.school_memberships where school_id=p_school and auth_user_id=p_actor
   and role='school_owner' and active)
  and exists(select 1 from public.school_classes where school_id=p_school and id=p_class))
$$;

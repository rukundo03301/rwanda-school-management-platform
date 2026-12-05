-- E-signatures for school staff and signed term reports.
-- Each staff member saves one signature per school (drawn or typed, stored as a small PNG).
-- Signing a report copies a snapshot (name, title, image, time) onto the report, so later changes
-- to someone's saved signature never alter a report that was already signed.

create table if not exists public.school_staff_signatures (
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 signer_name text not null check (length(btrim(signer_name)) between 2 and 120),
 signer_title text not null default '' check (length(signer_title)<=80),
 image_data text not null check (image_data like 'data:image/png;base64,%' and length(image_data)<=160000),
 method text not null default 'draw' check (method in ('draw','type')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key (school_id,auth_user_id)
);
alter table public.school_staff_signatures enable row level security;
revoke all on public.school_staff_signatures from public,anon,authenticated;
grant all on public.school_staff_signatures to service_role;

alter table public.school_term_reports add column if not exists teacher_signature jsonb
 check (teacher_signature is null or (jsonb_typeof(teacher_signature)='object' and length(teacher_signature::text)<=170000));
alter table public.school_term_reports add column if not exists headteacher_signature jsonb
 check (headteacher_signature is null or (jsonb_typeof(headteacher_signature)='object' and length(headteacher_signature::text)<=170000));

-- Applies the signer's saved signature to a report.
-- teacher: a teacher of the report's class, while the report is a draft, returned or submitted.
-- headteacher: someone allowed to approve reports, while it waits for approval or is approved.
create or replace function public.school_term_report_sign(
 p_school uuid,p_report uuid,p_as text,p_actor uuid
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare r public.school_term_reports%rowtype; s public.school_staff_signatures%rowtype; snap jsonb;
begin
 select * into r from public.school_term_reports where school_id=p_school and id=p_report for update;
 if not found then raise exception 'Report not found'; end if;
 select * into s from public.school_staff_signatures where school_id=p_school and auth_user_id=p_actor;
 if not found then raise exception 'Add your e-signature first'; end if;
 snap:=jsonb_build_object('user_id',p_actor,'name',s.signer_name,'title',s.signer_title,
  'image',s.image_data,'signed_at',now());
 if p_as='teacher' then
  if not public.school_report_teacher_ok(p_school,r.class_id,p_actor)
  then raise exception 'Only a teacher of this class can sign as class teacher'; end if;
  if r.status not in ('draft','returned','submitted') then raise exception 'This report can no longer be signed by the class teacher'; end if;
  update public.school_term_reports set teacher_signature=snap,updated_at=now() where id=r.id;
 elsif p_as='headteacher' then
  if not public.school_report_allowed(p_school,p_actor,'reports.approve')
  then raise exception 'Only someone allowed to approve reports can sign as headteacher'; end if;
  if r.status not in ('submitted','reviewed','approved') then raise exception 'Only a report waiting for approval or approved can be signed by the headteacher'; end if;
  update public.school_term_reports set headteacher_signature=snap,updated_at=now() where id=r.id;
 else raise exception 'Choose who is signing'; end if;
 insert into public.school_report_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'term_report.signed',r.id,jsonb_build_object('as',p_as));
 return jsonb_build_object('id',r.id,'signed_as',p_as);
end $$;
revoke all on function public.school_term_report_sign(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.school_term_report_sign(uuid,uuid,text,uuid) to service_role;

-- Register the new tenant table with the purge manifest (read live, extended, never replaced from memory).
do $$
declare current_list text[]; merged text; want text[]:=array['school_staff_signatures'];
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

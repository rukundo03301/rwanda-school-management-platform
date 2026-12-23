-- Automatic school fees, students who study free, editing and removing a student, private candidates.
-- Every change is made by a named person with the right to make it, and is written to the audit log.
-- Nothing starts billing by itself for existing fees: a fee is automatic only when the school switches it on.
begin;

-- 1. Private candidates: their own kind of class.
alter table public.school_classes drop constraint if exists school_classes_level_band_chk;
alter table public.school_classes add constraint school_classes_level_band_chk
 check(level_band is null or level_band in ('nursery','primary','secondary','tvet','private','university'));
alter table public.school_requirement_items drop constraint if exists school_requirement_items_level_band_check;
alter table public.school_requirement_items add constraint school_requirement_items_level_band_check
 check(level_band in ('all','nursery','primary','secondary','tvet','private','university'));

-- A private candidate class writes its term reports in the format of what it studies (TSS, primary or secondary).
create or replace function public.school_report_band(p_band text,p_level text,p_name text) returns text
language sql immutable security invoker set search_path=pg_catalog,public as $$
 select case when p_band is distinct from 'private' then p_band
  when coalesce(p_name,'')||' '||coalesce(p_level,'') ~* '(\mL[1-7]|\mlevel ?[1-7]|\mTSS\M|\mTVET\M)' then 'tvet'
  when coalesce(p_name,'')||' '||coalesce(p_level,'') ~* '(\mP[1-6]|primary)' then 'primary'
  else 'secondary' end;
$$;
revoke all on function public.school_report_band(text,text,text) from public,anon,authenticated;
grant execute on function public.school_report_band(text,text,text) to service_role;
do $$ declare r record; def text; begin
 for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f' and (p.prosrc like '%c.level_band into yr,band%' or p.prosrc like '%cl.level_band into yr,band%') loop
  def:=replace(pg_get_functiondef(r.oid),'cl.level_band into yr,band','public.school_report_band(cl.level_band,cl.level,cl.name) into yr,band');
  def:=replace(def,',c.level_band into yr,band',',public.school_report_band(c.level_band,c.level,c.name) into yr,band');
  execute def;
 end loop;
end $$;

-- 2. New facts about a fee and about a student.
alter table public.school_fee_catalog add column if not exists auto_bill boolean not null default false;
alter table public.school_fee_catalog add column if not exists auto_by uuid references auth.users(id) on delete set null;
alter table public.school_students add column if not exists fees_free boolean not null default false;
alter table public.school_students add column if not exists fees_free_reason text;
alter table public.school_students add column if not exists fees_free_by uuid references auth.users(id) on delete set null;
alter table public.school_students add column if not exists fees_free_at timestamptz;
alter table public.school_students add column if not exists left_reason text;
alter table public.school_students add column if not exists left_by uuid references auth.users(id) on delete set null;
alter table public.school_students add column if not exists left_at timestamptz;

-- 3. The one place that makes automatic bills: for one fee, for one student, or both.
-- A bill that the system itself cancelled (the student changed class or left) comes back if it applies again.
create or replace function public.school_fee_auto_core(
 p_school uuid,p_fee uuid,p_student uuid,p_actor uuid
) returns integer language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare made integer;
begin
 with done as(
  insert into public.school_fee_invoices(school_id,fee_id,academic_year_id,class_id,student_id,
   category,description,term_label,amount_rwf,due_on,issued_by)
  select f.school_id,f.id,f.academic_year_id,e.class_id,e.student_id,
   f.category,f.label,f.term_label,f.amount_rwf,f.due_on,coalesce(p_actor,f.auto_by,f.created_by)
  from public.school_fee_catalog f
  join public.school_academic_years y on y.school_id=f.school_id and y.id=f.academic_year_id and y.status='current'
  join public.school_student_enrollments e on e.school_id=f.school_id and e.academic_year_id=f.academic_year_id and e.status='active'
  join public.school_classes c on c.school_id=e.school_id and c.id=e.class_id and c.status='active'
  join public.school_students st on st.school_id=e.school_id and st.id=e.student_id and st.status='active' and not st.fees_free
  where f.school_id=p_school and f.auto_bill and f.status='active'
   and (p_fee is null or f.id=p_fee) and (p_student is null or e.student_id=p_student)
   and (f.class_id is null or f.class_id=e.class_id)
  on conflict(school_id,student_id,fee_id) do update set status='issued',cancelled_at=null,cancelled_by=null,
   cancellation_reason=null,class_id=excluded.class_id,description=excluded.description,term_label=excluded.term_label,
   amount_rwf=excluded.amount_rwf,due_on=excluded.due_on,issued_at=now(),issued_by=excluded.issued_by
   where school_fee_invoices.status='cancelled' and school_fee_invoices.cancellation_reason like 'Automatic: %'
  returning id)
 select count(*) into made from done;
 if made>0 then
  insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
  select p_school,coalesce(p_actor,(select coalesce(f.auto_by,f.created_by) from public.school_fee_catalog f
    where f.school_id=p_school and f.auto_bill and f.status='active' order by f.created_at desc limit 1)),
   'invoice.auto_issued',coalesce(p_fee,p_student),jsonb_build_object('issued_count',made,'fee_id',p_fee,'student_id',p_student);
 end if;
 return made;
end $$;

-- A student who gets a class gets the automatic bills of that class, however they were enrolled.
create or replace function public.school_enrollment_auto_bill() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if new.status='active' then perform public.school_fee_auto_core(new.school_id,null,new.student_id,new.enrolled_by); end if;
 return null;
end $$;
drop trigger if exists school_enrollment_auto_bill on public.school_student_enrollments;
create trigger school_enrollment_auto_bill after insert on public.school_student_enrollments
 for each row execute function public.school_enrollment_auto_bill();

-- 4. Switch automatic billing on or off for one fee. On: everyone it applies to is billed now.
create or replace function public.school_fee_set_auto(
 p_school uuid,p_fee uuid,p_on boolean,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare made integer:=0;
begin
 if not (public.school_finance_has(p_school,p_actor,'fees.manage') and public.school_finance_has(p_school,p_actor,'invoices.issue'))
 then raise exception 'You need the rights to set fees and to bill students'; end if;
 update public.school_fee_catalog f set auto_bill=(p_on is true),auto_by=case when p_on is true then p_actor else f.auto_by end
 where f.school_id=p_school and f.id=p_fee and f.status='active'
  and exists(select 1 from public.school_academic_years y where y.school_id=p_school and y.id=f.academic_year_id and y.status='current');
 if not found then raise exception 'Active fee of the current school year not found'; end if;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id)
 values(p_school,p_actor,case when p_on is true then 'fee.automatic_on' else 'fee.automatic_off' end,p_fee);
 if p_on is true then made:=public.school_fee_auto_core(p_school,p_fee,null,p_actor); end if;
 return jsonb_build_object('automatic',p_on is true,'issued_count',made);
end $$;

-- 5. Change an automatic fee. Bills nobody has touched follow the new amount; a bill with a payment,
-- a waiver or its own amount stays as it is.
create or replace function public.school_fee_change_auto(
 p_school uuid,p_fee uuid,p_label text,p_amount bigint,p_due date,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare f public.school_fee_catalog%rowtype; yr public.school_academic_years%rowtype; moved uuid[]; kept integer;
begin
 if not (public.school_finance_has(p_school,p_actor,'fees.manage') and public.school_finance_has(p_school,p_actor,'invoices.issue'))
 then raise exception 'You need the rights to set fees and to bill students'; end if;
 select * into f from public.school_fee_catalog where school_id=p_school and id=p_fee and status='active' and auto_bill for update;
 if not found then raise exception 'Active automatic fee not found'; end if;
 select * into yr from public.school_academic_years where school_id=p_school and id=f.academic_year_id and status='current';
 if not found then raise exception 'This fee is not in the current school year'; end if;
 if length(btrim(coalesce(p_label,''))) not between 3 and 120 or p_amount is null or p_amount not between 1 and 1000000000000
  or p_due is null or p_due<yr.starts_on or p_due>yr.ends_on+180
 then raise exception 'Invalid fee description, amount or school-year due date'; end if;
 perform 1 from public.school_fee_invoices where school_id=p_school and fee_id=p_fee and status='issued' for update;
 with changed as(
  update public.school_fee_invoices i set description=btrim(p_label),amount_rwf=p_amount,due_on=p_due
  where i.school_id=p_school and i.fee_id=p_fee and i.status='issued'
   and i.amount_rwf=f.amount_rwf and i.description=f.label and i.due_on=f.due_on
   and not exists(select 1 from public.school_fee_payments p where p.school_id=p_school and p.invoice_id=i.id and p.status in ('pending','posted'))
   and not exists(select 1 from public.school_fee_credits c where c.school_id=p_school and c.invoice_id=i.id)
  returning i.student_id)
 select coalesce(array_agg(student_id),'{}') into moved from changed;
 select count(*) into kept from public.school_fee_invoices where school_id=p_school and fee_id=p_fee and status='issued' and not (student_id=any(moved));
 update public.school_fee_catalog set label=btrim(p_label),amount_rwf=p_amount,due_on=p_due where school_id=p_school and id=p_fee;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'fee.automatic_changed',p_fee,jsonb_build_object('bills_changed',cardinality(moved),'bills_kept',kept,
  'before',jsonb_build_object('label',f.label,'amount_rwf',f.amount_rwf,'due_on',f.due_on),
  'after',jsonb_build_object('label',btrim(p_label),'amount_rwf',p_amount,'due_on',p_due)));
 return jsonb_build_object('changed',cardinality(moved),'kept',kept,'students',to_jsonb(moved));
end $$;

-- 6. A student who studies free gets no automatic or whole-class bills. The owner decides and writes why.
create or replace function public.school_student_set_free(
 p_school uuid,p_student uuid,p_free boolean,p_reason text,p_clear boolean,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare st public.school_students%rowtype; inv record; remaining bigint; waived bigint:=0; waiting integer:=0; made integer:=0;
begin
 if not public.school_finance_is_owner(p_school,p_actor)
 then raise exception 'Only the school owner can let a student study free'; end if;
 select * into st from public.school_students where school_id=p_school and id=p_student and status='active' for update;
 if not found then raise exception 'Student not found'; end if;
 if p_free is true and length(btrim(coalesce(p_reason,''))) not between 8 and 400
 then raise exception 'Write why this student studies free (at least 8 letters)'; end if;
 update public.school_students set fees_free=(p_free is true),
  fees_free_reason=case when p_free is true then btrim(p_reason) end,
  fees_free_by=case when p_free is true then p_actor end,fees_free_at=case when p_free is true then now() end
 where school_id=p_school and id=p_student;
 if p_free is true and p_clear is true then
  for inv in select id from public.school_fee_invoices where school_id=p_school and student_id=p_student and status='issued' order by issued_at for update loop
   if exists(select 1 from public.school_fee_payments where school_id=p_school and invoice_id=inv.id and status='pending')
   then waiting:=waiting+1; continue; end if;
   remaining:=public.school_finance_remaining(p_school,inv.id);
   if remaining>0 then
    insert into public.school_fee_credits(school_id,invoice_id,amount_rwf,reason,approved_by)
    values(p_school,inv.id,remaining,'Studies free: '||btrim(p_reason),p_actor);
    waived:=waived+remaining;
   end if;
  end loop;
 end if;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,case when p_free is true then 'student.fees_free_on' else 'student.fees_free_off' end,p_student,
  jsonb_build_object('reason',case when p_free is true then btrim(p_reason) else st.fees_free_reason end,'waived_rwf',waived));
 if p_free is not true then made:=public.school_fee_auto_core(p_school,null,p_student,p_actor); end if;
 return jsonb_build_object('free',p_free is true,'waived_rwf',waived,'waiting',waiting,'issued_count',made);
end $$;

-- Billing a whole class leaves out students who study free.
create or replace function public.school_fee_issue_class_invoices(
 p_school uuid,p_fee uuid,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare fee public.school_fee_catalog%rowtype;
        issued_count bigint;
begin
 if not public.school_finance_has(p_school,p_actor,'invoices.issue')
 then raise exception 'Invoice issuance permission required'; end if;
 select * into fee from public.school_fee_catalog
 where school_id=p_school and id=p_fee and status='active' for share;
 if not found then raise exception 'Active fee not found'; end if;
 if not exists(select 1 from public.school_academic_years
  where school_id=p_school and id=fee.academic_year_id and status='current')
 then raise exception 'Fees may only be issued for the current academic year'; end if;
 with eligible as(
  select e.student_id,e.class_id from public.school_student_enrollments e
  join public.school_students st on st.school_id=e.school_id and st.id=e.student_id
   and st.status='active' and not st.fees_free
  join public.school_classes c on c.school_id=e.school_id and c.id=e.class_id
   and c.academic_year_id=e.academic_year_id and c.status='active'
  where e.school_id=p_school and e.academic_year_id=fee.academic_year_id
   and e.status='active' and (fee.class_id is null or e.class_id=fee.class_id)
 ), inserted as(
  insert into public.school_fee_invoices(school_id,fee_id,academic_year_id,
   class_id,student_id,category,description,term_label,amount_rwf,due_on,issued_by)
  select p_school,fee.id,fee.academic_year_id,e.class_id,e.student_id,
    fee.category,fee.label,fee.term_label,fee.amount_rwf,fee.due_on,p_actor
  from eligible e
  on conflict(school_id,student_id,fee_id) do nothing
  returning id
 )
 select count(*) into issued_count from inserted;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'invoice.batch_issued',fee.id,
  jsonb_build_object('issued_count',issued_count,'fee_label',fee.label));
 return jsonb_build_object('issued_count',issued_count,'currency','RWF');
end;
$$;

-- 7. Bills of a student that nobody has paid, waived or claimed yet, cancelled by the system with a reason.
create or replace function public.school_fee_cancel_untouched(
 p_school uuid,p_student uuid,p_class uuid,p_reason text,p_actor uuid
) returns integer language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare n integer;
begin
 with gone as(
  update public.school_fee_invoices i set status='cancelled',cancelled_at=now(),cancelled_by=p_actor,cancellation_reason='Automatic: '||p_reason
  where i.school_id=p_school and i.student_id=p_student and i.status='issued'
   and (p_class is null or exists(select 1 from public.school_fee_catalog f where f.school_id=p_school and f.id=i.fee_id and f.auto_bill and f.class_id=p_class))
   and not exists(select 1 from public.school_fee_payments p where p.school_id=p_school and p.invoice_id=i.id and p.status in ('pending','posted'))
   and not exists(select 1 from public.school_fee_credits c where c.school_id=p_school and c.invoice_id=i.id)
  returning i.id)
 select count(*) into n from gone;
 return n;
end $$;

-- 8. Edit a student: names, date of birth and class of the current school year.
create or replace function public.school_student_edit(
 p_school uuid,p_student uuid,p_first text,p_last text,p_dob date,p_class uuid,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare st public.school_students%rowtype; cl public.school_classes%rowtype; en public.school_student_enrollments%rowtype;
 yr uuid; n integer; gone integer:=0; made integer:=0; moved boolean:=false;
begin
 if not public.school_admissions_actor_allowed(p_school,p_actor,'enrollments.manage')
 then raise exception 'You need the right to manage enrolled students'; end if;
 if length(btrim(coalesce(p_first,''))) not between 1 and 90 or length(btrim(coalesce(p_last,''))) not between 1 and 90
 then raise exception 'Write the first name and the last name'; end if;
 if p_dob is not null and (p_dob>current_date or p_dob<date '1900-01-01') then raise exception 'Student birth date invalid'; end if;
 select * into st from public.school_students where school_id=p_school and id=p_student and status='active' for update;
 if not found then raise exception 'Student not found'; end if;
 update public.school_students set first_name=btrim(p_first),last_name=btrim(p_last),date_of_birth=p_dob where school_id=p_school and id=p_student;
 if p_class is not null then
  select id into yr from public.school_academic_years where school_id=p_school and status='current';
  select * into cl from public.school_classes where school_id=p_school and id=p_class and academic_year_id=yr and status='active' for update;
  if not found then raise exception 'Choose a class of the current school year'; end if;
  select * into en from public.school_student_enrollments where school_id=p_school and student_id=p_student and academic_year_id=yr for update;
  if en.id is null or en.class_id<>p_class or en.status<>'active' then
   if cl.capacity is not null then
    select count(*) into n from public.school_student_enrollments where school_id=p_school and class_id=p_class and status='active';
    if n>=cl.capacity then raise exception 'This class is already full'; end if;
   end if;
   moved:=true;
   if en.id is null then
    insert into public.school_student_enrollments(school_id,student_id,academic_year_id,class_id,enrolled_by)
    values(p_school,p_student,yr,p_class,p_actor);
   else
    update public.school_student_enrollments set class_id=p_class,status='active' where school_id=p_school and id=en.id;
    if en.class_id<>p_class then gone:=public.school_fee_cancel_untouched(p_school,p_student,en.class_id,'student moved to another class',p_actor); end if;
    made:=public.school_fee_auto_core(p_school,null,p_student,p_actor);
   end if;
  end if;
 end if;
 insert into public.school_admissions_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'student.edited',p_student,jsonb_build_object(
  'before',jsonb_build_object('first_name',st.first_name,'last_name',st.last_name,'date_of_birth',st.date_of_birth,'class_id',en.class_id),
  'after',jsonb_build_object('first_name',btrim(p_first),'last_name',btrim(p_last),'date_of_birth',p_dob,'class_id',coalesce(p_class,en.class_id))));
 return jsonb_build_object('moved',moved,'bills_cancelled',gone,'bills_added',made);
end $$;

-- 9. Remove a student from the school's lists, and bring them back. Marks, reports, payments and receipts are kept.
create or replace function public.school_student_remove(
 p_school uuid,p_student uuid,p_reason text,p_cancel_bills boolean,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare gone integer:=0; owed integer;
begin
 if not public.school_admissions_actor_allowed(p_school,p_actor,'enrollments.manage')
 then raise exception 'You need the right to manage enrolled students'; end if;
 if length(btrim(coalesce(p_reason,''))) not between 8 and 400
 then raise exception 'Write why this student is removed (at least 8 letters)'; end if;
 if p_cancel_bills is true and not public.school_finance_is_owner(p_school,p_actor)
 then raise exception 'Only the school owner can cancel the unpaid bills'; end if;
 update public.school_students set status='inactive',left_reason=btrim(p_reason),left_by=p_actor,left_at=now()
 where school_id=p_school and id=p_student and status='active';
 if not found then raise exception 'Student not found'; end if;
 update public.school_student_enrollments e set status='withdrawn' where e.school_id=p_school and e.student_id=p_student and e.status='active'
  and exists(select 1 from public.school_academic_years y where y.school_id=p_school and y.id=e.academic_year_id and y.status='current');
 update public.school_student_accounts set active=false where school_id=p_school and student_id=p_student;
 if p_cancel_bills is true then gone:=public.school_fee_cancel_untouched(p_school,p_student,null,'student left the school',p_actor); end if;
 select count(*) into owed from public.school_fee_invoices i where i.school_id=p_school and i.student_id=p_student and i.status='issued'
  and public.school_finance_remaining(p_school,i.id)>0;
 insert into public.school_admissions_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'student.removed',p_student,jsonb_build_object('reason',btrim(p_reason),'bills_cancelled',gone,'bills_still_owed',owed));
 return jsonb_build_object('removed',true,'bills_cancelled',gone,'bills_still_owed',owed);
end $$;

create or replace function public.school_student_restore(
 p_school uuid,p_student uuid,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare back integer; made integer; placed integer;
begin
 if not public.school_admissions_actor_allowed(p_school,p_actor,'enrollments.manage')
 then raise exception 'You need the right to manage enrolled students'; end if;
 update public.school_students set status='active',left_reason=null,left_by=null,left_at=null
 where school_id=p_school and id=p_student and status='inactive';
 if not found then raise exception 'Removed student not found'; end if;
 update public.school_student_enrollments e set status='active' where e.school_id=p_school and e.student_id=p_student and e.status='withdrawn'
  and exists(select 1 from public.school_academic_years y where y.school_id=p_school and y.id=e.academic_year_id and y.status='current')
  and exists(select 1 from public.school_classes c where c.school_id=p_school and c.id=e.class_id and c.status='active');
 get diagnostics placed=row_count;
 update public.school_student_accounts set active=true where school_id=p_school and student_id=p_student;
 update public.school_fee_invoices set status='issued',cancelled_at=null,cancelled_by=null,cancellation_reason=null
 where school_id=p_school and student_id=p_student and status='cancelled' and cancellation_reason='Automatic: student left the school';
 get diagnostics back=row_count;
 made:=public.school_fee_auto_core(p_school,null,p_student,p_actor);
 insert into public.school_admissions_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'student.restored',p_student,jsonb_build_object('bills_back',back,'bills_added',made));
 return jsonb_build_object('restored',true,'bills_back',back,'bills_added',made,'has_class',placed>0);
end $$;

-- 10. Take away a class nobody is in. It is hidden, not deleted, so old marks and bills keep their class.
create or replace function public.school_class_remove(p_school uuid,p_class uuid) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare c public.school_classes%rowtype;
begin
 select * into c from public.school_classes where school_id=p_school and id=p_class and status='active' for update;
 if not found then raise exception 'Class not found'; end if;
 if exists(select 1 from public.school_student_enrollments where school_id=p_school and class_id=p_class and status='active')
 then raise exception 'This class still has students. Move them to another class first'; end if;
 if exists(select 1 from public.school_teacher_assignments where school_id=p_school and class_id=p_class and active)
 then raise exception 'A teacher is still assigned to this class. Remove the teacher first'; end if;
 update public.school_classes set status='inactive' where school_id=p_school and id=p_class;
 return jsonb_build_object('id',c.id,'name',c.name,'level_band',c.level_band);
end $$;

-- Only the server may call these.
do $$ declare fn text; begin
 foreach fn in array array['school_fee_auto_core(uuid,uuid,uuid,uuid)','school_enrollment_auto_bill()','school_fee_set_auto(uuid,uuid,boolean,uuid)',
  'school_fee_change_auto(uuid,uuid,text,bigint,date,uuid)','school_student_set_free(uuid,uuid,boolean,text,boolean,uuid)',
  'school_fee_issue_class_invoices(uuid,uuid,uuid)','school_fee_cancel_untouched(uuid,uuid,uuid,text,uuid)',
  'school_student_edit(uuid,uuid,text,text,date,uuid,uuid)','school_student_remove(uuid,uuid,text,boolean,uuid)','school_student_restore(uuid,uuid,uuid)','school_class_remove(uuid,uuid)'] loop
  execute 'revoke all on function public.'||fn||' from public,anon,authenticated';
  execute 'grant execute on function public.'||fn||' to service_role';
 end loop;
end $$;
notify pgrst,'reload schema';
commit;

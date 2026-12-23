-- Edit saved fee records from the student's page.
--  * A payment still waiting for approval can be edited by the person who recorded it, or the owner.
--    A payment reported by a parent is never edited: approve it or reject it.
--  * An approved payment is never changed. The owner corrects it: the old one is reversed (its receipt
--    is voided) and a new one is recorded and approved, all together or not at all.
--  * A bill can be edited by the owner while it has no payment, no waiting payment and no waiver.
-- Every change writes the old and new values to school_finance_audit.
begin;

-- A reversed payment no longer holds its MoMo or bank number, so the corrected payment can use it.
alter table public.school_fee_payments
 drop constraint school_fee_payments_school_id_method_reference_key;
create unique index school_fee_payments_live_reference_key
 on public.school_fee_payments(school_id,method,reference) where status<>'reversed';

create or replace function public.school_fee_submit_payment(
 p_school uuid,p_invoice uuid,p_amount bigint,p_method text,
 p_reference text,p_paid date,p_note text,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare inv public.school_fee_invoices%rowtype;
        user_source text;
        pay_id uuid;
begin
 select * into inv from public.school_fee_invoices
 where school_id=p_school and id=p_invoice and status='issued' for share;
 if not found then raise exception 'Issued school invoice not found'; end if;
 if public.school_finance_has(p_school,p_actor,'payments.record') then
  user_source:='school_operator';
 elsif public.school_finance_parent_link(p_school,p_actor,inv.student_id) then
  user_source:='guardian_claim';
 else raise exception 'Only authorized school cashier or linked guardian can report a payment';
 end if;
 if p_amount not between 1 and inv.amount_rwf
  or p_method not in ('mtn_momo','airtel_money','bank_transfer','cash','other')
  or length(btrim(coalesce(p_reference,''))) not between 4 and 120
  or length(coalesce(p_note,''))>500
  or p_paid is null or p_paid>(now() at time zone 'Africa/Kigali')::date
  or p_paid < (now() at time zone 'Africa/Kigali')::date-365
 then raise exception 'Invalid amount, method, reference or payment date'; end if;
 if user_source='guardian_claim' and p_method in ('cash','other')
 then raise exception 'Guardian can only report an electronic or bank transfer reference'; end if;
 if user_source='guardian_claim' and (select count(*)
  from public.school_fee_payments where school_id=p_school
   and proposed_by=p_actor and proposed_at>now()-interval '1 hour')>=5
 then raise exception 'Too many payment claims; contact the school'; end if;
 insert into public.school_fee_payments(school_id,invoice_id,amount_rwf,
  method,reference,paid_on,source,payer_note,proposed_by)
 values(p_school,p_invoice,p_amount,p_method,btrim(p_reference),p_paid,
  user_source,coalesce(p_note,''),p_actor)
 on conflict(school_id,method,reference) where status<>'reversed' do nothing returning id into pay_id;
 if pay_id is null
 then raise exception 'Payment reference already exists in this school for this method'; end if;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'payment.reported',pay_id,
  jsonb_build_object('source',user_source,'method',p_method,
   'amount_rwf',p_amount));
 return jsonb_build_object('id',pay_id,'status','pending',
  'confirmed',false,'currency','RWF');
end;
$$;

create or replace function public.school_fee_edit_payment(
 p_school uuid,p_payment uuid,p_amount bigint,p_method text,
 p_reference text,p_paid date,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare pay public.school_fee_payments%rowtype;
        inv public.school_fee_invoices%rowtype;
begin
 if not public.school_finance_has(p_school,p_actor,'payments.record')
 then raise exception 'Payment recording permission required'; end if;
 select * into pay from public.school_fee_payments
 where school_id=p_school and id=p_payment for update;
 if not found then raise exception 'Payment not found'; end if;
 if pay.status<>'pending'
 then raise exception 'Only a payment waiting for approval can be edited'; end if;
 if pay.source<>'school_operator'
 then raise exception 'A payment reported by a parent cannot be edited. Approve it or reject it'; end if;
 if pay.proposed_by<>p_actor and not public.school_finance_is_owner(p_school,p_actor)
 then raise exception 'Only the person who recorded this payment, or the school owner, can edit it'; end if;
 select * into inv from public.school_fee_invoices
 where school_id=p_school and id=pay.invoice_id and status='issued' for share;
 if not found then raise exception 'Issued school invoice not found'; end if;
 if p_amount is null or p_amount not between 1 and inv.amount_rwf
  or p_method is null or p_method not in ('mtn_momo','airtel_money','bank_transfer','cash','other')
  or length(btrim(coalesce(p_reference,''))) not between 4 and 120
  or p_paid is null or p_paid>(now() at time zone 'Africa/Kigali')::date
  or p_paid < (now() at time zone 'Africa/Kigali')::date-365
 then raise exception 'Invalid amount, method, reference or payment date'; end if;
 begin
  update public.school_fee_payments set amount_rwf=p_amount,method=p_method,
   reference=btrim(p_reference),paid_on=p_paid
  where school_id=p_school and id=p_payment;
 exception when unique_violation then
  raise exception 'Payment reference already exists in this school for this method';
 end;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'payment.edited',p_payment,jsonb_build_object(
  'before',jsonb_build_object('amount_rwf',pay.amount_rwf,'method',pay.method,
   'reference',pay.reference,'paid_on',pay.paid_on),
  'after',jsonb_build_object('amount_rwf',p_amount,'method',p_method,
   'reference',btrim(p_reference),'paid_on',p_paid)));
 return jsonb_build_object('id',p_payment,'status','pending','currency','RWF');
end;
$$;

create or replace function public.school_fee_correct_payment(
 p_school uuid,p_payment uuid,p_amount bigint,p_method text,p_reference text,
 p_paid date,p_evidence text,p_reason text,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare pay public.school_fee_payments%rowtype;
        fresh uuid;
        posted jsonb;
begin
 if not public.school_finance_is_owner(p_school,p_actor)
 then raise exception 'Only the school owner can correct an approved payment'; end if;
 if length(btrim(coalesce(p_reason,''))) not between 15 and 500
 then raise exception 'Explain what was wrong (15 to 500 characters)'; end if;
 select * into pay from public.school_fee_payments
 where school_id=p_school and id=p_payment and status='posted' for update;
 if not found then raise exception 'Approved payment not found'; end if;
 perform public.school_fee_reverse_payment(p_school,p_payment,p_reason,p_actor);
 fresh:=(public.school_fee_submit_payment(p_school,pay.invoice_id,p_amount,p_method,
  p_reference,p_paid,'',p_actor)->>'id')::uuid;
 posted:=public.school_fee_post_payment(p_school,fresh,p_evidence,p_reason,p_actor);
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'payment.corrected',fresh,jsonb_build_object(
  'replaces',p_payment,'reason',btrim(p_reason),
  'before',jsonb_build_object('amount_rwf',pay.amount_rwf,'method',pay.method,
   'reference',pay.reference,'paid_on',pay.paid_on),
  'after',jsonb_build_object('amount_rwf',p_amount,'method',p_method,
   'reference',btrim(p_reference),'paid_on',p_paid)));
 return posted||jsonb_build_object('id',fresh,'replaces',p_payment);
end;
$$;

create or replace function public.school_fee_edit_invoice(
 p_school uuid,p_invoice uuid,p_description text,p_amount bigint,p_due date,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare inv public.school_fee_invoices%rowtype;
        yr public.school_academic_years%rowtype;
begin
 if not public.school_finance_is_owner(p_school,p_actor)
 then raise exception 'Only the school owner can edit a bill'; end if;
 select * into inv from public.school_fee_invoices
 where school_id=p_school and id=p_invoice and status='issued' for update;
 if not found then raise exception 'Issued invoice not found'; end if;
 if exists(select 1 from public.school_fee_payments
  where school_id=p_school and invoice_id=p_invoice and status in ('pending','posted'))
  or exists(select 1 from public.school_fee_credits
   where school_id=p_school and invoice_id=p_invoice)
 then raise exception 'This bill already has a payment, so it cannot be edited'; end if;
 select * into yr from public.school_academic_years
 where school_id=p_school and id=inv.academic_year_id;
 if length(btrim(coalesce(p_description,''))) not between 3 and 120
  or p_amount is null or p_amount not between 1 and 1000000000000
  or p_due is null or (p_due<>inv.due_on and (p_due<yr.starts_on or p_due>yr.ends_on+180))
 then raise exception 'Invalid fee description, amount or school-year due date'; end if;
 update public.school_fee_invoices set description=btrim(p_description),
  amount_rwf=p_amount,due_on=p_due
 where school_id=p_school and id=p_invoice;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,metadata)
 values(p_school,p_actor,'invoice.edited',p_invoice,jsonb_build_object(
  'number',inv.invoice_number,
  'before',jsonb_build_object('description',inv.description,'amount_rwf',inv.amount_rwf,'due_on',inv.due_on),
  'after',jsonb_build_object('description',btrim(p_description),'amount_rwf',p_amount,'due_on',p_due)));
 return jsonb_build_object('id',p_invoice,'number',inv.invoice_number,'currency','RWF');
end;
$$;

revoke all on function public.school_fee_submit_payment(uuid,uuid,bigint,text,text,date,text,uuid) from public,anon,authenticated;
revoke all on function public.school_fee_edit_payment(uuid,uuid,bigint,text,text,date,uuid) from public,anon,authenticated;
revoke all on function public.school_fee_correct_payment(uuid,uuid,bigint,text,text,date,text,text,uuid) from public,anon,authenticated;
revoke all on function public.school_fee_edit_invoice(uuid,uuid,text,bigint,date,uuid) from public,anon,authenticated;
grant execute on function public.school_fee_submit_payment(uuid,uuid,bigint,text,text,date,text,uuid) to service_role;
grant execute on function public.school_fee_edit_payment(uuid,uuid,bigint,text,text,date,uuid) to service_role;
grant execute on function public.school_fee_correct_payment(uuid,uuid,bigint,text,text,date,text,text,uuid) to service_role;
grant execute on function public.school_fee_edit_invoice(uuid,uuid,text,bigint,date,uuid) to service_role;
commit;

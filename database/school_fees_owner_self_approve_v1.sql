-- The school owner may approve a payment they recorded for the school themselves.
-- Everyone else still needs a second person, and a payment reported by a parent can never be
-- approved by the person who reported it. The 15 to 500 character note is still required, and
-- the finance audit marks these approvals with approved_own_entry = true.
create or replace function public.school_fee_post_payment(
 p_school uuid,p_payment uuid,p_evidence text,p_review text,p_actor uuid
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare payment public.school_fee_payments%rowtype;
        inv public.school_fee_invoices%rowtype;
        available bigint;
        receipt_id uuid;
        receipt_no text;
        own_entry boolean;
begin
 if not public.school_finance_has(p_school,p_actor,'payments.approve')
 then raise exception 'Payment review privilege required'; end if;
 if p_evidence not in ('provider_statement','bank_statement','cash_count','other')
   or length(btrim(coalesce(p_review,''))) not between 15 and 500
 then raise exception 'An independent evidence type and detailed review note are required'; end if;
 select * into payment from public.school_fee_payments
 where school_id=p_school and id=p_payment and status='pending' for update;
 if not found then raise exception 'Pending payment not found'; end if;
 own_entry:=payment.proposed_by=p_actor;
 if own_entry and not (payment.source='school_operator'
   and public.school_finance_is_owner(p_school,p_actor))
 then raise exception 'The person submitting a payment cannot approve their own claim'; end if;
 select * into inv from public.school_fee_invoices
 where school_id=p_school and id=payment.invoice_id and status='issued' for update;
 if not found then raise exception 'Invoice is not open'; end if;
 available:=public.school_finance_remaining(p_school,inv.id);
 if payment.amount_rwf>available
 then raise exception 'Payment exceeds invoice balance; resolve overpayment separately'; end if;
 update public.school_fee_payments set status='posted',reviewed_by=p_actor,
  reviewed_at=now(),review_evidence=p_evidence,review_note=btrim(p_review)
 where school_id=p_school and id=p_payment;
 insert into public.school_fee_receipts(school_id,payment_id,invoice_id,
  amount_rwf,issued_by)
 values(p_school,p_payment,inv.id,payment.amount_rwf,p_actor)
 returning id,receipt_number into receipt_id,receipt_no;
 insert into public.school_finance_audit(school_id,actor_id,event,resource_id,
  metadata)
 values(p_school,p_actor,'payment.approved',p_payment,
  jsonb_build_object('receipt_id',receipt_id,'amount_rwf',payment.amount_rwf,
   'evidence_type',p_evidence,'approved_own_entry',own_entry));
 return jsonb_build_object('posted',true,'receipt_id',receipt_id,
  'receipt_number',receipt_no,'currency','RWF');
end;
$$;

revoke all on function public.school_fee_post_payment(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.school_fee_post_payment(uuid,uuid,text,text,uuid) to service_role;

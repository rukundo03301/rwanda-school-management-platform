import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {billChangedText,correctedText} from "../lib/family-notices.mjs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const db=read("../database/school_fees_edit_v1.sql");
const api=read("../app/api/school/[code]/fees/route.js");
const records=read("../app/api/school/[code]/student-records/route.js");
const page=read("../app/s/[code]/students/StudentRecords.jsx");
const fn=name=>db.slice(db.indexOf("function public."+name+"("),db.indexOf("$$;",db.indexOf("function public."+name+"(")));

test("a waiting payment is edited only by its recorder or the owner, never a parent's claim",()=>{
 const f=fn("school_fee_edit_payment");
 assert.match(f,/pay\.status<>'pending'/);
 assert.match(f,/pay\.source<>'school_operator'/);
 assert.match(f,/pay\.proposed_by<>p_actor and not public\.school_finance_is_owner/);
 assert.match(f,/'payment\.edited'/);assert.match(f,/'before'/);
});
test("an approved payment is corrected by the owner: reversed and replaced in one step",()=>{
 const f=fn("school_fee_correct_payment");
 assert.match(f,/not public\.school_finance_is_owner/);
 const a=f.indexOf("school_fee_reverse_payment("),b=f.indexOf("school_fee_submit_payment("),c=f.indexOf("school_fee_post_payment(");
 assert.ok(a>0&&b>a&&c>b);
 assert.doesNotMatch(f,/update public\.school_fee_payments/);
 assert.match(db,/where status<>'reversed'/);
});
test("a bill is edited only by the owner while nothing was paid, waiting or waived on it",()=>{
 const f=fn("school_fee_edit_invoice");
 assert.match(f,/not public\.school_finance_is_owner/);
 assert.match(f,/status in \('pending','posted'\)/);
 assert.match(f,/school_fee_credits/);assert.match(f,/'invoice\.edited'/);
});
test("the new functions are server-only",()=>{
 for(const n of ["edit_payment","correct_payment","edit_invoice"]){
  assert.match(db,new RegExp("revoke all on function public\\.school_fee_"+n+"\\("));
  assert.match(db,new RegExp("grant execute on function public\\.school_fee_"+n+"\\([^;]*to service_role"));}
});
test("a reviewer cannot approve an amount that was edited after they opened it",()=>{
 assert.match(api,/This payment was edited after you opened it/);
 assert.match(read("../app/s/[code]/fees/SchoolFees.jsx"),/amount:form\.payment\.amount_rwf,reference:form\.payment\.reference/);
});
test("the student page shows part paid, prints receipts and offers Edit and Correct",()=>{
 assert.match(page,/Part paid/);assert.match(page,/Print receipt/);
 assert.match(page,/tab=receipts&receipt="\+p\.receiptId/);
 assert.match(page,/payment\.correct/);assert.match(page,/invoice\.edit/);
 assert.match(records,/canCorrect:p\.status==="posted"&&ctx\.owner/);
});
test("parents are told in plain words",()=>{
 assert.equal(billChangedText("A B","Meals",5000,"2026-12-31"),"Bill changed for A B: Meals is now 5,000 RWF, due 31/12/2026. See Fees on your parent page for details.");
 assert.match(correctedText("A B",119000,"School fees","RW-RCT-1",81000),/119,000 RWF.*New receipt RW-RCT-1 replaces the old one\. Still to pay: 81,000 RWF\./);
});

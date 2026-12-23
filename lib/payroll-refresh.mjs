// The sums behind a month's salaries. A person's pay is
//   salary + bonus + money to pay back - canteen, advances and other items - typed deductions.
export const ITEM_KINDS=[["canteen","Canteen",-1],["reimbursement","Money to pay back",1],["advance","Salary advance",-1],["other","Other deduction",-1]];
const n=v=>Number(v||0);
export const netOf=l=>n(l.base_rwf)+n(l.bonus_rwf)+n(l.reimburse_rwf)-n(l.deductions_rwf)-n(l.charges_rwf);
export function itemTotals(items){
 const by=new Map();
 for(const i of items||[]){const t=by.get(i.auth_user_id)||{reimburse:0,charges:0,canteen:0},a=n(i.amount_rwf);
  if(i.kind==="reimbursement")t.reimburse+=a;else{t.charges+=a;if(i.kind==="canteen")t.canteen+=a;}by.set(i.auth_user_id,t);}
 return by;
}

// What must change on a prepared payroll so it matches Salary setup and the month's items today:
// people to add, lines to change, people to take off. Typed bonuses and deductions are kept.
// "short" names people whose deductions are more than their pay.
export function payrollChanges(pay,people,lines,items=[]){
 const here=new Map(people.map(p=>[p.id,p])),onRun=new Map(lines.map(l=>[l.auth_user_id,l])),payBy=new Map(pay.map(x=>[x.auth_user_id,x])),extra=itemTotals(items);
 const due=[...here.keys()].filter(id=>n(payBy.get(id)?.monthly_salary_rwf)>0||extra.get(id)?.reimburse>0);
 const add=[],change=[],short=[];
 for(const id of due){
  const x=payBy.get(id),e=extra.get(id)||{reimburse:0,charges:0},l=onRun.get(id);
  const sums={base_rwf:n(x?.monthly_salary_rwf),reimburse_rwf:e.reimburse,charges_rwf:e.charges};
  if(l&&n(l.base_rwf)===sums.base_rwf&&n(l.reimburse_rwf)===sums.reimburse_rwf&&n(l.charges_rwf)===sums.charges_rwf)continue;
  const net=netOf({...sums,bonus_rwf:l?.bonus_rwf,deductions_rwf:l?.deductions_rwf});
  if(net<0){short.push(here.get(id).name);continue;}
  const row={job_title:x?.job_title||"",...sums,net_rwf:net};
  if(l)change.push({id:l.id,auth_user_id:id,...row});else add.push({auth_user_id:id,name:here.get(id).name.slice(0,160),...row});
 }
 const keep=new Set(due);
 return {add,change,remove:lines.filter(l=>!keep.has(l.auth_user_id)).map(l=>l.id),short};
}

// One row per person for the salary list of a month, prepared or not.
export function payRows(staff,run,items){
 const extra=itemTotals(items),lineBy=new Map((run?.lines||[]).map(l=>[l.auth_user_id,l])),itemsOf=id=>(items||[]).filter(i=>i.auth_user_id===id);
 const row=(id,name,s)=>{
  const l=lineBy.get(id),e=extra.get(id)||{reimburse:0,charges:0,canteen:0},base=l?n(l.base_rwf):s?.pay?.active===false?0:n(s?.pay?.monthly_salary_rwf);
  const r={id,name,staff:s||null,line:l||null,items:itemsOf(id),job:l?.job_title||s?.pay?.job_title||"",method:s?.pay?.payment_method||"",account:s?.pay?.account_number||"",accountName:s?.pay?.account_name||"",
   base,bonus:n(l?.bonus_rwf),reimburse:l?n(l.reimburse_rwf):e.reimburse,canteen:e.canteen,other:(l?n(l.charges_rwf):e.charges)-e.canteen+n(l?.deductions_rwf)};
  r.net=l?n(l.net_rwf):base+r.reimburse-e.charges;
  r.counts=!run||!!l;r.noSalary=!l&&!base;
  // Prepared before the salary was changed: "Update this month" brings it in.
  r.old=run?.status==="draft"&&(l?s?.pay&&(s.pay.active===false?0:n(s.pay.monthly_salary_rwf))!==base:base>0||r.reimburse>0);
  return r;};
 const rows=staff.filter(s=>!run||run.status==="draft"||lineBy.has(s.id)).map(s=>row(s.id,s.name,s));
 const known=new Set(staff.map(s=>s.id));
 for(const l of run?.lines||[])if(!known.has(l.auth_user_id))rows.push(row(l.auth_user_id,l.name,null));
 return rows.sort((a,b)=>a.name.localeCompare(b.name));
}

import {schoolFinanceContext} from "../../../../../lib/school-fees.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
import {payrollChanges,netOf,ITEM_KINDS} from "../../../../../lib/payroll-refresh.mjs";
import {isBuiltInType,customIdOf,customKey,cleanTypeName} from "../../../../../lib/expense-types.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"no-store"};
const METHODS=["mtn_momo","airtel_money","bank_transfer","cash","other"];
const text=(v,max,min=0,label="text")=>{const t=typeof v==="string"?v.trim():"";if(t.length<min||t.length>max)throw new ApiError(400,"Please check the "+label);return t;};
const rwf=(v,label,{min=1,max=1e12}={})=>{const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)throw new ApiError(400,"Enter "+label+" as whole Rwandan francs");return n;};
const day=(v,label)=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v)))throw new ApiError(400,"Choose a valid "+label);return v;};
const monthText=v=>{const t=String(v||"");if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(t))throw new ApiError(400,"Choose the month to pay");return t;};
const monthOf=d=>String(d).slice(0,7);
const ALREADY={draft:"This month is already prepared. Choose that month at the top and press Update this month to add new salaries.",
 approved:"The salaries of this month are already approved. Choose that month at the top to pay them.",
 paid:"The salaries of this month are already paid."};

// Who can do what. The owner can do everything. Staff or principals with finance rights:
// finance.read sees the money pages, payments.record records expenses and prepares payroll.
// Only the owner approves expenses, sets salaries and approves payroll.
function can(ctx){
 const r=new Set(ctx.rights);
 return {owner:ctx.owner,read:ctx.owner||r.has("finance.read"),record:ctx.owner||r.has("payments.record")};
}
async function staffList(db,school){
 const ms=await checked(db.from("school_memberships").select("auth_user_id,role").eq("school_id",school.id).eq("active",true).in("role",["teacher","staff","school_admin"]).limit(400));
 const ids=[...new Set(ms.map(m=>m.auth_user_id))];
 return Promise.all(ids.map(async id=>{
  const {data}=await db.auth.admin.getUserById(id);const u=data?.user;const m=u?.user_metadata||{};
  return {id,name:String(m.display_name||m.full_name||"").trim()||u?.email||"Staff member",email:u?.email||"",roles:ms.filter(x=>x.auth_user_id===id).map(x=>x.role)};
 }));
}

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const ctx=await schoolFinanceContext(request,code);
  const {db,school}=ctx;const p=can(ctx);
  if(!p.read)throw new ApiError(403,"Money and profit pages need finance rights");
  const url=new URL(request.url);
  const from=/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from")||"")?url.searchParams.get("from"):(ctx.year?.starts_on||new Date().getFullYear()+"-01-01");
  const to=/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("to")||"")?url.searchParams.get("to"):(ctx.year?.ends_on||new Date().getFullYear()+"-12-31");
  if(from>to)throw new ApiError(400,"The start date must be before the end date");
  if(Date.parse(to)-Date.parse(from)>6*366*864e5)throw new ApiError(400,"Choose a period of 6 years or less");
  const [expenses,pay,runs,payments,people,customTypes,years,terms,payItems]=await Promise.all([
   checked(db.from("school_expenses").select("id,category,title,amount_rwf,spent_on,paid_to,method,reference,notes,status,recorded_by,decided_at,decision_note,created_at").eq("school_id",school.id).gte("spent_on",from).lte("spent_on",to).order("spent_on",{ascending:false}).limit(2000)),
   checked(db.from("school_staff_pay").select("auth_user_id,job_title,monthly_salary_rwf,pay_day,payment_method,account_number,account_name,active,updated_at").eq("school_id",school.id).limit(400)),
   checked(db.from("school_payroll_runs").select("id,period,status,total_rwf,created_at,approved_at,paid_at").eq("school_id",school.id).order("period",{ascending:false}).limit(60)),
   checked(db.from("school_fee_payments").select("amount_rwf,paid_on").eq("school_id",school.id).eq("status","posted").gte("paid_on",from).lte("paid_on",to).limit(20000)),
   staffList(db,school),
   checked(db.from("school_expense_types").select("id,name,active").eq("school_id",school.id).order("name").limit(500)),
   checked(db.from("school_academic_years").select("id,name,starts_on,ends_on,status").eq("school_id",school.id).order("starts_on",{ascending:false}).limit(20)),
   checked(db.from("school_assessment_terms").select("academic_year_id,term_number,begins_on,ends_on").eq("school_id",school.id).order("begins_on",{ascending:false}).limit(60)),
   checked(db.from("school_pay_items").select("id,auth_user_id,period,kind,title,amount_rwf,item_on,recorded_by").eq("school_id",school.id).is("cancelled_at",null).order("item_on",{ascending:false}).limit(5000))
  ]);
  const runIds=runs.map(r=>r.id);
  const lines=runIds.length?await checked(db.from("school_payroll_lines").select("id,run_id,auth_user_id,name,job_title,base_rwf,bonus_rwf,deductions_rwf,reimburse_rwf,charges_rwf,net_rwf,note,checked_by,checked_at").eq("school_id",school.id).in("run_id",runIds).limit(10000)):[];
  // Profit and loss on a cash basis: fees actually received, minus approved expenses and paid salaries.
  const months=[];
  for(let d=new Date(from.slice(0,7)+"-01T00:00:00Z");d<=new Date(to+"T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+1))months.push(d.toISOString().slice(0,7));
  const pnl=months.map(m=>{
   const income=payments.filter(x=>monthOf(x.paid_on)===m).reduce((a,x)=>a+Number(x.amount_rwf),0);
   const byCat={};
   for(const e of expenses)if(e.status==="approved"&&monthOf(e.spent_on)===m)byCat[e.category]=(byCat[e.category]||0)+Number(e.amount_rwf);
   const salaries=runs.filter(r=>r.status==="paid"&&r.period===m).reduce((a,r)=>a+Number(r.total_rwf),0);
   const costs=Object.values(byCat).reduce((a,b)=>a+b,0)+salaries;
   return {month:m,income,salaries,byCat,costs,profit:income-costs};
  });
  const sum=k=>pnl.reduce((a,r)=>a+r[k],0);
  const catTotals={};for(const r of pnl)for(const [c,v] of Object.entries(r.byCat))catTotals[c]=(catTotals[c]||0)+v;
  const totals={income:sum("income"),salaries:sum("salaries"),costs:sum("costs"),profit:sum("profit"),byCat:catTotals};
  const payBy=new Map(pay.map(x=>[x.auth_user_id,x]));
  const names=new Map(people.map(x=>[x.id,x.name]));
  return Response.json({
   school:{name:school.name},year:ctx.year,range:{from,to},can:p,customTypes,periods:{years,terms},
   pnl,totals,
   expenses:expenses.map(e=>({...e,mine:e.recorded_by===ctx.user.id,recordedByName:names.get(e.recorded_by)||""})),
   staff:people.map(s=>({...s,pay:payBy.get(s.id)||null})).sort((a,b)=>a.name.localeCompare(b.name)),
   payroll:runs.map(r=>({...r,lines:lines.filter(l=>l.run_id===r.id).map(l=>({...l,checkedByName:l.checked_by?(names.get(l.checked_by)||"School owner"):""})).sort((a,b)=>a.name.localeCompare(b.name))})),
   payItems:payItems.map(i=>({...i,recordedByName:names.get(i.recorded_by)||""})),
   pendingExpenses:expenses.filter(e=>e.status==="pending").length,
   monthlyPayroll:pay.filter(x=>x.active).reduce((a,x)=>a+Number(x.monthly_salary_rwf),0)
  },{headers:noStore});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const ctx=await schoolFinanceContext(request,code);
  const {db,school,user}=ctx;const p=can(ctx);
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  const ownerOnly=()=>{if(!p.owner)throw new ApiError(403,"Only the school owner can approve this");};
  const recorder=()=>{if(!p.record)throw new ApiError(403,"You need the finance right to record payments");};
  const loadRun=async id=>{const r=await checked(db.from("school_payroll_runs").select("id,period,status").eq("school_id",school.id).eq("id",validateUuid(id,"payroll")).maybeSingle());if(!r)throw new ApiError(404,"Payroll not found");return r;};
  const retotal=async runId=>{const ls=await checked(db.from("school_payroll_lines").select("net_rwf").eq("school_id",school.id).eq("run_id",runId));
   const total=ls.reduce((a,l)=>a+Number(l.net_rwf),0);const u=await db.from("school_payroll_runs").update({total_rwf:total}).eq("school_id",school.id).eq("id",runId);if(u.error)throw new ApiError(400,"Could not update the payroll total");return total;};
  const runOf=async period=>(await checked(db.from("school_payroll_runs").select("id,period,status").eq("school_id",school.id).eq("period",period).neq("status","cancelled").limit(1)))[0]||null;
  // Makes a prepared month match Salary setup and the month's items: for everyone, or for one person.
  const sync=async(run,onlyId)=>{
   const [pay,people,lines,items]=await Promise.all([
    checked(db.from("school_staff_pay").select("auth_user_id,job_title,monthly_salary_rwf").eq("school_id",school.id).eq("active",true)),
    staffList(db,school),
    checked(db.from("school_payroll_lines").select("id,auth_user_id,name,base_rwf,bonus_rwf,deductions_rwf,reimburse_rwf,charges_rwf").eq("school_id",school.id).eq("run_id",run.id)),
    checked(db.from("school_pay_items").select("auth_user_id,kind,amount_rwf").eq("school_id",school.id).eq("period",run.period).is("cancelled_at",null).limit(5000))]);
   const mine=x=>!onlyId||x.auth_user_id===onlyId;
   const plan=payrollChanges(pay.filter(mine),people.filter(x=>!onlyId||x.id===onlyId),lines.filter(mine),items.filter(mine));
   if(plan.short.length)throw new ApiError(409,"The deductions of "+plan.short.join(", ")+" are more than the pay for this month. Make them smaller, or move a part to the next month.");
   if(plan.add.length){const ins=await db.from("school_payroll_lines").insert(plan.add.map(x=>({school_id:school.id,run_id:run.id,...x})));if(ins.error)throw new ApiError(400,"The salaries could not be added");}
   for(const {id,auth_user_id,...row} of plan.change){const up=await db.from("school_payroll_lines").update({...row,checked_by:null,checked_at:null}).eq("school_id",school.id).eq("id",id);if(up.error)throw new ApiError(400,"A changed salary could not be saved");}
   if(plan.remove.length){const del=await db.from("school_payroll_lines").delete().eq("school_id",school.id).eq("run_id",run.id).in("id",plan.remove);if(del.error)throw new ApiError(400,"People without pay could not be taken off");}
   return {added:plan.add.length,changed:plan.change.length,removed:plan.remove.length,total:await retotal(run.id)};
  };
  let result;
  if(action==="expense.add"||action==="expense.edit"){
   recorder();
   const category=String(body.category||"");
   const customId=customIdOf(category);
   if(customId){
    const t=await checked(db.from("school_expense_types").select("id").eq("school_id",school.id).eq("id",customId).eq("active",true).maybeSingle());
    if(!t)throw new ApiError(400,"This expense type was removed. Choose another one.");
   }else if(!isBuiltInType(category))throw new ApiError(400,"Choose what the money was spent on");
   const method=METHODS.includes(body.method)?body.method:"cash";
   const editId=action==="expense.edit"?validateUuid(body.expenseId,"expense"):null;
   const row={school_id:school.id,category,title:text(body.title,160,2,"description"),amount_rwf:rwf(body.amount,"the amount"),spent_on:day(body.spentOn,"date"),
    paid_to:text(body.paidTo||"",160,0,"paid to"),method,reference:text(body.reference||"",120,0,"reference"),notes:text(body.notes||"",500,0,"notes"),
    recorded_by:user.id,status:p.owner?"approved":"pending",...(p.owner?{decided_by:user.id,decided_at:new Date().toISOString(),decision_note:"Recorded by the owner"}:{})};
   if(editId){
    // The owner may correct any expense. Whoever recorded one may correct it until the owner decides.
    const {school_id,recorded_by,status,decided_by,decided_at,decision_note,...fields}=row;
    let q=db.from("school_expenses").update(fields).eq("school_id",school.id).eq("id",editId);
    if(!p.owner)q=q.eq("status","pending").eq("recorded_by",user.id);
    const up=await q.select("id,status");
    if(up.error)throw new ApiError(400,"The expense could not be saved");
    if(!up.data.length)throw new ApiError(409,"Only the owner can change an expense that was already decided or that someone else recorded");
    result=up.data[0];
   }else{
    const ins=await db.from("school_expenses").insert(row).select("id,status").single();
    if(ins.error)throw new ApiError(400,"The expense could not be saved");
    result=ins.data;
   }
  }else if(action==="expense.decide"){
   ownerOnly();
   const id=validateUuid(body.expenseId,"expense");const approve=body.decision==="approve";
   const up=await db.from("school_expenses").update({status:approve?"approved":"rejected",decided_by:user.id,decided_at:new Date().toISOString(),decision_note:text(body.note||"",300,0,"note")})
    .eq("school_id",school.id).eq("id",id).eq("status","pending").select("id");
   if(up.error||!up.data?.length)throw new ApiError(409,"This expense was already decided");
   result={id,status:approve?"approved":"rejected"};
  }else if(action==="expenseType.add"){
   recorder();
   const name=cleanTypeName(body.name);
   if(!name)throw new ApiError(400,"Type a name of 2 to 60 letters, for example: Bread for students");
   const same=await checked(db.from("school_expense_types").select("id,active").eq("school_id",school.id).ilike("name",name.replace(/[%_\\]/g,"\\$&")).limit(1));
   if(same.length){
    if(!same[0].active)await checked(db.from("school_expense_types").update({active:true}).eq("school_id",school.id).eq("id",same[0].id).select("id"));
    result={id:same[0].id,key:customKey(same[0].id),name,existed:true};
   }else{
    const ins=await db.from("school_expense_types").insert({school_id:school.id,name,created_by:user.id}).select("id").single();
    if(ins.error)throw new ApiError(400,"The expense type could not be saved");
    result={id:ins.data.id,key:customKey(ins.data.id),name};
   }
  }else if(action==="expenseType.remove"){
   ownerOnly();
   const id=validateUuid(body.typeId,"expense type");
   const r=await checked(db.from("school_expense_types").update({active:false}).eq("school_id",school.id).eq("id",id).select("id"));
   if(!r.length)throw new ApiError(404,"Expense type not found");
   result={id,removed:true};
  }else if(action==="expense.delete"){
   ownerOnly();
   const id=validateUuid(body.expenseId,"expense");
   const del=await db.from("school_expenses").delete().eq("school_id",school.id).eq("id",id).select("id");
   if(del.error||!del.data?.length)throw new ApiError(404,"Expense not found");
   result={id,deleted:true};
  }else if(action==="pay.set"){
   ownerOnly();
   const target=validateUuid(body.userId,"staff member");
   const member=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true).in("role",["teacher","staff","school_admin"]).limit(1));
   if(!member.length)throw new ApiError(404,"This person is not an active teacher or staff member of your school");
   const payDay=Number(body.payDay);if(!Number.isInteger(payDay)||payDay<1||payDay>28)throw new ApiError(400,"Choose a pay day from 1 to 28");
   const row={school_id:school.id,auth_user_id:target,job_title:text(body.jobTitle||"",80,0,"job title"),monthly_salary_rwf:rwf(body.monthlySalary,"the monthly salary",{min:0,max:1e10}),
    pay_day:payDay,payment_method:METHODS.includes(body.method)?body.method:"bank_transfer",active:body.active!==false,...(body.accountNumber!==undefined?{account_number:text(body.accountNumber,60,0,"account number"),account_name:text(body.accountName||"",120,0,"bank or account name")}:{}),updated_by:user.id,updated_at:new Date().toISOString()};
   const up=await db.from("school_staff_pay").upsert(row,{onConflict:"school_id,auth_user_id"}).select("auth_user_id").single();
   if(up.error)throw new ApiError(400,"The salary could not be saved");
   result={userId:target};
  }else if(action==="payroll.create"){
   recorder();
   const period=monthText(body.period);
   const pay=await checked(db.from("school_staff_pay").select("auth_user_id,job_title,monthly_salary_rwf").eq("school_id",school.id).eq("active",true).gt("monthly_salary_rwf",0));
   if(!pay.length)throw new ApiError(400,"No salaries are set yet. Set each teacher's salary first.");
   const have=await runOf(period);
   if(have)throw new ApiError(409,ALREADY[have.status]||ALREADY.draft);
   const run=await db.from("school_payroll_runs").insert({school_id:school.id,period,status:"draft",created_by:user.id}).select("id,period,status").single();
   if(run.error)throw run.error.code==="23505"?new ApiError(409,ALREADY.draft):new ApiError(400,"The payroll could not be prepared");
   try{const done=await sync(run.data);result={id:run.data.id,total:done.total,people:done.added};}
   catch(e){await db.from("school_payroll_runs").delete().eq("school_id",school.id).eq("id",run.data.id);throw e;}
  }else if(action==="payroll.refresh"){
   // Brings a prepared month up to date with Salary setup. Bonuses, deductions and notes stay.
   recorder();
   const run=await loadRun(body.runId);if(run.status!=="draft")throw new ApiError(409,"Only a prepared month that is not approved yet can be updated");
   result={id:run.id,...await sync(run)};
  }else if(action==="payItem.add"){
   // Canteen, a salary advance, another deduction, or money the school owes the person.
   recorder();
   const target=validateUuid(body.userId,"staff member"),period=monthText(body.period);
   if(!ITEM_KINDS.some(k=>k[0]===body.kind))throw new ApiError(400,"Choose what it is");
   const member=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true).in("role",["teacher","staff","school_admin"]).limit(1));
   if(!member.length)throw new ApiError(404,"This person is not an active teacher or staff member of your school");
   const run=await runOf(period);
   if(run&&run.status!=="draft")throw new ApiError(409,"The salaries of this month are already "+run.status+". Add it to the next month.");
   const ins=await db.from("school_pay_items").insert({school_id:school.id,auth_user_id:target,period,kind:body.kind,title:text(body.title,160,2,"description"),amount_rwf:rwf(body.amount,"the amount",{max:1e10}),item_on:day(body.itemOn,"date"),recorded_by:user.id}).select("id").single();
   if(ins.error)throw new ApiError(400,"It could not be saved");
   try{if(run)await sync(run,target);}
   catch(e){await db.from("school_pay_items").delete().eq("school_id",school.id).eq("id",ins.data.id);throw e;}
   result={id:ins.data.id,userId:target,period,kind:body.kind,amount:Number(body.amount)};
  }else if(action==="payItem.remove"){
   recorder();
   const item=await checked(db.from("school_pay_items").select("id,auth_user_id,period,kind,amount_rwf").eq("school_id",school.id).eq("id",validateUuid(body.itemId,"entry")).is("cancelled_at",null).maybeSingle());
   if(!item)throw new ApiError(404,"This was already removed");
   const run=await runOf(item.period);
   if(run&&run.status!=="draft")throw new ApiError(409,"The salaries of this month are already "+run.status+", so this can no longer be removed");
   await checked(db.from("school_pay_items").update({cancelled_by:user.id,cancelled_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",item.id).select("id"));
   try{if(run)await sync(run,item.auth_user_id);}
   catch(e){await db.from("school_pay_items").update({cancelled_by:null,cancelled_at:null}).eq("school_id",school.id).eq("id",item.id);throw e;}
   result={id:item.id,userId:item.auth_user_id,period:item.period,kind:item.kind,amount:Number(item.amount_rwf)};
  }else if(action==="payroll.line"){
   recorder();
   const line=await checked(db.from("school_payroll_lines").select("id,run_id,base_rwf,reimburse_rwf,charges_rwf").eq("school_id",school.id).eq("id",validateUuid(body.lineId,"payroll line")).maybeSingle());
   if(!line)throw new ApiError(404,"Payroll line not found");
   const run=await loadRun(line.run_id);if(run.status!=="draft")throw new ApiError(409,"An approved payroll cannot be changed");
   const bonus=rwf(body.bonus||0,"the bonus",{min:0,max:1e10}),ded=rwf(body.deductions||0,"the deductions",{min:0,max:1e10});
   const net=netOf({...line,bonus_rwf:bonus,deductions_rwf:ded});if(net<0)throw new ApiError(400,"Deductions cannot be more than the salary and bonus");
   const up=await db.from("school_payroll_lines").update({bonus_rwf:bonus,deductions_rwf:ded,net_rwf:net,note:text(body.note||"",300,0,"note"),checked_by:null,checked_at:null}).eq("school_id",school.id).eq("id",line.id);
   if(up.error)throw new ApiError(400,"Could not save");
   result={net,total:await retotal(run.id)};
  }else if(action==="payroll.check"){
   recorder();
   const line=await checked(db.from("school_payroll_lines").select("id,run_id,base_rwf,bonus_rwf,deductions_rwf,reimburse_rwf,charges_rwf,net_rwf").eq("school_id",school.id).eq("id",validateUuid(body.lineId,"payroll line")).maybeSingle());
   if(!line)throw new ApiError(404,"Payroll line not found");
   const run=await loadRun(line.run_id);if(run.status!=="draft")throw new ApiError(409,"An approved payroll cannot be changed");
   if(netOf(line)!==Number(line.net_rwf))throw new ApiError(409,"This line does not add up. Open it with Change and save it again.");
   const ok=body.checked!==false;
   const up=await db.from("school_payroll_lines").update(ok?{checked_by:user.id,checked_at:new Date().toISOString()}:{checked_by:null,checked_at:null}).eq("school_id",school.id).eq("id",line.id);
   if(up.error)throw new ApiError(400,"Could not save the check");
   result={id:line.id,checked:ok};
  }else if(action==="payroll.approve"){
   ownerOnly();
   const run=await loadRun(body.runId);if(run.status!=="draft")throw new ApiError(409,"Only a prepared payroll can be approved");
   const all=await checked(db.from("school_payroll_lines").select("checked_at,base_rwf,bonus_rwf,deductions_rwf,reimburse_rwf,charges_rwf,net_rwf").eq("school_id",school.id).eq("run_id",run.id));
   if(!all.length)throw new ApiError(409,"This payroll has nobody on it");
   const unchecked=all.filter(l=>!l.checked_at).length;
   if(unchecked)throw new ApiError(409,unchecked+(unchecked===1?" salary has":" salaries have")+" not been checked yet. Tick Checked on every line first.");
   if(all.some(l=>netOf(l)!==Number(l.net_rwf)))throw new ApiError(409,"A salary line does not add up. Change and save it again.");
   const total=await retotal(run.id);
   const up=await db.from("school_payroll_runs").update({status:"approved",approved_by:user.id,approved_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",run.id).eq("status","draft");
   if(up.error)throw new ApiError(400,"Could not approve");
   result={id:run.id,status:"approved",total};
  }else if(action==="payroll.paid"){
   recorder();
   const run=await loadRun(body.runId);if(run.status!=="approved")throw new ApiError(409,"The owner must approve the payroll before it is paid");
   const up=await db.from("school_payroll_runs").update({status:"paid",paid_by:user.id,paid_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",run.id).eq("status","approved");
   if(up.error)throw new ApiError(400,"Could not mark as paid");
   result={id:run.id,status:"paid"};
  }else if(action==="payroll.cancel"){
   recorder();
   const run=await loadRun(body.runId);if(run.status!=="draft"&&!(p.owner&&run.status==="approved"))throw new ApiError(409,"A paid payroll cannot be cancelled");
   const up=await db.from("school_payroll_runs").update({status:"cancelled"}).eq("school_id",school.id).eq("id",run.id);
   if(up.error)throw new ApiError(400,"Could not cancel");
   result={id:run.id,status:"cancelled"};
  }else throw new ApiError(400,"Unknown money action");
  await db.from("school_admin_audit").insert({school_id:school.id,actor_id:user.id,event:"money."+action,metadata:{result}});
  return Response.json({ok:true,result},{headers:noStore});
 }catch(e){return jsonError(e);}
}

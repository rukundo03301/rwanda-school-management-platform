import {
 schoolFinanceContext,financeText,financeId,rwfAmount,financeDate,
 normalizeFinanceRights,kigaliToday,
 FEE_CATEGORIES,PAYMENT_METHODS,REVIEW_EVIDENCE
} from "../../../../../lib/school-fees.mjs";
import {ApiError,checked,jsonError} from "../../../../../lib/platform-server.js";
import {notifyFamilies,studentBalances,billText,paidText,billChangedText,correctedText} from "../../../../../lib/family-notices.mjs";

// After a bill is issued or a payment confirmed, the child's parents get a message on their page.
async function tellParentsAboutBills(db,schoolId,actorId,feeId,studentId){
 const since=new Date(Date.now()-10*60*1000).toISOString();
 let q=db.from("school_fee_invoices").select("student_id,description,amount_rwf,due_on").eq("school_id",schoolId).eq("fee_id",feeId).eq("status","issued").gte("issued_at",since);
 if(studentId)q=q.eq("student_id",studentId);
 const inv=await checked(q.limit(5000));if(!inv.length)return;
 const names=new Map();const ids=[...new Set(inv.map(i=>i.student_id))];
 for(let i=0;i<ids.length;i+=400)for(const st of await checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",schoolId).in("id",ids.slice(i,i+400))))names.set(st.id,st.first_name+" "+st.last_name);
 await notifyFamilies(db,schoolId,actorId,inv.map(i=>({studentId:i.student_id,body:billText(names.get(i.student_id)||"your child",i.description,i.amount_rwf,i.due_on)})));
}
async function tellParentsAboutPayment(db,schoolId,actorId,paymentId,words=paidText){
 try{
  const pay=await checked(db.from("school_fee_payments").select("invoice_id,amount_rwf,status").eq("school_id",schoolId).eq("id",paymentId).maybeSingle());
  if(!pay||pay.status!=="posted")return;
  const inv=await checked(db.from("school_fee_invoices").select("student_id,description").eq("school_id",schoolId).eq("id",pay.invoice_id).maybeSingle());
  const st=inv&&await checked(db.from("school_students").select("first_name,last_name").eq("school_id",schoolId).eq("id",inv.student_id).maybeSingle());
  const rc=await checked(db.from("school_fee_receipts").select("receipt_number").eq("school_id",schoolId).eq("payment_id",paymentId).eq("status","active").maybeSingle());
  const bal=(await studentBalances(db,schoolId,[inv.student_id])).get(inv.student_id)?.total||0;
  await notifyFamilies(db,schoolId,actorId,[{studentId:inv.student_id,body:words(st?st.first_name+" "+st.last_name:"your child",pay.amount_rwf,inv.description,rc?.receipt_number,bal)}]);
 }catch{}
}
async function tellParentsBillChanged(db,schoolId,actorId,invoiceId){
 try{
  const inv=await checked(db.from("school_fee_invoices").select("student_id,description,amount_rwf,due_on").eq("school_id",schoolId).eq("id",invoiceId).maybeSingle());
  const st=inv&&await checked(db.from("school_students").select("first_name,last_name").eq("school_id",schoolId).eq("id",inv.student_id).maybeSingle());
  if(inv)await notifyFamilies(db,schoolId,actorId,[{studentId:inv.student_id,body:billChangedText(st?st.first_name+" "+st.last_name:"your child",inv.description,inv.amount_rwf,inv.due_on)}]);
 }catch{}
}
export const runtime="nodejs";
export const dynamic="force-dynamic";
const privateNoStore={"Cache-Control":"private, no-store"};
const has=(ctx,p)=>ctx.owner||ctx.rights.includes(p);
function required(ctx,p){
 if(!has(ctx,p))throw new ApiError(403,"Your school has not enabled "+p);
}
function enumValue(v,allowed,name){
 if(!allowed.includes(v))throw new ApiError(400,"Choose an approved "+name);
 return v;
}
function balances(invoices,rows,today){
 const byInvoice=new Map(rows.map(b=>[b.invoice_id,b]));
 return invoices.map(i=>{
  const b=byInvoice.get(i.id);
  if(!b)throw new ApiError(503,"Invoice balances are temporarily unavailable");
  const remaining=BigInt(b.balance_rwf);
  return {...i,balances:{
   amount_rwf:String(i.amount_rwf),paid_rwf:b.paid_rwf,
   waived_rwf:b.waived_rwf,balance_rwf:b.balance_rwf,
   fully_paid:remaining===0n,
   overdue:i.status==="issued"&&remaining>0n&&i.due_on<today
  }};
 });
}
export async function GET(request,{params}){
 try{
  const {code}=await params;
  const ctx=await schoolFinanceContext(request,code);
  const {db,school,user,year}=ctx;
  const financeView=has(ctx,"finance.read");
  const invoiceAccess=financeView||has(ctx,"invoices.issue")
   ||has(ctx,"payments.record")||has(ctx,"payments.approve");
  const catalogAccess=invoiceAccess||has(ctx,"fees.manage");
  const isManager=ctx.owner||ctx.staff;
  let linkedStudents=[];
  if(ctx.childIds.length){
   linkedStudents=await checked(db.from("school_students")
    .select("id,student_code,first_name,last_name")
    .eq("school_id",school.id).eq("status","active")
    .in("id",ctx.childIds).limit(100));
  }
  const childSet=new Set(linkedStudents.map(s=>s.id));
  // Each school operator requires explicit rights. Verified parents can only
  // access active school-issued invoices for their own active linked children.
  const visibleChildIds=linkedStudents.map(s=>s.id);
  const seeAll=invoiceAccess;
  const [feeCatalog,allClasses,studentRows,invoicesAll,summary]=await Promise.all([
   catalogAccess&&year?checked(db.from("school_fee_catalog")
    .select("id,academic_year_id,class_id,term_label,category,label,amount_rwf,due_on,status,auto_bill")
    .eq("school_id",school.id).eq("academic_year_id",year.id)
    .order("created_at",{ascending:false}).limit(400)):Promise.resolve([]),
   (isManager||seeAll)&&year?checked(db.from("school_classes")
    .select("id,name,section,academic_year_id").eq("school_id",school.id)
    .eq("academic_year_id",year.id).eq("status","active").limit(500)):Promise.resolve([]),
   invoiceAccess&&year?checked(db.from("school_student_enrollments")
    .select("student_id,class_id").eq("school_id",school.id)
    .eq("academic_year_id",year.id).eq("status","active").limit(1200)):Promise.resolve([]),
   seeAll?checked(db.from("school_fee_invoices")
    .select("id,invoice_number,fee_id,academic_year_id,class_id,student_id,category,description,term_label,amount_rwf,due_on,currency,status,issued_at")
    .eq("school_id",school.id).order("issued_at",{ascending:false}).limit(1500)):
    visibleChildIds.length?checked(db.from("school_fee_invoices")
    .select("id,invoice_number,fee_id,academic_year_id,class_id,student_id,category,description,term_label,amount_rwf,due_on,currency,status,issued_at")
    .eq("school_id",school.id).eq("status","issued")
    .in("student_id",visibleChildIds)
    .order("issued_at",{ascending:false}).limit(500)):Promise.resolve([]),
   financeView?checked(db.rpc("school_finance_summary",{
    p_school:school.id,p_actor:user.id
   })):Promise.resolve(null)
  ]);
  const studentIds=[...new Set([
   ...studentRows.map(x=>x.student_id),
   ...invoicesAll.map(x=>x.student_id)
  ])];
  const pupilRecords=invoiceAccess&&studentIds.length?await checked(db.from("school_students")
   .select("id,student_code,first_name,last_name,status")
   .eq("school_id",school.id).in("id",studentIds).limit(2000)):[];
  // linked marks the caller's own verified children, so a school operator who is
  // also a parent sees only their own children on the family statement.
  const pupils=invoiceAccess?[...pupilRecords.map(p=>({
   id:p.id,studentCode:p.student_code,
   name:p.first_name+" "+p.last_name,active:p.status==="active",
   classId:studentRows.find(e=>e.student_id===p.id)?.class_id||null,
   linked:childSet.has(p.id)
  })),...linkedStudents.filter(s=>!pupilRecords.some(p=>p.id===s.id)).map(p=>({
   id:p.id,studentCode:p.student_code,name:p.first_name+" "+p.last_name,
   active:true,classId:null,linked:true
  }))]:linkedStudents.map(p=>({
   id:p.id,studentCode:p.student_code,name:p.first_name+" "+p.last_name,linked:true
  }));
  const invoiceIds=invoicesAll.map(i=>i.id);
  let payments=[],receipts=[],credits=[];
  if(invoiceIds.length){
   const [allPayments,allReceipts,allCredits]=await Promise.all([
    checked(db.from("school_fee_payments")
     .select("id,invoice_id,amount_rwf,currency,method,reference,paid_on,source,status,proposed_by,proposed_at,reviewed_at,review_evidence,review_note,reversal_reason")
     .eq("school_id",school.id).in("invoice_id",invoiceIds)
     .order("proposed_at",{ascending:false}).limit(2500)),
    checked(db.from("school_fee_receipts")
     .select("id,receipt_number,payment_id,invoice_id,amount_rwf,currency,issued_at,status,voided_at")
     .eq("school_id",school.id).in("invoice_id",invoiceIds)
     .order("issued_at",{ascending:false}).limit(2000)),
    checked(db.from("school_fee_credits")
     .select("id,invoice_id,amount_rwf,reason,approved_at")
     .eq("school_id",school.id).in("invoice_id",invoiceIds)
     .limit(1500))
   ]);
   if(invoiceAccess){
    payments=allPayments;receipts=allReceipts;credits=allCredits;
   }else{
    // A guardian may see approved fee coverage for a linked pupil, but
    // no other guardian's reference, review notes or rejected claim.
    payments=allPayments
     .filter(p=>p.status==="posted"||p.proposed_by===user.id)
     .map(p=>({
      id:p.id,invoice_id:p.invoice_id,amount_rwf:p.amount_rwf,
      status:p.status,method:p.method,paid_on:p.paid_on,
      proposed_at:p.proposed_at,
      ...(p.proposed_by===user.id?{reference:p.reference,ownClaim:true}:{})
     }));
    receipts=allReceipts.filter(r=>r.status==="active");
    credits=allCredits.map(c=>({invoice_id:c.invoice_id,amount_rwf:c.amount_rwf}));
   }
  }
  const currentDay=kigaliToday();
  const authoritativeBalances=invoiceIds.length?await checked(db.rpc(
   "school_finance_invoice_balances",{
    p_school:school.id,p_actor:user.id,p_invoices:invoiceIds
   })):[],
   invoices=balances(invoicesAll,authoritativeBalances,currentDay);
  let grants=[];
  if(ctx.owner){
   const [members,perms,invitations]=await Promise.all([
    checked(db.from("school_memberships").select("auth_user_id,role")
     .eq("school_id",school.id).eq("active",true)
     .in("role",["school_admin","staff"]).limit(400)),
    checked(db.from("school_finance_permissions").select("auth_user_id,permissions")
     .eq("school_id",school.id).limit(400)),
    checked(db.from("school_role_invites").select("claimed_by,email")
     .eq("school_id",school.id).eq("status","claimed")
     .in("role",["school_admin","staff"]).not("claimed_by","is",null).limit(400))
   ]);
   const pMap=new Map(perms.map(x=>[x.auth_user_id,x.permissions]));
   const names=new Map(invitations.map(x=>[x.claimed_by,x.email]));
   grants=[...new Map(members.map(m=>[m.auth_user_id,{
    userId:m.auth_user_id,role:m.role,
    label:names.get(m.auth_user_id)||"Verified school personnel",
    permissions:pMap.get(m.auth_user_id)||[]
   }])).values()];
  }
  const [site,draft]=await Promise.all([
   checked(db.from("platform_school_sites")
    .select("logo_url,primary_color").eq("school_id",school.id).maybeSingle()),
   checked(db.from("school_site_drafts")
    .select("logo_url,primary_color").eq("school_id",school.id).maybeSingle())
  ]);
  const brand=site?.logo_url?site:(draft||site);
  return Response.json({
   school:{name:school.name,code:school.school_code,
    logoUrl:brand?.logo_url||null,primaryColor:brand?.primary_color||"#204a78"},
   actor:{id:user.id,owner:ctx.owner,roles:ctx.roles,
    permissions:ctx.rights,guardian:ctx.parent&&visibleChildIds.length>0},
   year,feeCatalog,classes:allClasses,pupils,invoices,payments,
   receipts,credits,summary,grants,
   limitations:{
    providerCollections:"not_connected",providerSettlement:"not_verified_by_api",
    currency:"RWF",partialLists:true,
    note:"Invoices/payment lists are capped. School totals use the full database summary RPC."
   }
  },{headers:privateNoStore});
 }catch(e){return jsonError(e)}
}
export async function POST(request,{params}){
 try{
  const {code}=await params;
  const ctx=await schoolFinanceContext(request,code);
  const {db,school,user,token}=ctx;
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  
  let result;
  if(action==="rights.set"){
   if(!ctx.owner)throw new ApiError(403,"Only your school owner may assign finance rights");
   
   result=await checked(db.rpc("school_finance_set_permissions",{
    p_school:school.id,p_target:financeId(body.userId,"person"),
    p_permissions:normalizeFinanceRights(body.permissions||[]),
    p_reason:financeText(body.reason,500,{min:8}),p_actor:user.id
   }));
  }else if(action==="fee.create"){
   required(ctx,"fees.manage");
   result=await checked(db.rpc("school_fee_create_catalog",{
    p_school:school.id,p_year:financeId(body.yearId,"academic year"),
    p_class:body.classId?financeId(body.classId,"class"):null,
    p_category:enumValue(body.category,FEE_CATEGORIES,"fee category"),
    p_label:financeText(body.label,120,{min:3}),
    p_term:typeof body.term==="string"?body.term.slice(0,50):"",
    p_amount:rwfAmount(body.amount),p_due:financeDate(body.dueOn),
    p_actor:user.id
   }));
   // Automatic fee: everyone it is for is billed now, and every new student when they get a class.
   if(body.autoBill===true){
    try{
     const on=await checked(db.rpc("school_fee_set_auto",{p_school:school.id,p_fee:result.id,p_on:true,p_actor:user.id}));
     result={...result,...on};
    }catch{throw new ApiError(400,"The fee was saved, but the students were not billed. Press \"Bill automatically\" next to the fee to try again");}
    try{await tellParentsAboutBills(db,school.id,user.id,result.id,null);}catch{}
   }
  }else if(action==="fee.auto"){
   required(ctx,"fees.manage");required(ctx,"invoices.issue");
   const feeId=financeId(body.feeId,"fee");
   result=await checked(db.rpc("school_fee_set_auto",{p_school:school.id,p_fee:feeId,p_on:body.on===true,p_actor:user.id}));
   if(result.issued_count)try{await tellParentsAboutBills(db,school.id,user.id,feeId,null);}catch{}
  }else if(action==="fee.change"){
   required(ctx,"fees.manage");required(ctx,"invoices.issue");
   const feeId=financeId(body.feeId,"fee"),label=financeText(body.label,120,{min:3}),amount=rwfAmount(body.amount),due=financeDate(body.dueOn);
   const {students,...counts}=await checked(db.rpc("school_fee_change_auto",{p_school:school.id,p_fee:feeId,p_label:label,p_amount:amount,p_due:due,p_actor:user.id}));
   result=counts;
   try{
    const names=new Map();for(let i=0;i<students.length;i+=400)for(const st of await checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",school.id).in("id",students.slice(i,i+400))))names.set(st.id,st.first_name+" "+st.last_name);
    await notifyFamilies(db,school.id,user.id,students.map(id=>({studentId:id,body:billChangedText(names.get(id)||"your child",label,amount,due)})));
   }catch{}
  }else if(action==="fee.disable"){
   required(ctx,"fees.manage");
   result=await checked(db.rpc("school_fee_disable_catalog",{
    p_school:school.id,p_fee:financeId(body.feeId,"fee"),
    p_reason:financeText(body.reason,500,{min:8}),p_actor:user.id
   }));
  }else if(action==="invoice.issue"){
   required(ctx,"invoices.issue");
   result=await checked(db.rpc("school_fee_issue_invoice",{
    p_school:school.id,p_fee:financeId(body.feeId,"fee"),
    p_student:financeId(body.studentId,"student"),p_actor:user.id
   }));
   try{await tellParentsAboutBills(db,school.id,user.id,body.feeId,body.studentId);}catch{}
  }else if(action==="invoice.batch"){
   required(ctx,"invoices.issue");
   result=await checked(db.rpc("school_fee_issue_class_invoices",{
    p_school:school.id,p_fee:financeId(body.feeId,"fee"),p_actor:user.id
   }));
   try{await tellParentsAboutBills(db,school.id,user.id,body.feeId,null);}catch{}
  }else if(action==="invoice.cancel"){
   if(!ctx.owner)throw new ApiError(403,"Only the school owner can cancel invoices");
   
   result=await checked(db.rpc("school_fee_cancel_invoice",{
    p_school:school.id,p_invoice:financeId(body.invoiceId,"invoice"),
    p_reason:financeText(body.reason,500,{min:12}),p_actor:user.id
   }));
  }else if(action==="payment.report"){
   if(!ctx.parent&&!has(ctx,"payments.record"))
    throw new ApiError(403,"Only verified guardians and authorized cashiers can report collections");
   result=await checked(db.rpc("school_fee_submit_payment",{
    p_school:school.id,p_invoice:financeId(body.invoiceId,"invoice"),
    p_amount:rwfAmount(body.amount),
    p_method:enumValue(body.method,PAYMENT_METHODS,"payment method"),
    p_reference:financeText(body.reference,120,{min:4}),
    p_paid:financeDate(body.paidOn||kigaliToday()),
    p_note:typeof body.note==="string"?body.note.slice(0,500):"",
    p_actor:user.id
   }));
  }else if(action==="payment.approve"){
   required(ctx,"payments.approve");
   // A waiting payment can be edited, so the reviewer must approve the amount they actually saw.
   if(body.amount!=null||body.reference!=null){
    const now=await checked(db.from("school_fee_payments").select("amount_rwf,reference").eq("school_id",school.id).eq("id",financeId(body.paymentId,"payment")).maybeSingle());
    if(now&&((body.amount!=null&&String(now.amount_rwf)!==String(body.amount))||(body.reference!=null&&now.reference!==String(body.reference).trim())))
     throw new ApiError(409,"This payment was edited after you opened it. Refresh the page and check it again");
   }
   result=await checked(db.rpc("school_fee_post_payment",{
    p_school:school.id,p_payment:financeId(body.paymentId,"payment"),
    p_evidence:enumValue(body.evidence,REVIEW_EVIDENCE,"evidence type"),
    p_review:financeText(body.review,500,{min:15}),p_actor:user.id
   }));
   await tellParentsAboutPayment(db,school.id,user.id,body.paymentId);
  }else if(action==="payment.edit"){
   required(ctx,"payments.record");
   result=await checked(db.rpc("school_fee_edit_payment",{
    p_school:school.id,p_payment:financeId(body.paymentId,"payment"),
    p_amount:rwfAmount(body.amount),
    p_method:enumValue(body.method,PAYMENT_METHODS,"payment method"),
    p_reference:financeText(body.reference,120,{min:4}),
    p_paid:financeDate(body.paidOn),p_actor:user.id
   }));
  }else if(action==="payment.correct"){
   if(!ctx.owner)throw new ApiError(403,"Only the school owner can correct an approved payment");
   result=await checked(db.rpc("school_fee_correct_payment",{
    p_school:school.id,p_payment:financeId(body.paymentId,"payment"),
    p_amount:rwfAmount(body.amount),
    p_method:enumValue(body.method,PAYMENT_METHODS,"payment method"),
    p_reference:financeText(body.reference,120,{min:4}),
    p_paid:financeDate(body.paidOn),
    p_evidence:enumValue(body.evidence,REVIEW_EVIDENCE,"evidence type"),
    p_reason:financeText(body.reason,500,{min:15}),p_actor:user.id
   }));
   await tellParentsAboutPayment(db,school.id,user.id,result.id,correctedText);
  }else if(action==="invoice.edit"){
   if(!ctx.owner)throw new ApiError(403,"Only the school owner can edit a bill");
   result=await checked(db.rpc("school_fee_edit_invoice",{
    p_school:school.id,p_invoice:financeId(body.invoiceId,"invoice"),
    p_description:financeText(body.description,120,{min:3}),
    p_amount:rwfAmount(body.amount),p_due:financeDate(body.dueOn),p_actor:user.id
   }));
   await tellParentsBillChanged(db,school.id,user.id,body.invoiceId);
  }else if(action==="payment.reject"){
   required(ctx,"payments.approve");
   result=await checked(db.rpc("school_fee_reject_payment",{
    p_school:school.id,p_payment:financeId(body.paymentId,"payment"),
    p_reason:financeText(body.reason,500,{min:8}),p_actor:user.id
   }));
  }else if(action==="payment.reverse"){
   if(!ctx.owner)throw new ApiError(403,"Only your school owner may reverse a posted collection");
   
   result=await checked(db.rpc("school_fee_reverse_payment",{
    p_school:school.id,p_payment:financeId(body.paymentId,"payment"),
    p_reason:financeText(body.reason,500,{min:12}),p_actor:user.id
   }));
  }else if(action==="invoice.credit"){
   if(!ctx.owner)throw new ApiError(403,"Only the school owner can approve fee waivers");
   
   result=await checked(db.rpc("school_fee_approve_credit",{
    p_school:school.id,p_invoice:financeId(body.invoiceId,"invoice"),
    p_amount:rwfAmount(body.amount),
    p_reason:financeText(body.reason,500,{min:12}),p_actor:user.id
   }));
  }else throw new ApiError(400,"Unsupported school finance action");
  return Response.json({ok:true,result},{headers:privateNoStore});
 }catch(e){return jsonError(e)}
}

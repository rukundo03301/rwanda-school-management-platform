import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {kigaliToday} from "../../../../../lib/school-fees.mjs";
import {notifyFamilies,studentBalances,reminderText,billText} from "../../../../../lib/family-notices.mjs";
import {saveStudentPhoto,removeStudentPhoto} from "../../../../../lib/student-photos.mjs";
import {linkParentByPhone,normalPhone,resetParentPassword,changeParent,unlinkParent,usernameOf} from "../../../../../lib/family-logins.mjs";
import {studentQrCodes} from "../../../../../lib/student-qr-codes.mjs";
import {SCHOOL_LEVELS} from "../../../../../lib/school-levels.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"private, no-store"};

// Student Records: one page per pupil showing school fees and the school's checklist
// (uniform, student card, exam papers...). The owner, principals and office staff can open it.
// Fee amounts are shown only to the owner and to people with the finance.read right.
const CATEGORIES=["uniform","card","materials","exam","fees","other"];
const LEVELS=["all",...SCHOOL_LEVELS];
const STATUSES=["done","missing","waived"];
// Kinds of bill the office can add to one student: [id, label, fee category stored in the database].
const BILL_KINDS=[["tuition","School fees","tuition"],["boarding","Boarding","boarding"],["meals","Meals","meals"],["transport","Transport","transport"],
 ["examination","Exams","examination"],["registration","Registration","registration"],["uniform","School uniform","other"],["books","Books and materials","other"],["other","Other","other"]];
const text=(v,label,min,max)=>{const s=String(v??"").replace(/\s+/g," ").trim();if(s.length<min||s.length>max)throw new ApiError(400,label+" must be between "+min+" and "+max+" characters");return s;};

async function context(request,code){
 const base=await schoolVerifiedContext(request,code);
 const {db,school,user}=base;
 const rows=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",user.id).eq("active",true));
 const roles=rows.map(r=>r.role);
 const owner=roles.includes("school_owner"),manager=owner||roles.includes("school_admin"),staff=roles.includes("staff");
 if(!manager&&!staff)throw new ApiError(403,"Student records are for the school owner, principals and office staff");
 let finance=owner,record=owner,rights=[];
 if(!owner){
  const grant=await checked(db.from("school_finance_permissions").select("permissions").eq("school_id",school.id).eq("auth_user_id",user.id).maybeSingle());
  rights=Array.isArray(grant?.permissions)?grant.permissions:[];
  finance=rights.includes("finance.read");record=rights.includes("payments.record");
 }
 const right=p=>owner||rights.includes(p);
 // Editing or removing a student needs the same right as placing students in classes.
 let enrol=owner;
 if(!owner&&manager){
  const ad=await checked(db.from("school_admissions_permissions").select("permissions").eq("school_id",school.id).eq("auth_user_id",user.id).maybeSingle());
  enrol=Array.isArray(ad?.permissions)&&ad.permissions.includes("enrollments.manage");
 }
 const billing={bill:right("invoices.issue"),newFee:right("fees.manage")&&right("invoices.issue"),approve:right("payments.approve")};
 const year=await checked(db.from("school_academic_years").select("id,name").eq("school_id",school.id).eq("status","current").maybeSingle());
 return {...base,owner,manager,staff,finance,record,rights,billing,year,enrol};
}
const applies=(item,band)=>item.level_band==="all"||item.level_band===band;

// Every parent of the school for the People page: those with a login (and their children),
// and phone numbers given at registration that do not have a login yet.
async function parentList({db,school}){
 const sid=school.id;
 const [students,links,contacts]=await Promise.all([
  checked(db.from("school_students").select("id,student_code,first_name,last_name").eq("school_id",sid).eq("status","active").limit(5000)),
  checked(db.from("school_guardian_links").select("auth_user_id,student_id,relationship").eq("school_id",sid).eq("active",true).limit(10000)),
  checked(db.from("school_student_contacts").select("student_id,phone,label").eq("school_id",sid).limit(10000))]);
 const kid=new Map(students.map(s=>[s.id,{id:s.id,code:s.student_code,name:s.first_name+" "+s.last_name}]));
 const want=new Set(links.map(l=>l.auth_user_id));
 const users=new Map();
 for(let page=1;want.size&&users.size<want.size&&page<=30;page++){
  const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});
  if(error)break;
  const list=data?.users||[];
  for(const u of list)if(want.has(u.id))users.set(u.id,u);
  if(list.length<1000)break;
 }
 const byParent=new Map();
 for(const l of links){
  const k=kid.get(l.student_id);if(!k)continue;
  if(!byParent.has(l.auth_user_id)){
   const u=users.get(l.auth_user_id),m=u?.user_metadata||{};
   const username=usernameOf(school.school_code,u?.email);
   byParent.set(l.auth_user_id,{userId:l.auth_user_id,name:String(m.display_name||m.full_name||"").trim()||username||u?.email||"Parent",
    username,email:username?"":(u?.email||""),lastSignIn:u?.last_sign_in_at||null,relationship:l.relationship,children:[]});
  }
  byParent.get(l.auth_user_id).children.push(k);
 }
 const parents=[...byParent.values()].sort((a,b)=>a.name.localeCompare(b.name));
 const withLogin=new Set(parents.map(p=>p.username).filter(Boolean));
 const byPhone=new Map();
 for(const c of contacts){
  if(withLogin.has(c.phone))continue;
  const k=kid.get(c.student_id);if(!k)continue;
  if(!byPhone.has(c.phone))byPhone.set(c.phone,{phone:c.phone,label:c.label,children:[]});
  byPhone.get(c.phone).children.push(k);
 }
 return {parents,phonesOnly:[...byPhone.values()].sort((a,b)=>a.phone.localeCompare(b.phone))};
}

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const ctx=await context(request,code);
  const {db,school,user,year}=ctx;
  const sid=school.id;
  const url=new URL(request.url);
  if(url.searchParams.get("parents")==="1")return Response.json(await parentList(ctx),{headers:noStore});
  if(url.searchParams.get("removed")==="1"){
   // Students taken off the lists, so a mistake can be put right.
   if(!ctx.enrol)throw new ApiError(403,"You need the right to manage enrolled students");
   const gone=await checked(db.from("school_students").select("id,student_code,first_name,last_name,left_reason,left_at").eq("school_id",sid).eq("status","inactive").order("left_at",{ascending:false,nullsFirst:false}).limit(500));
   return Response.json({removed:gone.map(s=>({id:s.id,code:s.student_code,name:s.first_name+" "+s.last_name,reason:s.left_reason||"",at:s.left_at}))},{headers:noStore});
  }
  const one=url.searchParams.get("student");
  const studentId=one?validateUuid(one,"student"):null;
  let studentQ=db.from("school_students").select("id,student_code,first_name,last_name,date_of_birth,status,created_at,fees_free,fees_free_reason").eq("school_id",sid);
  studentQ=studentId?studentQ.eq("id",studentId):studentQ.eq("status","active").order("student_code").limit(3000);
  const [students,classes,enrolls,items,marks]=await Promise.all([
   checked(studentQ),
   year?checked(db.from("school_classes").select("id,name,section,level,level_band").eq("school_id",sid).eq("academic_year_id",year.id).limit(500)):[],
   year?checked(db.from("school_student_enrollments").select("student_id,class_id").eq("school_id",sid).eq("academic_year_id",year.id).eq("status","active").limit(5000)):[],
   checked(db.from("school_requirement_items").select("id,name,category,price_rwf,level_band,position").eq("school_id",sid).eq("active",true).order("position").order("created_at").limit(200)),
   checked((studentId?db.from("school_student_requirements").select("student_id,item_id,status,note,updated_at,updated_by").eq("school_id",sid).eq("student_id",studentId)
    :db.from("school_student_requirements").select("student_id,item_id,status").eq("school_id",sid)).limit(50000))
  ]);
  if(studentId&&!students.length)throw new ApiError(404,"Student not found");
  const classBy=new Map(classes.map(c=>[c.id,c])),enrolBy=new Map(enrolls.map(e=>[e.student_id,e.class_id]));
  const markBy=new Map(marks.map(m=>[m.student_id+"|"+m.item_id,m]));
  // Fees: invoices and authoritative balances, only for people allowed to see money.
  let invoices=[],balBy=new Map(),pendingBy=new Map();
  if(ctx.finance){
   let q=db.from("school_fee_invoices").select("id,invoice_number,student_id,description,term_label,category,amount_rwf,due_on,status,issued_at").eq("school_id",sid).eq("status","issued");
   q=studentId?q.eq("student_id",studentId):q;
   invoices=await checked(q.order("due_on").limit(studentId?200:6000));
   // One student's page also shows payments that were recorded but are still waiting for approval.
   if(invoices.length){
    const pend=await checked((studentId?db.from("school_fee_payments").select("invoice_id,amount_rwf").eq("school_id",sid).eq("status","pending").in("invoice_id",invoices.map(x=>x.id))
     :db.from("school_fee_payments").select("invoice_id,amount_rwf").eq("school_id",sid).eq("status","pending")).limit(5000));
    for(const p of pend)pendingBy.set(p.invoice_id,(pendingBy.get(p.invoice_id)||0)+Number(p.amount_rwf));
   }
   for(let i=0;i<invoices.length;i+=800){
    const ids=invoices.slice(i,i+800).map(x=>x.id);
    const rows=await checked(db.rpc("school_finance_invoice_balances",{p_school:sid,p_actor:user.id,p_invoices:ids}));
    for(const r of rows)balBy.set(r.invoice_id,r);
   }
  }
  const today=kigaliToday();
  const feeOf=sidStudent=>{
   if(!ctx.finance)return null;
   const mine=invoices.filter(x=>x.student_id===sidStudent);
   let billed=0,paid=0,balance=0,overdue=0;
   const list=mine.map(x=>{const b=balBy.get(x.id);const bal=b?Number(b.balance_rwf):Number(x.amount_rwf);const late=bal>0&&x.due_on<today;
    billed+=Number(x.amount_rwf);paid+=b?Number(b.paid_rwf):0;balance+=bal;if(late)overdue+=bal;
    return {id:x.id,number:x.invoice_number,description:x.description||x.category,term:x.term_label,amount:Number(x.amount_rwf),paid:b?Number(b.paid_rwf):0,waived:b?Number(b.waived_rwf):0,balance:bal,pending:pendingBy.get(x.id)||0,dueOn:x.due_on,late,canEdit:ctx.owner&&(!b||(Number(b.paid_rwf)===0&&Number(b.waived_rwf)===0))&&!pendingBy.get(x.id)};});
   const pending=list.reduce((a,x)=>a+x.pending,0);
   return {billed,paid,balance,overdue,pending,invoices:studentId?list:undefined,bills:list.length};
  };
  const rows=students.map(s=>{
   const cls=classBy.get(enrolBy.get(s.id));const band=cls?.level_band||"";
   const mine=items.filter(i=>applies(i,band));
   const checklist=mine.map(i=>{const m=markBy.get(s.id+"|"+i.id);return {itemId:i.id,status:m?.status||"missing",note:m?.note||"",updatedAt:m?.updated_at||null};});
   const done=checklist.filter(c=>c.status!=="missing").length;
   return {id:s.id,code:s.student_code,name:s.first_name+" "+s.last_name,first:s.first_name,last:s.last_name,dateOfBirth:studentId?s.date_of_birth:undefined,status:s.status,
    feesFree:ctx.finance?s.fees_free===true:undefined,feesFreeReason:studentId&&ctx.finance?s.fees_free_reason||"":undefined,
    classId:cls?.id||null,className:cls?[cls.name,cls.section].filter(Boolean).join(" "):"No class this year",levelBand:band,
    checklist:studentId?checklist:undefined,done,total:checklist.length,missing:checklist.filter(c=>c.status==="missing").map(c=>c.itemId),
    fees:feeOf(s.id)};
  });
  // Student photos live in the private student-photos bucket as <school>/students/<student>.jpg.
  try{
   const have=new Set();const folder=sid+"/students";
   for(let offset=0;offset<10000;offset+=1000){
    const {data,error}=await db.storage.from("student-photos").list(folder,{limit:1000,offset});
    if(error||!data?.length)break;
    for(const o of data)have.add(o.name);
    if(data.length<1000)break;
   }
   const withPhoto=students.filter(s=>have.has(s.id+".jpg"));
   if(withPhoto.length){
    const {data:signed}=await db.storage.from("student-photos").createSignedUrls(withPhoto.map(s=>folder+"/"+s.id+".jpg"),3600);
    const urlBy=new Map((signed||[]).filter(x=>x.signedUrl).map(x=>[x.path,x.signedUrl]));
    for(const r of rows)r.photo=urlBy.get(folder+"/"+r.id+".jpg")||null;
   }
  }catch{}
  let guardians=undefined,phones=undefined;
  const qr=studentId?(await studentQrCodes(db,sid,[studentId])).get(studentId)||null:undefined;
  if(studentId){
   phones=(await checked(db.from("school_student_contacts").select("phone,label").eq("school_id",sid).eq("student_id",studentId).order("created_at").limit(10))).map(p=>({phone:p.phone,label:p.label}));
   const links=await checked(db.from("school_guardian_links").select("auth_user_id,relationship,active").eq("school_id",sid).eq("student_id",studentId).eq("active",true).limit(10));
   guardians=await Promise.all(links.map(async l=>{const {data}=await db.auth.admin.getUserById(l.auth_user_id);const u=data?.user;const m=u?.user_metadata||{};
    const username=usernameOf(school.school_code,u?.email);
    return {userId:l.auth_user_id,relationship:l.relationship,name:String(m.display_name||m.full_name||"").trim()||username||u?.email||"Parent",
     email:username?"":(u?.email||""),username,lastSignIn:u?.last_sign_in_at||null};}));
  }
  let payments=undefined,billable=undefined;
  if(studentId&&ctx.finance&&invoices.length){
   const ids=invoices.map(x=>x.id);
   const [pays,rcts]=await Promise.all([
    checked(db.from("school_fee_payments").select("id,invoice_id,amount_rwf,method,reference,paid_on,status,source,proposed_by,proposed_at").eq("school_id",sid).in("invoice_id",ids).order("proposed_at",{ascending:false}).limit(300)),
    checked(db.from("school_fee_receipts").select("id,payment_id,receipt_number").eq("school_id",sid).eq("status","active").in("invoice_id",ids).limit(300))]);
   const rn=new Map(rcts.map(r=>[r.payment_id,r])),desc=new Map(invoices.map(x=>[x.id,x.description||x.category]));
   payments=pays.map(p=>({id:p.id,bill:desc.get(p.invoice_id)||"",amount:Number(p.amount_rwf),method:p.method,reference:p.reference,paidOn:p.paid_on,status:p.status,receipt:rn.get(p.id)?.receipt_number||"",receiptId:rn.get(p.id)?.id||"",canEdit:p.status==="pending"&&p.source==="school_operator"&&ctx.record&&(ctx.owner||p.proposed_by===user.id),canCorrect:p.status==="posted"&&ctx.owner,mine:p.proposed_by===user.id,canApprove:ctx.billing.approve&&(p.proposed_by!==user.id||(ctx.owner&&p.source==="school_operator"))}));
  }
  if(studentId&&(ctx.billing.bill)&&year){
   const clsId=enrolBy.get(studentId)||null;
   const fees=await checked(db.from("school_fee_catalog").select("id,class_id,category,label,term_label,amount_rwf,due_on").eq("school_id",sid).eq("academic_year_id",year.id).eq("status","active").order("created_at").limit(300));
   const had=new Set((await checked(db.from("school_fee_invoices").select("fee_id").eq("school_id",sid).eq("student_id",studentId).limit(500))).map(x=>x.fee_id));
   billable=fees.filter(f=>(!f.class_id||f.class_id===clsId)&&!had.has(f.id)).map(f=>({id:f.id,label:f.label,category:f.category,term:f.term_label,amount:Number(f.amount_rwf),dueOn:f.due_on,forClass:!!f.class_id}));
  }
  let login=undefined,messages=undefined;
  if(studentId){
   const acc=await checked(db.from("school_student_accounts").select("active").eq("school_id",sid).eq("student_id",studentId).maybeSingle());
   login={hasLogin:!!acc,active:acc?.active===true,username:students[0]?.student_code||""};
   try{
    const rows=await checked(db.from("school_family_notices").select("id,body,sent_by,created_at").eq("school_id",sid).eq("student_id",studentId).order("created_at",{ascending:false}).limit(30));
    const reads=rows.length?await checked(db.from("school_family_notice_reads").select("notice_id").eq("school_id",sid).in("notice_id",rows.map(r=>r.id)).limit(500)):[];
    messages=rows.map(r=>({id:r.id,body:r.body,at:r.created_at,mine:r.sent_by===user.id,reads:reads.filter(x=>x.notice_id===r.id).length}));
   }catch{messages=null;}
  }
  return Response.json({
   school:{name:school.name},year,can:{finance:ctx.finance,manage:ctx.manager,mark:ctx.manager||ctx.staff,
    record:ctx.record,bill:ctx.billing.bill,newFee:ctx.billing.newFee,approve:ctx.billing.approve,approveOwn:ctx.owner,remind:ctx.manager||ctx.finance||ctx.record,photo:ctx.manager||ctx.staff,logins:ctx.manager,parents:ctx.manager,edit:ctx.enrol,free:ctx.owner,cancelBills:ctx.owner,message:ctx.manager||ctx.finance||ctx.record},
   items,classes:classes.map(c=>({id:c.id,name:[c.name,c.section].filter(Boolean).join(" "),levelBand:c.level_band})).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})),
   students:studentId?undefined:rows,student:studentId?{...rows[0],qr,guardians,phones,login,messages,payments,billable}:undefined,
   options:{categories:CATEGORIES,levels:LEVELS}
  },{headers:noStore});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const ctx=await context(request,code);
  const {db,school,user}=ctx;const sid=school.id;
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  const managerOnly=()=>{if(!ctx.manager)throw new ApiError(403,"Only the school owner or a principal can change the checklist items");};
  let result;
  if(action==="item.add"){
   managerOnly();
   const category=CATEGORIES.includes(body.category)?body.category:"other";
   const level=LEVELS.includes(body.levelBand)?body.levelBand:"all";
   const name=text(body.name,"Item name",2,120);
   const dup=await checked(db.from("school_requirement_items").select("id").eq("school_id",sid).eq("active",true).ilike("name",name).eq("level_band",level).limit(1));
   if(dup.length)throw new ApiError(409,"This item is already on the checklist");
   let price=null;if(body.price!==""&&body.price!=null){price=Number(body.price);if(!Number.isInteger(price)||price<0||price>100000000)throw new ApiError(400,"Price must be whole Rwandan francs");}
   const count=await checked(db.from("school_requirement_items").select("id").eq("school_id",sid).limit(500));
   const ins=await db.from("school_requirement_items").insert({school_id:sid,name,category,price_rwf:price,level_band:level,position:count.length,created_by:user.id}).select("id").single();
   if(ins.error)throw new ApiError(400,"The item could not be saved");
   result={id:ins.data.id};
  }else if(action==="item.remove"){
   managerOnly();
   const up=await db.from("school_requirement_items").update({active:false}).eq("school_id",sid).eq("id",validateUuid(body.itemId,"item")).select("id");
   if(up.error||!up.data?.length)throw new ApiError(404,"Item not found");
   result={removed:true};
  }else if(action==="mark"){
   if(!(ctx.manager||ctx.staff))throw new ApiError(403,"You cannot change the checklist");
   const status=STATUSES.includes(body.status)?body.status:null;if(!status)throw new ApiError(400,"Choose done, missing or not needed");
   const itemId=validateUuid(body.itemId,"item");
   const ids=(Array.isArray(body.studentIds)?body.studentIds:[body.studentId]).slice(0,300).map(x=>validateUuid(x,"student"));
   if(!ids.length)throw new ApiError(400,"Choose a student");
   const item=await checked(db.from("school_requirement_items").select("id").eq("school_id",sid).eq("id",itemId).eq("active",true).maybeSingle());
   if(!item)throw new ApiError(404,"Item not found");
   const okStudents=await checked(db.from("school_students").select("id").eq("school_id",sid).in("id",ids));
   if(okStudents.length!==new Set(ids).size)throw new ApiError(404,"Student not found");
   const note=String(body.note??"").trim().slice(0,300);
   const up=await db.from("school_student_requirements").upsert(ids.map(id=>({school_id:sid,student_id:id,item_id:itemId,status,note,updated_by:user.id,updated_at:new Date().toISOString()})),{onConflict:"student_id,item_id"});
   if(up.error)throw new ApiError(400,"The checklist could not be saved");
   result={count:ids.length,status};
  }else if(action==="bill.add"){
   // Bill one student: either a fee the school already set, or a new charge just for this student.
   if(!ctx.billing.bill)throw new ApiError(403,"You do not have the right to bill students");
   if(!ctx.year)throw new ApiError(400,"Set the current school year first in School Settings");
   const studentId=validateUuid(body.studentId,"student");
   const st=await checked(db.from("school_students").select("id,first_name,last_name,status").eq("school_id",sid).eq("id",studentId).maybeSingle());
   if(!st||st.status!=="active")throw new ApiError(404,"Student not found");
   const en=await checked(db.from("school_student_enrollments").select("class_id").eq("school_id",sid).eq("student_id",studentId).eq("academic_year_id",ctx.year.id).eq("status","active").maybeSingle());
   if(!en)throw new ApiError(400,"Put this student in a class for "+ctx.year.name+" first (Students & Admissions), then bill them");
   const name=st.first_name+" "+st.last_name;
   let feeId;
   if(body.feeId){feeId=validateUuid(body.feeId,"fee");}
   else{
    if(!ctx.billing.newFee)throw new ApiError(403,"Only people who can set school fees can add a new charge");
    const kind=BILL_KINDS.find(k=>k[0]===body.kind)||BILL_KINDS[BILL_KINDS.length-1];
    const what=text(body.label||kind[1],"What the bill is for",2,70);
    const amount=Number(body.amount);if(!Number.isInteger(amount)||amount<1||amount>100000000)throw new ApiError(400,"Enter the amount in whole Rwandan francs");
    const due=String(body.dueOn||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(due))throw new ApiError(400,"Choose the due date");
    feeId=await checked(db.rpc("school_fee_create_catalog",{p_school:sid,p_year:ctx.year.id,p_class:en.class_id,p_category:kind[2],
     p_label:(what+" - "+name+" only").slice(0,120),p_term:String(body.term||"").slice(0,50),p_amount:amount,p_due:due,p_actor:user.id}));
    if(feeId&&typeof feeId==="object")feeId=feeId.id||feeId.fee_id||Object.values(feeId)[0];
   }
   await checked(db.rpc("school_fee_issue_invoice",{p_school:sid,p_fee:feeId,p_student:studentId,p_actor:user.id}));
   // A new charge belongs to this one student: switch the fee off at once so it can never be billed to the class.
   if(!body.feeId)await checked(db.rpc("school_fee_disable_catalog",{p_school:sid,p_fee:feeId,p_reason:"One-off charge for "+name+" only",p_actor:user.id}));
   const inv=await checked(db.from("school_fee_invoices").select("invoice_number,description,amount_rwf,due_on").eq("school_id",sid).eq("student_id",studentId).eq("fee_id",feeId).maybeSingle());
   const told=inv?await notifyFamilies(db,sid,user.id,[{studentId,body:billText(name,inv.description,inv.amount_rwf,inv.due_on)}]):0;
   result={invoice:inv?.invoice_number||"",amount:Number(inv?.amount_rwf||0),description:inv?.description||"",parentsTold:told>0};
  }else if(action==="fees.remind"||action==="fees.remindAll"){
   if(!(ctx.manager||ctx.finance||ctx.record))throw new ApiError(403,"Only the owner, principals and the bursar can send fee reminders");
   let ids;
   if(action==="fees.remind")ids=[validateUuid(body.studentId,"student")];
   else ids=(await checked(db.from("school_students").select("id").eq("school_id",sid).eq("status","active").limit(5000))).map(x=>x.id);
   const bal=await studentBalances(db,sid,ids);
   if(action==="fees.remind"&&!bal.get(ids[0]))throw new ApiError(400,"This student owes nothing, so there is nothing to remind");
   const owing=[...bal.keys()];
   const names=new Map();
   for(let i=0;i<owing.length;i+=400)for(const st of await checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",sid).in("id",owing.slice(i,i+400))))names.set(st.id,st.first_name+" "+st.last_name);
   const sent=await notifyFamilies(db,sid,user.id,owing.map(id=>({studentId:id,body:reminderText(names.get(id)||"your child",bal.get(id),school.name)})));
   if(action==="fees.remind"&&!sent)throw new ApiError(400,"This student has no parent with a login yet. Add a parent first.");
   result={owing:owing.length,sent,noParent:owing.length-sent};
  }else if(action==="photo.set"||action==="photo.remove"){
   // Passport photo: the owner, principals and office staff who keep student records.
   if(!(ctx.manager||ctx.staff))throw new ApiError(403,"You cannot change student photos");
   const studentId=validateUuid(body.studentId,"student");
   const st=await checked(db.from("school_students").select("id").eq("school_id",sid).eq("id",studentId).maybeSingle());
   if(!st)throw new ApiError(404,"Student not found");
   result=action==="photo.set"?{studentId,...await saveStudentPhoto(db,sid,studentId,body.image)}:{studentId,...await removeStudentPhoto(db,sid,studentId)};
  }else if(action==="parent.add"){
   if(!ctx.manager)throw new ApiError(403,"Only the school owner or a principal can add a parent");
   const studentId=validateUuid(body.studentId,"student");
   const phone=normalPhone(body.phone);if(!phone)throw new ApiError(400,"Enter the parent's phone number like 0788123456");
   const relationship=["parent","legal_guardian"].includes(body.relationship)?body.relationship:"parent";
   const r=await linkParentByPhone(db,user.id,{school,studentId,phone,name:body.name,relationship});
   result={username:r.username,password:r.password,name:r.name,existing:r.existing};
  }else if(action==="student.edit"){
   if(!ctx.enrol)throw new ApiError(403,"You need the right to manage enrolled students");
   const studentId=validateUuid(body.studentId,"student");
   const first=text(body.first,"First name",1,90),last=text(body.last,"Last name",1,90);
   const dob=String(body.dateOfBirth||"");if(dob&&!/^\d{4}-\d{2}-\d{2}$/.test(dob))throw new ApiError(400,"Choose the date of birth");
   result=await checked(db.rpc("school_student_edit",{p_school:sid,p_student:studentId,p_first:first,p_last:last,p_dob:dob||null,p_class:body.classId?validateUuid(body.classId,"class"):null,p_actor:user.id}));
   // The name shown when the student signs in follows the change.
   try{
    const acc=await checked(db.from("school_student_accounts").select("auth_user_id").eq("school_id",sid).eq("student_id",studentId).maybeSingle());
    if(acc){const {data}=await db.auth.admin.getUserById(acc.auth_user_id);const m=data?.user?.user_metadata||{};if(m.student_login)await db.auth.admin.updateUserById(acc.auth_user_id,{user_metadata:{...m,display_name:first+" "+last}});}
   }catch{}
  }else if(action==="student.remove"){
   if(!ctx.enrol)throw new ApiError(403,"You need the right to manage enrolled students");
   result=await checked(db.rpc("school_student_remove",{p_school:sid,p_student:validateUuid(body.studentId,"student"),p_reason:text(body.reason,"The reason",8,400),p_cancel_bills:ctx.owner&&body.cancelBills===true,p_actor:user.id}));
  }else if(action==="student.restore"){
   if(!ctx.enrol)throw new ApiError(403,"You need the right to manage enrolled students");
   result=await checked(db.rpc("school_student_restore",{p_school:sid,p_student:validateUuid(body.studentId,"student"),p_actor:user.id}));
  }else if(action==="student.free"){
   if(!ctx.owner)throw new ApiError(403,"Only the school owner can let a student study free");
   const free=body.free===true;
   result=await checked(db.rpc("school_student_set_free",{p_school:sid,p_student:validateUuid(body.studentId,"student"),p_free:free,p_reason:free?text(body.reason,"The reason",8,400):null,p_clear:free&&body.clear===true,p_actor:user.id}));
  }else if(action==="parent.edit"){
   if(!ctx.manager)throw new ApiError(403,"Only the school owner or a principal can edit a parent");
   const phone=body.phone?normalPhone(body.phone):"";if(body.phone&&!phone)throw new ApiError(400,"Enter the parent's phone number like 0788123456");
   result=await changeParent(db,{school,userId:validateUuid(body.userId,"parent"),name:text(body.name,"The parent's name",2,60),phone});
  }else if(action==="parent.unlink"){
   if(!ctx.manager)throw new ApiError(403,"Only the school owner or a principal can remove a parent");
   result=await unlinkParent(db,{school,userId:validateUuid(body.userId,"parent"),studentId:validateUuid(body.studentId,"student")});
  }else if(action==="parent.reset"){
   if(!ctx.manager)throw new ApiError(403,"Only the school owner or a principal can reset a parent's password");
   result=await resetParentPassword(db,{school,studentId:validateUuid(body.studentId,"student"),userId:validateUuid(body.userId,"parent")});
  }else if(action==="message.send"){
   // The owner, principals and the people who handle fees (bursar, cashier) write to parents.
   if(!(ctx.manager||ctx.finance||ctx.record))throw new ApiError(403,"Only the school owner, a principal or the bursar can message parents");
   const studentId=validateUuid(body.studentId,"student");
   const st=await checked(db.from("school_students").select("id").eq("school_id",sid).eq("id",studentId).maybeSingle());
   if(!st)throw new ApiError(404,"Student not found");
   const msg=text(body.text,"The message",2,2000);
   const parents=await checked(db.from("school_guardian_links").select("auth_user_id").eq("school_id",sid).eq("student_id",studentId).eq("active",true).limit(10));
   if(!parents.length)throw new ApiError(400,"This student has no parent with a login yet. Add a parent first.");
   const ins=await db.from("school_family_notices").insert({school_id:sid,student_id:studentId,body:msg,sent_by:user.id}).select("id").single();
   if(ins.error)throw new ApiError(400,"The message could not be sent");
   result={id:ins.data.id,parents:parents.length};
  }else throw new ApiError(400,"Unknown student records action");
  const {password:_pw,...safe}=result||{};
  await db.from("school_admin_audit").insert({school_id:sid,actor_id:user.id,event:"student_records."+action,metadata:{result:safe}});
  return Response.json({ok:true,result},{headers:noStore});
 }catch(e){return jsonError(e);}
}

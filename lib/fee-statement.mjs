import {checked} from "./platform-server.js";
import {Pdf,fit,sizeToFit} from "./pdf-lite.mjs";

// One student's fee statement: every bill, confirmed payment and waiver in date order with a
// running balance. Payments still waiting for approval are listed apart and do not count yet.
const KIND={tuition:"School fees",registration:"Registration",boarding:"Boarding",transport:"Transport",meals:"Meals",examination:"Exams",other:"Other"};
const METHOD={mtn_momo:"MTN MoMo",airtel_money:"Airtel Money",bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};
export const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const day=d=>{const s=String(d||"").slice(0,10);const [y,m,dd]=s.split("-");return y&&m&&dd?dd+"/"+m+"/"+y:"";};

export async function loadStatement(db,school,studentId){
 const sid=school.id;
 const [student,site,invoices]=await Promise.all([
  checked(db.from("school_students").select("id,student_code,first_name,last_name").eq("school_id",sid).eq("id",studentId).maybeSingle()),
  checked(db.from("platform_school_sites").select("logo_url,primary_color,contact_email,contact_phone").eq("school_id",sid).maybeSingle()),
  checked(db.from("school_fee_invoices").select("id,invoice_number,class_id,category,description,term_label,amount_rwf,due_on,issued_at").eq("school_id",sid).eq("student_id",studentId).eq("status","issued").order("issued_at").limit(500))]);
 if(!student)return null;
 const ids=invoices.map(i=>i.id);
 const [payments,credits,receipts,classes]=ids.length?await Promise.all([
  checked(db.from("school_fee_payments").select("id,invoice_id,amount_rwf,method,reference,paid_on,status,proposed_at").eq("school_id",sid).in("invoice_id",ids).limit(2000)),
  checked(db.from("school_fee_credits").select("invoice_id,amount_rwf,reason,approved_at").eq("school_id",sid).in("invoice_id",ids).limit(2000)),
  checked(db.from("school_fee_receipts").select("payment_id,receipt_number,status").eq("school_id",sid).in("invoice_id",ids).limit(2000)),
  checked(db.from("school_classes").select("id,name,section").eq("school_id",sid).in("id",[...new Set(invoices.map(i=>i.class_id))]))]):[[],[],[],[]];
 const rct=new Map(receipts.filter(r=>r.status==="active").map(r=>[r.payment_id,r.receipt_number]));
 const inv=new Map(invoices.map(i=>[i.id,i]));
 const events=[];
 for(const i of invoices)events.push({date:String(i.issued_at).slice(0,10),ref:i.invoice_number,what:(i.description||KIND[i.category]||"Bill")+(i.term_label?" ("+i.term_label+")":""),charge:Number(i.amount_rwf),paid:0,order:0});
 for(const p of payments.filter(p=>p.status==="posted"))events.push({date:p.paid_on,ref:rct.get(p.id)||"Payment",what:"Payment, "+(METHOD[p.method]||p.method)+" ref "+p.reference+" - "+(inv.get(p.invoice_id)?.description||""),charge:0,paid:Number(p.amount_rwf),order:1});
 for(const c of credits)events.push({date:String(c.approved_at).slice(0,10),ref:"Waiver",what:"Waived: "+c.reason,charge:0,paid:Number(c.amount_rwf),order:2});
 events.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.order-b.order);
 let bal=0;for(const e of events){bal+=e.charge-e.paid;e.balance=bal;}
 const billed=events.reduce((a,e)=>a+e.charge,0),paid=events.filter(e=>e.order===1).reduce((a,e)=>a+e.paid,0),waived=events.filter(e=>e.order===2).reduce((a,e)=>a+e.paid,0);
 const pending=payments.filter(p=>p.status==="pending").map(p=>({date:p.paid_on,what:(METHOD[p.method]||p.method)+" ref "+p.reference,amount:Number(p.amount_rwf)}));
 const lastClass=invoices.length?classes.find(c=>c.id===invoices[invoices.length-1].class_id):null;
 return {school:{name:school.name,code:school.school_code,color:/^#[0-9a-f]{6}$/i.test(site?.primary_color||"")?site.primary_color:"#204a78",logoUrl:site?.logo_url||null,email:site?.contact_email||"",phone:site?.contact_phone||""},
  student:{name:student.first_name+" "+student.last_name,code:student.student_code,className:lastClass?[lastClass.name,lastClass.section].filter(Boolean).join(" "):""},
  events,pending,totals:{billed,paid,waived,balance:billed-paid-waived},generated:new Date().toISOString()};
}

export function statementPdf(s,logo){
 const pdf=new Pdf(),W=pdf.w,M=40,c=s.school.color;
 const head=()=>{
  pdf.rect(0,0,W,92,{fill:c});
  let x=M;
  if(logo){pdf.jpeg(logo.bytes,logo.width,logo.height,M,16,60,60);x=M+72;}
  const z=sizeToFit(s.school.name,[20,17,14,12],W-x-170,true);
  pdf.text(x,42,fit(s.school.name,z,W-x-170,true),{size:z,bold:true,color:"#ffffff"});
  pdf.text(x,62,[s.school.code,s.school.phone,s.school.email].filter(Boolean).join("  ·  "),{size:9,color:"#e5e7eb"});
  pdf.text(W-M,42,"FEE STATEMENT",{size:14,bold:true,color:"#ffffff",align:"right"});
  pdf.text(W-M,60,"Printed "+day(s.generated),{size:9,color:"#e5e7eb",align:"right"});
 };
 head();
 let y=118;
 pdf.text(M,y,"Student",{size:9,color:"#6b7280"});pdf.text(M+190,y,"Student ID",{size:9,color:"#6b7280"});pdf.text(M+330,y,"Class",{size:9,color:"#6b7280"});
 y+=16;pdf.text(M,y,fit(s.student.name,13,180,true),{size:13,bold:true});pdf.text(M+190,y,s.student.code,{size:12,bold:true});pdf.text(M+330,y,fit(s.student.className||"-",12,W-M-370),{size:12});
 y+=26;
 const boxes=[["Total billed",s.totals.billed,"#111827"],["Paid",s.totals.paid,"#15803d"],["Waived",s.totals.waived,"#6b7280"],["Balance due",s.totals.balance,s.totals.balance>0?"#b91c1c":"#15803d"]];
 const bw=(W-2*M-30)/4;
 boxes.forEach(([l,v,col],i)=>{const bx=M+i*(bw+10);pdf.rect(bx,y,bw,48,{fill:"#f3f4f6"});pdf.text(bx+10,y+17,l,{size:8,color:"#6b7280"});pdf.text(bx+10,y+36,rwf(v),{size:12,bold:true,color:col});});
 y+=70;
 const cols=[[M,"Date"],[M+62,"Reference"],[M+150,"Details"],[W-M-170,"Charged"],[W-M-90,"Paid"],[W-M,"Balance"]];
 const tableHead=()=>{pdf.rect(M,y-12,W-2*M,18,{fill:c});cols.forEach(([x,l],i)=>pdf.text(x+(i>=3?0:4),y,l,{size:8,bold:true,color:"#ffffff",align:i>=3?"right":"left"}));y+=18;};
 tableHead();
 if(!s.events.length){pdf.text(M+4,y+4,"No bills yet.",{size:9,color:"#6b7280"});y+=20;}
 s.events.forEach((e,i)=>{
  if(y>780){pdf.page();head();y=120;tableHead();}
  if(i%2)pdf.rect(M,y-11,W-2*M,16,{fill:"#f9fafb"});
  pdf.text(M+4,y,day(e.date),{size:8});pdf.text(M+66,y,fit(e.ref,8,84),{size:8});
  pdf.text(M+154,y,fit(e.what,8,W-M-170-M-154-50),{size:8});
  pdf.text(W-M-170,y,e.charge?rwf(e.charge):"",{size:8,align:"right"});
  pdf.text(W-M-90,y,e.paid?rwf(e.paid):"",{size:8,color:"#15803d",align:"right"});
  pdf.text(W-M,y,rwf(e.balance),{size:8,bold:true,align:"right"});
  y+=16;
 });
 pdf.line(M,y-6,W-M,y-6);
 y+=8;pdf.text(W-M,y,"Balance due: "+rwf(s.totals.balance),{size:12,bold:true,color:s.totals.balance>0?"#b91c1c":"#15803d",align:"right"});
 if(s.pending.length){
  y+=26;if(y>760){pdf.page();head();y=120;}
  pdf.text(M,y,"Payments received but still being checked (not counted above):",{size:9,bold:true,color:"#b45309"});
  for(const p of s.pending){y+=14;if(y>800){pdf.page();head();y=120;}pdf.text(M+8,y,day(p.date)+"   "+p.what+"   "+rwf(p.amount),{size:8,color:"#92400e"});}
 }
 const pages=pdf.pages.length;
 pdf.pages.forEach((ops,i)=>{pdf.cur=ops;pdf.text(M,820,s.school.name+" · Fee statement for "+s.student.name+" ("+s.student.code+")",{size:7,color:"#9ca3af"});pdf.text(W-M,820,"Page "+(i+1)+" of "+pages,{size:7,color:"#9ca3af",align:"right"});});
 return pdf.bytes();
}

export function statementSheets(s){
 return [{name:"Statement",title:s.school.name+" - Fee statement - "+s.student.name+" ("+s.student.code+")",
  columns:[{header:"Date",width:12},{header:"Reference",width:18},{header:"Details",width:56},{header:"Charged (RWF)",width:16,type:"int"},{header:"Paid (RWF)",width:16,type:"int"},{header:"Balance (RWF)",width:16,type:"int"}],
  rows:[...s.events.map(e=>[day(e.date),e.ref,e.what,e.charge||null,e.paid||null,e.balance]),[],["","","Total billed",s.totals.billed,null,null],["","","Paid",null,s.totals.paid,null],["","","Waived",null,s.totals.waived,null],["","","Balance due",null,null,s.totals.balance],
   ...(s.pending.length?[[],["","","Payments still being checked (not counted)"],...s.pending.map(p=>[day(p.date),"",p.what,null,p.amount,null])]:[])]}];
}

import {Pdf,fit,sizeToFit} from "./pdf-lite.mjs";
// Payroll files made in the browser: the month's pay sheet (PDF and Excel) and one payslip per person.
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const METHOD={mtn_momo:"MTN MoMo",airtel_money:"Airtel Money",bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};
const STATUS={draft:"Prepared, not yet approved",approved:"Approved, ready to pay",paid:"Paid",cancelled:"Cancelled"};
export const monthLabel=p=>{const [y,m]=String(p).split("-");return ["January","February","March","April","May","June","July","August","September","October","November","December"][Number(m)-1]+" "+y;};
const day=t=>{const s=String(t||"").slice(0,10);const [y,m,d]=s.split("-");return d?d+"/"+m+"/"+y:"";};

function header(pdf,school,title,sub){
 const W=pdf.w,M=40;pdf.rect(0,0,W,80,{fill:"#204a78"});
 const z=sizeToFit(school,[18,15,13,11],W-M-200,true);
 pdf.text(M,38,fit(school,z,W-M-200,true),{size:z,bold:true,color:"#ffffff"});
 pdf.text(W-M,36,title,{size:13,bold:true,color:"#ffffff",align:"right"});
 pdf.text(W-M,54,sub,{size:9,color:"#e5e7eb",align:"right"});
}

const n=v=>Number(v||0),num=v=>n(v)?n(v).toLocaleString("en-US"):"";
const plus=l=>n(l.bonus_rwf)+n(l.reimburse_rwf),minus=l=>n(l.deductions_rwf)+n(l.charges_rwf);
// A bank account already names its bank, so "Bank transfer" is left out to keep the number readable.
const paidTo=(l,m,a)=>[m[l.auth_user_id]==="bank_transfer"&&a[l.auth_user_id]?"":METHOD[m[l.auth_user_id]],a[l.auth_user_id]].filter(Boolean).join(" ");

export function paySheetPdf(school,run,methodBy={},accountBy={}){
 const pdf=new Pdf(),W=pdf.w,M=40;
 const head=()=>header(pdf,school,"SALARIES "+monthLabel(run.period).toUpperCase(),STATUS[run.status]||run.status);
 head();let y=108;
 const cols=[[M,"Name"],[M+122,"Job"],[M+186,"Paid to"],[W-M-155,"Salary"],[W-M-108,"Added"],[W-M-58,"Taken off"],[W-M,"To pay (RWF)"]];
 const th=()=>{pdf.rect(M,y-12,W-2*M,18,{fill:"#204a78"});cols.forEach(([x,l],i)=>pdf.text(x+(i<3?4:-2),y,l,{size:8,bold:true,color:"#ffffff",align:i<3?"left":"right"}));y+=18;};
 th();
 run.lines.forEach((l,i)=>{
  if(y>770){pdf.page();head();y=108;th();}
  if(i%2)pdf.rect(M,y-11,W-2*M,16,{fill:"#f9fafb"});
  pdf.text(M+4,y,fit(l.name,8,114),{size:8});pdf.text(M+126,y,fit(l.job_title||"",8,56),{size:8});
  const to=paidTo(l,methodBy,accountBy);pdf.text(M+190,y,fit(to,sizeToFit(to,[8,7,6],130,false),130),{size:sizeToFit(to,[8,7,6],130,false)});
  pdf.text(W-M-157,y,n(l.base_rwf).toLocaleString("en-US"),{size:8,align:"right"});pdf.text(W-M-110,y,num(plus(l)),{size:8,align:"right"});
  pdf.text(W-M-60,y,num(minus(l)),{size:8,align:"right"});pdf.text(W-M-2,y,n(l.net_rwf).toLocaleString("en-US"),{size:8,bold:true,align:"right"});y+=16;
 });
 pdf.line(M,y-6,W-M,y-6);y+=10;
 pdf.text(W-M,y,"Total to pay: "+rwf(run.total_rwf)+"  ·  "+run.lines.length+" people",{size:12,bold:true,align:"right"});
 y+=44;if(y>760){pdf.page();head();y=120;}
 [["Prepared by",""],["Approved by (owner)",run.approved_at?day(run.approved_at):""],["Paid on",run.paid_at?day(run.paid_at):""]].forEach(([l,v],i)=>{const x=M+i*175;pdf.line(x,y,x+150,y,{color:"#9ca3af"});pdf.text(x,y+12,l+(v?" · "+v:""),{size:8,color:"#6b7280"});});
 return pdf.bytes();
}

export function payslipsPdf(school,run,lines,methodBy={},accountBy={}){
 const pdf=new Pdf(),W=pdf.w,M=50;let first=true;
 for(const l of lines){
  if(!first)pdf.page();first=false;
  header(pdf,school,"PAYSLIP",monthLabel(run.period));
  let y=120;
  pdf.text(M,y,"Name",{size:9,color:"#6b7280"});pdf.text(M+260,y,"Job",{size:9,color:"#6b7280"});
  y+=16;pdf.text(M,y,fit(l.name,14,250,true),{size:14,bold:true});pdf.text(M+260,y,fit(l.job_title||"-",12,W-M-310),{size:12});
  y+=24;pdf.text(M,y,"Pay month: "+monthLabel(run.period)+"     Paid by: "+fit(paidTo(l,methodBy,accountBy)||"-",9,190)+"     Status: "+(STATUS[run.status]||run.status),{size:9,color:"#374151"});
  y+=30;
  const row=(label,val,opt={})=>{pdf.rect(M,y-13,W-2*M,22,{fill:opt.fill||"#ffffff",stroke:"#e5e7eb"});pdf.text(M+10,y+2,label,{size:10,bold:!!opt.bold});pdf.text(W-M-10,y+2,val,{size:opt.size||10,bold:!!opt.bold,color:opt.color||"#111827",align:"right"});y+=22;};
  row("Monthly salary",rwf(l.base_rwf));
  row("Bonus","+ "+rwf(l.bonus_rwf));
  row("Deductions","- "+rwf(l.deductions_rwf));
  for(const i of l.items||[])row(fit(i.label,10,W-2*M-150),(i.amount<0?"- ":"+ ")+rwf(Math.abs(i.amount)));
  if(!l.items?.length){if(n(l.reimburse_rwf))row("Money paid back","+ "+rwf(l.reimburse_rwf));if(n(l.charges_rwf))row("Canteen, advances and other","- "+rwf(l.charges_rwf));}
  if(l.note)row("Note: "+fit(l.note,9,W-2*M-140),"",{});
  row(run.status==="paid"?"Amount paid":"Amount to pay",rwf(l.net_rwf),{fill:"#ecfdf5",bold:true,size:13,color:"#15803d"});
  y+=60;pdf.line(M,y,M+180,y,{color:"#9ca3af"});pdf.text(M,y+12,"For the school",{size:8,color:"#6b7280"});
  pdf.line(W-M-180,y,W-M,y,{color:"#9ca3af"});pdf.text(W-M-180,y+12,"Received by "+fit(l.name,8,120),{size:8,color:"#6b7280"});
  pdf.text(M,800,school+" · Payslip "+monthLabel(run.period)+" · "+l.name,{size:7,color:"#9ca3af"});
 }
 return pdf.bytes();
}

export function paySheets(school,run,methodBy={},accountBy={}){
 return [{name:"Salaries",title:school+" - Salaries "+monthLabel(run.period)+" ("+(STATUS[run.status]||run.status)+")",
  columns:[{header:"Name",width:28},{header:"Job",width:20},{header:"Paid by",width:16},{header:"Account",width:28},{header:"Salary (RWF)",width:16,type:"int"},{header:"Bonus (RWF)",width:14,type:"int"},{header:"Money paid back (RWF)",width:20,type:"int"},{header:"Canteen, advances, other (RWF)",width:28,type:"int"},{header:"Deductions (RWF)",width:16,type:"int"},{header:"To pay (RWF)",width:16,type:"int"},{header:"Note",width:30},{header:"Checked by",width:18}],
  rows:[...run.lines.map(l=>[l.name,l.job_title||"",METHOD[methodBy[l.auth_user_id]]||"",accountBy[l.auth_user_id]||"",Number(l.base_rwf),Number(l.bonus_rwf),n(l.reimburse_rwf),n(l.charges_rwf),Number(l.deductions_rwf),Number(l.net_rwf),l.note||"",l.checkedByName||""]),[],
   ["Total","","","",run.lines.reduce((a,l)=>a+Number(l.base_rwf),0),run.lines.reduce((a,l)=>a+Number(l.bonus_rwf),0),run.lines.reduce((a,l)=>a+n(l.reimburse_rwf),0),run.lines.reduce((a,l)=>a+n(l.charges_rwf),0),run.lines.reduce((a,l)=>a+Number(l.deductions_rwf),0),Number(run.total_rwf),"",""]]}];
}

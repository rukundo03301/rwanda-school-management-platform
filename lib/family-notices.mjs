import {checked} from "./platform-server.js";
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const day=d=>{const [y,m,dd]=String(d||"").slice(0,10).split("-");return dd&&m&&y?dd+"/"+m+"/"+y:"";};

// Writes school-to-parent messages (family dashboard + bell) for students who have a parent with a login.
// Never throws: a message that cannot be written must not undo a bill or a payment.
export async function notifyFamilies(db,schoolId,actorId,items){
 try{
  const list=items.filter(x=>x&&x.studentId&&x.body);if(!list.length)return 0;
  const ids=[...new Set(list.map(x=>x.studentId))];let withParent=new Set();
  for(let i=0;i<ids.length;i+=500){
   const rows=await checked(db.from("school_guardian_links").select("student_id").eq("school_id",schoolId).eq("active",true).in("student_id",ids.slice(i,i+500)).limit(5000));
   for(const r of rows)withParent.add(r.student_id);
  }
  const rows=list.filter(x=>withParent.has(x.studentId)).map(x=>({school_id:schoolId,student_id:x.studentId,body:String(x.body).slice(0,2000),sent_by:actorId}));
  for(let i=0;i<rows.length;i+=500)await checked(db.from("school_family_notices").insert(rows.slice(i,i+500)));
  return rows.length;
 }catch{return 0;}
}

// What one student still owes, bill by bill (issued bills, confirmed payments and waivers only).
export async function studentBalances(db,schoolId,studentIds){
 const out=new Map();if(!studentIds.length)return out;
 const inv=[];
 for(let i=0;i<studentIds.length;i+=400)inv.push(...await checked(db.from("school_fee_invoices").select("id,student_id,description,amount_rwf,due_on").eq("school_id",schoolId).eq("status","issued").in("student_id",studentIds.slice(i,i+400)).limit(10000)));
 const paid=new Map();
 for(let i=0;i<inv.length;i+=400){
  const ids=inv.slice(i,i+400).map(x=>x.id);
  const [p,c]=await Promise.all([
   checked(db.from("school_fee_payments").select("invoice_id,amount_rwf").eq("school_id",schoolId).eq("status","posted").in("invoice_id",ids).limit(10000)),
   checked(db.from("school_fee_credits").select("invoice_id,amount_rwf").eq("school_id",schoolId).in("invoice_id",ids).limit(10000))]);
  for(const r of [...p,...c])paid.set(r.invoice_id,(paid.get(r.invoice_id)||0)+Number(r.amount_rwf));
 }
 for(const x of inv){const owe=Number(x.amount_rwf)-(paid.get(x.id)||0);if(owe<=0)continue;
  if(!out.has(x.student_id))out.set(x.student_id,{total:0,bills:[]});
  const o=out.get(x.student_id);o.total+=owe;o.bills.push({description:x.description,owe,dueOn:x.due_on});}
 return out;
}

export function reminderText(name,b,school){
 const lines=b.bills.slice(0,6).map(x=>"- "+x.description+": "+rwf(x.owe)+(x.dueOn?" (due "+day(x.dueOn)+")":""));
 return "Fee reminder from "+school+" for "+name+".\n"+lines.join("\n")+(b.bills.length>6?"\n- and "+(b.bills.length-6)+" more":"")+
  "\nTotal still to pay: "+rwf(b.total)+".\nYou can see every bill and download the statement under Fees on your parent page. Thank you.";
}
export const billText=(name,desc,amount,due)=>"New bill for "+name+": "+desc+", "+rwf(amount)+(due?", due "+day(due):"")+". See Fees on your parent page for details.";
export const billChangedText=(name,desc,amount,due)=>"Bill changed for "+name+": "+desc+" is now "+rwf(amount)+(due?", due "+day(due):"")+". See Fees on your parent page for details.";
export const correctedText=(name,amount,desc,receipt,balance)=>"Payment corrected for "+name+": "+rwf(amount)+" for "+desc+(receipt?". New receipt "+receipt+" replaces the old one":"")+". "+(balance>0?"Still to pay: "+rwf(balance)+".":"All fees are paid. Thank you.");
export const paidText=(name,amount,desc,receipt,balance)=>"Payment confirmed for "+name+": "+rwf(amount)+" for "+desc+(receipt?" (receipt "+receipt+")":"")+". "+(balance>0?"Still to pay: "+rwf(balance)+".":"All fees are paid. Thank you.");

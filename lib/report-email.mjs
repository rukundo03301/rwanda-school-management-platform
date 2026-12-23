import {checked} from "./platform-server.js";
import {esc} from "./school-mail.mjs";
import {STUDENT_LOGIN_DOMAIN} from "./school-roles.mjs";
import {reportRows,reportSummary} from "./report-summary.mjs";

// A published term report sent to the family by email: the marks table, the summary and a link
// to the full report on the school portal. Addresses come from the parents' and
// students' own sign-in emails and from the emails written on the admission form.
// Sending needs BREVO_API_KEY (send-only Brevo key) in the Vercel production env; without it the
// Review page offers "Open in my email app" instead.

const okEmail=v=>{const s=String(v||"").trim().toLowerCase();return s.length<=254&&/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/.test(s)&&!s.endsWith("@"+STUDENT_LOGIN_DOMAIN)&&!/\.(test|invalid|example|localhost)$/.test(s)?s:"";};

export const validReportEmail=okEmail;

// studentId -> [{email,name,student}] for the given students: their parents, and the student when the
// school wrote the student's own email (each address once per student).
export async function familyEmails(db,schoolId,studentIds){
 const out=new Map(studentIds.map(id=>[id,[]]));
 if(!studentIds.length)return out;
 const add=(sid,email,name,student=false)=>{const e=okEmail(email);if(!e||!out.has(sid))return;const l=out.get(sid);if(!l.some(x=>x.email===e))l.push({email:e,name:String(name||"").slice(0,90),student});};
 for(let i=0;i<studentIds.length;i+=300){
  const ids=studentIds.slice(i,i+300);
  const [links,students,accounts]=await Promise.all([
   checked(db.from("school_guardian_links").select("student_id,auth_user_id").eq("school_id",schoolId).eq("active",true).in("student_id",ids).limit(3000)),
   checked(db.from("school_students").select("id,source_application_id").eq("school_id",schoolId).in("id",ids)),
   checked(db.from("school_student_accounts").select("student_id,auth_user_id").eq("school_id",schoolId).eq("active",true).in("student_id",ids))]);
  const appIds=students.map(s=>s.source_application_id).filter(Boolean);
  const apps=appIds.length?await checked(db.from("school_admission_applications").select("id,details").eq("school_id",schoolId).in("id",appIds)):[];
  const appBy=new Map(apps.map(a=>[a.id,a]));
  for(const s of students)for(const p of appBy.get(s.source_application_id)?.details?.parents||[])add(s.id,p?.email,p?.name);
  for(const s of students)add(s.id,appBy.get(s.source_application_id)?.details?.studentEmail,"",true);
  const people=[...links.map(l=>({...l,student:false})),...accounts.map(a=>({...a,student:true}))];
  for(let k=0;k<people.length;k+=25)await Promise.all(people.slice(k,k+25).map(async l=>{
   const {data}=await db.auth.admin.getUserById(l.auth_user_id);
   const meta=data?.user?.user_metadata||{};
   add(l.student_id,data?.user?.email,meta.display_name||meta.full_name||"",l.student);
  }));
 }
 return out;
}

export function reportEmail({school,student,className,term,yearName,template,content,teacherComment,headComment,url,parentName,to="parent"}){
 const rows=reportRows(template,content),sum=reportSummary(template,content);
 const why=to==="student"?"because this is your report card from "+esc(school):to==="other"?"because "+esc(school)+" sent this report card to this address":"because you are a parent or guardian of "+esc(student)+" at "+esc(school);
 const kind=({nursery:"Early years",primary:"Primary",secondary:"Secondary",tvet:"TSS",university:"University"})[template]||"School";
 const subject=student+": Term "+term+" report card · "+school;
 const head=(template==="nursery"?["Area","Level","Notes"]:template==="tvet"?["Module","Marks","Competence"]:["Subject","Marks","Grade"]);
 const text="Hello"+(parentName?" "+parentName:"")+",\n\n"+school+" has published the Term "+term+(yearName?" ("+yearName+")":"")+" report card of "+student+(className?", "+className:"")+".\n\n"+
  rows.map(r=>"- "+r[0]+": "+r[1]+(r[2]?" ("+r[2]+")":"")).join("\n")+(rows.length?"\n\n":"")+
  sum.map(([k,v])=>k+": "+v).join("\n")+(sum.length?"\n":"")+
  (teacherComment?"\nClass teacher: "+teacherComment:"")+(headComment?"\nHeadteacher: "+headComment:"")+
  "\n\nSee and download the full report card: "+url+"\n\n"+school;
 const td='style="padding:6px 8px;border-bottom:1px solid #e5e7eb"';
 const html='<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:auto;color:#111827">'+
  '<div style="background:#204a78;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0"><h2 style="margin:0;font-size:20px">'+esc(school)+'</h2><div style="opacity:.85">'+esc(kind)+' report card · Term '+esc(term)+(yearName?' · '+esc(yearName):'')+'</div></div>'+
  '<div style="border:1px solid #e5e7eb;border-top:0;padding:22px;border-radius:0 0 12px 12px">'+
  '<p>Hello'+(parentName?' <b>'+esc(parentName)+'</b>':'')+',</p><p>The Term '+esc(term)+' report card of <b>'+esc(student)+'</b>'+(className?' ('+esc(className)+')':'')+' is ready.</p>'+
  (rows.length?'<table style="border-collapse:collapse;width:100%;font-size:14px"><tr style="background:#f3f4f6">'+head.map(h=>'<th style="text-align:left;padding:6px 8px">'+h+'</th>').join("")+'</tr>'+
   rows.map(r=>'<tr><td '+td+'>'+esc(r[0])+'</td><td '+td+'><b>'+esc(r[1])+'</b></td><td '+td+'>'+esc(r[2])+'</td></tr>').join("")+'</table>':'')+
  (sum.length?'<table style="margin-top:14px;font-size:14px">'+sum.map(([k,v])=>'<tr><td style="color:#6b7280;padding:3px 12px 3px 0">'+esc(k)+'</td><td><b>'+esc(v)+'</b></td></tr>').join("")+'</table>':'')+
  (teacherComment?'<p><b>Class teacher:</b> '+esc(teacherComment)+'</p>':'')+(headComment?'<p><b>Headteacher:</b> '+esc(headComment)+'</p>':'')+
  '<p style="text-align:center;margin:22px 0"><a href="'+esc(url)+'" style="background:#1d4ed8;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">See the full report card</a></p>'+
  '<p style="font-size:13px;color:#6b7280">Sign in with your '+(to==="student"?"student":"parent")+' login to see, print or download the full report. No login yet? Ask the school office.</p>'+
  '<p style="font-size:12px;color:#9ca3af">You received this '+why+'.</p></div></div>';
 return {subject,html,text};
}

import {safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import {buildPrimaryAnnual} from "../../lib/primary-annual.mjs";
import {DELIBERATION,SCALE_TEXT} from "../../lib/report-templates.mjs";
import {SignatureLine} from "./SignaturePad.jsx";
import StudentQr from "./StudentQr.jsx";
import "./tvet-report.css";

const dash=v=>v===null||v===undefined||v===""?"—":String(v);
const one=v=>v==null||v===""?"":String(Math.round(Number(v)*10)/10);
const pc=v=>v==null||v===""?"":one(v)+"%";
const day=v=>{if(!v)return "";const d=new Date(v);return Number.isNaN(d.getTime())?"":d.toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"});};

// One-page primary school report: ministry and school header, learner identity with photo,
// Terms 1, 2 and 3 (continuous, exam and total %) per subject with the annual average and grade,
// then averages, positions, conduct, attendance, comments, the decision and the three signatures.
// The term being printed decides which terms are shown: a Term 2 report shows Terms 1 and 2.
export default function PrimaryReportTemplate({report,yearTerms,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,qr,tagline,district,email,phone}){
 const term=Number(report?.term_number||report?.term||1);
 const own={term_number:term,content:report?.content||{},teacher_comment:report?.teacher_comment||"",headteacher_comment:report?.headteacher_comment||""};
 const others=(Array.isArray(yearTerms)?yearTerms:[]).filter(t=>Number(t.term_number)<term).map(t=>({...t,term_number:Number(t.term_number)}));
 const a=buildPrimaryAnnual([...others,own]);
 const published=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const name=student||report?.student_name||"Learner";
 const T=[1,2,3];
 const show=t=>t<=term&&a.terms[t].present;
 const decision=DELIBERATION.find(([k])=>k===a.annual.deliberation)?.[1]||"";
 const span=(t,content,cls)=><td key={t} colSpan={3} className={"tvr-sep "+(cls||"")}>{show(t)?content:""}</td>;
 return <article className="tvr tvr-primary" style={{"--tvr-navy":accent}} aria-label="Primary school report">
  <header className={"tvr-head"+(qr?" with-qr":"")}>
   <div className="tvr-logo">{logoUrl?<img src={logoUrl} alt={"Official logo of "+dash(schoolName)}/>:<span>School logo</span>}</div>
   <div className="tvr-left">
    <b>REPUBLIC OF RWANDA</b><b>MINISTRY OF EDUCATION</b>
    {district&&<span>DISTRICT: <b>{district}</b></span>}
    <span>SCHOOL NAME: <b>{dash(schoolName)}</b></span>
    {email&&<span>EMAIL: {email}</span>}{phone&&<span>TEL: {phone}</span>}
    {tagline&&<em>{tagline}</em>}
   </div>
   <div className="tvr-right">
    <span>ACADEMIC YEAR: <b>{dash(yearName)}</b></span>
    <span>CLASS: <b>{dash(className)}</b></span>
    <span>PUPIL'S NAME: <b>{name}</b></span>
    <span>STUDENT ID: <b>{dash(studentCode)}</b></span>
    <span>TERM: <b>{term}</b></span>
   </div>
   {qr&&<StudentQr className="tvr-qr" schoolCode={schoolCode} token={qr}/>}
   <div className="tvr-photo">{photo?<img src={photo} alt={"Photo of "+name}/>:<span>No photo</span>}</div>
  </header>
  <h1 className="tvr-h1">PUPIL'S PROGRESS REPORT</h1>
  <table className="tvr-grid tvr-pgrid">
   <colgroup><col className="c-name"/>{Array.from({length:11},(_,i)=><col key={i} className="c-n"/>)}</colgroup>
   <thead>
    <tr><th rowSpan={2} className="tvr-name">Subject</th>
     {T.map(t=><th key={t} colSpan={3} className="tvr-sep">TERM {t}</th>)}<th colSpan={2} className="tvr-sep">ANNUAL</th></tr>
    <tr>{T.map(t=>["CA %","Exam %","Total"].map((k,i)=><th key={t+k} className={i===0?"tvr-sep":""}>{k}</th>))}<th className="tvr-sep">Avg %</th><th>Grade</th></tr>
   </thead>
   <tbody>
    {a.rows.map(r=><tr key={r.name}><td className="tvr-name">{r.name}</td>
     {T.map(t=>["ca","ex","to"].map((k,i)=><td key={t+k} className={(i===0?"tvr-sep ":"")+(k==="to"?"tvr-to":"")}>{t<=term?one(r.terms[t]?.[k]):""}</td>))}
     <td className="tvr-sep tvr-to">{one(r.annual)}</td><td className="tvr-to">{r.grade}</td></tr>)}
    {!a.rows.length&&<tr><td colSpan={12}>No subjects recorded.</td></tr>}
   </tbody>
   <tfoot>
    <tr><th>AVERAGE</th>{T.map(t=>span(t,pc(a.terms[t].average)+(a.terms[t].grade?" ("+a.terms[t].grade+")":""),"tvr-big"))}<td colSpan={2} className="tvr-sep tvr-big">{term===3||a.terms[3].present?pc(a.annual.average)+(a.annual.grade?" ("+a.annual.grade+")":""):""}</td></tr>
    <tr><th>POSITION</th>{T.map(t=>span(t,a.terms[t].position))}<td colSpan={2} className="tvr-sep">{a.annual.position}</td></tr>
    <tr><th>CONDUCT</th>{T.map(t=>span(t,a.terms[t].conduct))}<td colSpan={2} className="tvr-sep"></td></tr>
    <tr><th>ATTENDANCE</th>{T.map(t=>span(t,a.terms[t].attendance?a.terms[t].attendance+" days":""))}<td colSpan={2} className="tvr-sep"></td></tr>
    <tr className="tvr-cmt"><th>CLASS TEACHER'S COMMENTS</th>{T.map(t=>span(t,a.terms[t].comment,"tvr-txt"))}<td colSpan={2} className="tvr-sep tvr-txt"></td></tr>
   </tfoot>
  </table>
  <section className="tvr-boxes">
   <div><b>Headteacher's comment</b><p>{own.headteacher_comment||a.annual.headteacher||"—"}</p></div>
   <div><b>Decision</b><p className="tvr-dec">{decision||(term<3?"Given after Term 3":"—")}</p></div>
   <div><b>Grading</b><p>{SCALE_TEXT.primary}. CA: continuous assessment. Total = 50% CA + 50% exam. Annual = average of the term totals.</p></div>
  </section>
  <section className="tvr-sigs" aria-label="Signatures">
   <SignatureLine sig={report?.teacher_signature} role="Class teacher" emptyText="Signed when the teacher submits"/>
   <SignatureLine sig={report?.headteacher_signature} role="Headteacher" emptyText="Signed when the report is approved"/>
   <SignatureLine sig={report?.parent_signature} role="Parent / Guardian" emptyText="Parent signs in the parent portal"/>
  </section>
  <footer className="tvr-foot">
   <span>Blank cells were not recorded.</span>
   <span>{published?"Published "+day(report.published_at):"Draft, not published"}{schoolCode?" · School ID "+schoolCode:""}{report?.id?" · Ref "+String(report.id).slice(0,8).toUpperCase():""}</span>
  </footer>
  {!published&&<span className="tvr-wm" aria-hidden="true">DRAFT</span>}
 </article>;
}

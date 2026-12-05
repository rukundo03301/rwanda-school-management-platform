import {safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import {SignatureLine} from "./SignaturePad.jsx";
import "./tvet-report.css";

const shown=v=>v===null||v===undefined||v===""?"—":String(v);
const level=name=>{const m=/(?:^|\s)L\s*([1-7])(?![0-9])|LEVEL\s*([1-7])/i.exec(String(name||""));return m?"RQF Level "+(m[1]||m[2]):"TVET";};
const day=v=>{if(!v)return "";const d=new Date(v);return Number.isNaN(d.getTime())?"":d.toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"});};
const num=v=>v===null||v===undefined||v===""?null:Number(v);

// One-page TVET term report laid out like the national school report card (CAMIS):
// ministry header, learner identity with photo, one row per module, totals, percentage and
// position, conduct and comments, then the class teacher, headteacher and parent signatures.
// Everything printed comes from the school's own records; missing values stay blank, never zero.
export default function TvetReportTemplate({report,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,tagline}){
 const c=report?.content||{},mods=Array.isArray(c.modules)?c.modules:[];
 const published=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const hasMarks=mods.some(m=>m.formative!=null||m.summative!=null);
 const marked=mods.filter(m=>num(m.total)!=null);
 const earned=marked.reduce((a,m)=>a+num(m.total),0),possible=marked.length*100;
 const pct=c.average!=null?c.average:(possible?Math.round(earned/possible*10000)/100:null);
 const competent=mods.filter(m=>m.competence==="competent").length;
 const att=c.attendance?.total?c.attendance.present+" / "+c.attendance.total+" days":"—";
 const term=report?.term_number||report?.term||"—";
 const name=student||report?.student_name||"Student";
 const dense=mods.length>22?" tvr-dense tvr-xdense":mods.length>16?" tvr-dense":"";
 const decision=v=>v==="competent"?<span className="tvr-c">Competent</span>:v==="not_yet_competent"?<span className="tvr-n">Not yet competent</span>:<span className="tvr-m">—</span>;
 return <article className={"tvr"+dense} style={{"--tvr-navy":accent}} aria-label="TVET term report">
  <header className="tvr-top">
   <div className="tvr-logo">{logoUrl?<img src={logoUrl} alt={"Official logo of "+shown(schoolName)}/>:<span>School logo</span>}</div>
   <div className="tvr-school">
    <small>REPUBLIC OF RWANDA · MINISTRY OF EDUCATION</small>
    <h2>{shown(schoolName)}</h2>
    {tagline&&<p>{tagline}</p>}
   </div>
   <div className="tvr-term"><strong>TERM {term}</strong><span>{shown(yearName)}</span></div>
  </header>
  <div className="tvr-title"><h1>STUDENT TERM REPORT</h1><span>Technical Secondary School · {level(className)}</span></div>
  <section className="tvr-learner">
   <div className="tvr-photo">{photo?<img src={photo} alt={"Photo of "+name}/>:<span>No photo on file</span>}</div>
   <dl>
    <div><dt>Student name</dt><dd>{name}</dd></div>
    <div><dt>Student ID</dt><dd>{shown(studentCode)}</dd></div>
    <div><dt>Class</dt><dd>{shown(className)}</dd></div>
    <div><dt>Academic year</dt><dd>{shown(yearName)} · Term {term}</dd></div>
    <div><dt>Attendance</dt><dd>{att}</dd></div>
    <div><dt>Conduct</dt><dd>{shown(c.conduct)}</dd></div>
   </dl>
  </section>
  <table className="tvr-table">
   <thead><tr><th>#</th><th>Module</th>{hasMarks&&<><th>Formative<br/>/50</th><th>Summative<br/>/50</th><th>Total<br/>/100</th></>}<th>Decision</th></tr></thead>
   <tbody>{mods.map((m,i)=><tr key={i}><td>{m.code||i+1}</td><td>{m.name}</td>
    {hasMarks&&<><td>{shown(m.formative)}</td><td>{shown(m.summative)}</td><td className="tvr-tot">{shown(m.total)}</td></>}
    <td>{decision(m.competence)}</td></tr>)}
    {!mods.length&&<tr><td colSpan={hasMarks?6:3}>No modules recorded.</td></tr>}</tbody>
   <tfoot>
    {hasMarks&&<tr><th colSpan={4}>Total marks</th><th>{marked.length?Math.round(earned*100)/100+" / "+possible:"—"}</th><th>{competent} / {mods.length} competent</th></tr>}
    <tr><th colSpan={hasMarks?4:1}>Percentage</th><th colSpan={hasMarks?1:1}>{pct!=null?pct+"%":"—"}</th><th>Position: {shown(c.classPosition)}</th></tr>
   </tfoot>
  </table>
  <section className="tvr-cm">
   <div><b>Class teacher's comment</b><p>{report?.teacher_comment||"—"}</p></div>
   <div><b>Headteacher's comment</b><p>{report?.headteacher_comment||report?.reviewer_comment||"—"}</p></div>
  </section>
  <section className="tvr-sigs" aria-label="Signatures">
   <SignatureLine sig={report?.teacher_signature} role="Class teacher" emptyText="Signed when the teacher submits"/>
   <SignatureLine sig={report?.headteacher_signature} role="Headteacher" emptyText="Signed when the report is approved"/>
   <SignatureLine sig={report?.parent_signature} role="Parent / Guardian" emptyText="Parent signs in the parent portal"/>
  </section>
  <footer className="tvr-foot">
   <span>Decision per module: Competent or Not yet competent, as decided by the school's assessors. Blank marks were not recorded.</span>
   <span>{published?"Published "+day(report.published_at):"Draft, not published"}{schoolCode?" · School ID "+schoolCode:""}{report?.id?" · Ref "+String(report.id).slice(0,8).toUpperCase():""}</span>
  </footer>
  {!published&&<span className="tvr-wm" aria-hidden="true">DRAFT</span>}
 </article>;
}

import {TEMPLATE_LABEL} from "../../lib/report-templates.mjs";
import {safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import {SignatureLine} from "./SignaturePad.jsx";
import "./tvet-report.css";

const shown=v=>v===null||v===undefined||v===""?"—":String(v);
const level=name=>{const m=/(?:^|\s)L\s*([1-7])(?![0-9])|LEVEL\s*([1-7])/i.exec(String(name||""));return m?"RTQF LEVEL "+(m[1]||m[2]):"TVET";};
const day=v=>{if(!v)return "";const d=new Date(v);return Number.isNaN(d.getTime())?"":d.toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"});};

// Tenant-branded TVET competence report: logo, learner photo, module results and e-signatures.
// Everything printed comes from the school's own records; nothing is filled in when missing.
export default function TvetReportTemplate({report,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,tagline}){
 const c=report?.content||{},mods=Array.isArray(c.modules)?c.modules:[];
 const published=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const hasMarks=mods.some(m=>m.formative!=null||m.summative!=null);
 const competent=mods.filter(m=>m.competence==="competent").length;
 const hours=mods.reduce((a,m)=>a+(Number(m.hours)||0),0);
 const att=c.attendance?.total?c.attendance.present+" / "+c.attendance.total+" days":"Not recorded";
 const pct=c.attendance?.total?Math.round(c.attendance.present/c.attendance.total*100)+"% present":"";
 const decision=v=>v==="competent"?<span className="tvr-c">COMPETENT</span>:v==="not_yet_competent"?<span className="tvr-n">NOT YET COMPETENT</span>:<span className="tvr-m">Not decided</span>;
 const term=report?.term_number||report?.term||"—";
 const name=student||report?.student_name||"Student";
 return <article className="tvr" style={{"--tvr-navy":accent}} aria-label="TVET competence report">
  <header className="tvr-top">
   <div className="tvr-logo">{logoUrl?<img src={logoUrl} alt={"Official logo of "+shown(schoolName)}/>:<span>School logo</span>}</div>
   <div className="tvr-school">
    <h2>{shown(schoolName)}</h2>
    {tagline&&<p>{tagline}</p>}
   </div>
   <div className="tvr-term"><strong>TERM {term}</strong><span>{shown(yearName)}</span></div>
  </header>
  <div className="tvr-body">
   <div className="tvr-title"><div><h1>{(TEMPLATE_LABEL.tvet||"TVET Competence Report").toUpperCase()}</h1>
    <p>{published?"Approved and released by the school":"Private school draft · not yet published"}{report?.id?" · Ref "+String(report.id).slice(0,8).toUpperCase():""}</p></div>
    <b>{level(className)}</b></div>
   <section className="tvr-learner">
    <div className="tvr-photo">{photo?<img src={photo} alt={"Photo of "+name}/>:<span>No photo on file</span>}</div>
    <div className="tvr-f"><span>LEARNER</span><strong>{name}</strong><small>Student ID: {shown(studentCode)}</small></div>
    <div className="tvr-f"><span>CLASS</span><strong>{shown(className)}</strong><small>Term {term} · {shown(yearName)}</small></div>
    <div className="tvr-f"><span>ATTENDANCE</span><strong>{att}</strong>{pct&&<small>{pct}</small>}</div>
   </section>
   <h3>MODULE RESULTS{hasMarks&&<small>Formative /50 + Summative /50 = Total /100</small>}</h3>
   <div className="tvr-scroll"><table className="tvr-table">
    <thead><tr><th>CODE</th><th>MODULE</th>{hasMarks&&<><th>FORMATIVE /50</th><th>SUMMATIVE /50</th><th>TOTAL /100</th></>}<th>HOURS</th><th>DECISION</th></tr></thead>
    <tbody>{mods.map((m,i)=><tr key={i}><td>{m.code||"M"+String(i+1).padStart(2,"0")}</td><td>{m.name}{m.comment&&<small>{m.comment}</small>}</td>
     {hasMarks&&<><td>{shown(m.formative)}</td><td>{shown(m.summative)}</td><td className="tvr-tot">{shown(m.total)}</td></>}
     <td>{shown(m.hours)}</td><td>{decision(m.competence)}</td></tr>)}
     {!mods.length&&<tr><td colSpan={hasMarks?7:4}>No modules recorded.</td></tr>}</tbody>
   </table></div>
   <div className="tvr-sum">
    <div className="tvr-main"><span>AVERAGE</span><strong>{c.average!=null?c.average+"%":"—"}</strong></div>
    <div><span>COMPETENT</span><strong>{competent} / {mods.length}</strong></div>
    <div><span>CLASS POSITION</span><strong>{shown(c.classPosition)}</strong></div>
    <div><span>CONDUCT</span><strong>{shown(c.conduct)}</strong></div>
    <div><span>PRACTICAL HOURS</span><strong>{hours||"—"}</strong></div>
   </div>
   <p className="tvr-key">Competence decisions are made by the school's assessors. Missing marks are shown as missing, never as zero.</p>
   <h3>COMMENTS</h3>
   <div className="tvr-cm">
    <div><b>CLASS TEACHER</b><p>{report?.teacher_comment||"No comment yet."}</p></div>
    <div><b>HEADTEACHER</b><p>{report?.headteacher_comment||report?.reviewer_comment||"No comment yet."}</p></div>
   </div>
   <h3>SIGNATURES<small>Signed electronically on the school platform</small></h3>
   <div className="tvr-sigs">
    <SignatureLine sig={report?.teacher_signature} role="Class teacher" emptyText="Signed when the teacher submits"/>
    <SignatureLine sig={report?.headteacher_signature} role="Headteacher" emptyText="Signed when the report is approved"/>
    <SignatureLine sig={report?.parent_signature} role="Parent / Guardian" emptyText="Parent signs in the parent portal"/>
    <SignatureLine sig={report?.student_signature} role="Student" emptyText="Student signs in the student portal"/>
   </div>
  </div>
  <footer className="tvr-foot">
   <div><b>{published?"School-issued term report.":"Draft, not published."}</b> Prepared by the class teacher, approved by the headteacher and published by {shown(schoolName)}. Not an RTB national assessment certificate.</div>
   <div>{schoolCode?"School ID "+schoolCode:""}{report?.id?<><br/>Ref {String(report.id).slice(0,8).toUpperCase()}</>:null}{published?<><br/>Published {day(report.published_at)}</>:null}</div>
  </footer>
  {!published&&<span className="tvr-wm" aria-hidden="true">DRAFT</span>}
 </article>;
}

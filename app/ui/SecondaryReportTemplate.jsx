import {secondaryAssessmentLayout,secondaryLevelLabel,scoreLabel,safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import StudentQr from "./StudentQr.jsx";
import "./secondary-report.css";
import {SignatureLine} from "./SignaturePad.jsx";

const shown=(value)=>value===null||value===undefined||value===""?"Not recorded":String(value);
const printDate=(value)=>{
 if(!value||!String(value).includes("-"))return "";
 const timestamp=new Date(value);
 return Number.isNaN(timestamp.getTime())?"":timestamp.toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"});
};

// Tenant-branded secondary report used in teacher, reviewer and published-family views.
// All identity, scores, colours, report status and logo come from the existing school records.
export default function SecondaryReportTemplate({
 report,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,qr
}){
 const content=report?.content||{};
 const view=secondaryAssessmentLayout(content);
 const isPublished=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const percent=view.average===null?"Not calculated":scoreLabel(view.average)+"%";
 const attendance=view.attendance.total!=null&&Number(view.attendance.total)>0?
  shown(view.attendance.present)+" / "+shown(view.attendance.total)+" days":"Not recorded";
 const term=report?.term_number||report?.term||"—";
 const level=secondaryLevelLabel(className);
 const studentName=student||report?.student_name||"Student not selected";
 return <article className="ssr-report" style={{"--ssr-accent":accent}} aria-label="Secondary school term report">
  <header className="ssr-banner">
   <div className="ssr-school-identity">
    <div className="ssr-school-logo">
     {logoUrl?<img src={logoUrl} width="62" height="62" alt={"Official logo of "+shown(schoolName)}/>:<span aria-label="School logo has not been uploaded">School logo</span>}
    </div>
    <div className="ssr-school-copy">
     <span>RWANDA · SCHOOL-ISSUED TERM REPORT</span>
     <h2>{shown(schoolName)}</h2>
     <p>{schoolCode?"School ID: "+schoolCode:"School profile"} · Secondary education</p>
    </div>
   </div>
   <div className="ssr-term-badge"><span>{shown(yearName)}</span><strong>TERM {term}</strong></div>
  </header>
  <div className="ssr-blue-edge" aria-hidden="true"/>
  <div className="ssr-inner">
   <div className="ssr-title-row">
    <div><h1>STUDENT ACADEMIC REPORT</h1>
     <p>{isPublished?"Approved and released by the school":"Private school draft · not yet published"}</p></div>
    <strong>{level}</strong>
   </div>
   <section className={"ssr-student-block"+(photo!==undefined?" with-photo":"")+(qr?" with-qr":"")} aria-label="Student identity and course">
    {photo!==undefined&&<div className="ssr-photo">{photo?<img src={photo} alt={"Photo of "+studentName}/>:<span>No photo on file</span>}</div>}
    {qr&&<StudentQr className="ssr-qr" schoolCode={schoolCode} token={qr}/>}
    <div><span>LEARNER</span><strong>{studentName}</strong><small>Student ID: {shown(studentCode)}</small></div>
    <div><span>CLASS / PROGRAM</span><strong>{shown(className)}</strong><small>{level==="ADVANCED LEVEL"?"Advanced Level course combination":level==="ORDINARY LEVEL"?"Ordinary Level general education":"Secondary academic program"}</small></div>
   </section>
   <section className="ssr-results" aria-label="Assessment results">
    <div className="ssr-section-heading"><h3>TERM ASSESSMENT RESULTS</h3><span>{view.nesa?"Assessment components shown as points out of 100":"Existing school record · percentages as entered"}</span></div>
    <div className="ssr-results-scroll"><table className="ssr-grade-table">
     <thead><tr><th scope="col">SUBJECT</th>{view.columns.map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead>
     <tbody>{view.rows.map((row,index)=><tr key={index}><th scope="row">{row.name}</th>
      {row.points.map((point,i)=><td key={i} className={i===row.points.length-1?"ssr-bold-mark":""}>{scoreLabel(point)}</td>)}</tr>)}
     {!view.rows.length&&<tr><td colSpan={view.columns.length+1}>No subjects or assessment marks have been recorded.</td></tr>}
     </tbody>
    </table></div>
    <div className="ssr-total-band"><strong>TOTAL / AVERAGE PERFORMANCE</strong><span>{percent}</span></div>
    <p className="ssr-assessment-caption">{view.nesa?
      "NESA general-education component layout: 25% end-of-unit, 25% project-based and 50% end-of-term. The school must validate the normalized points against approved subjects and assessment records.":
      "This is an earlier school record using continuous and examination percentages. It has not been silently converted to the NESA three-component structure."}
     {" "}Unrecorded marks are displayed as missing, not zero.</p>
   </section>
   <section className="ssr-metrics" aria-label="Attendance, position and conduct">
    <div><span>ATTENDANCE</span><strong>{attendance}</strong></div>
    <div><span>CLASS POSITION</span><strong>{shown(content.classPosition||content.positionInClass)}</strong></div>
    <div><span>CONDUCT</span><strong>{shown(view.conduct)}</strong></div>
   </section>
   <section className="ssr-comments" aria-label="School comments">
    <div><h3>CLASS TEACHER COMMENT</h3><p>{shown(report?.teacher_comment)}</p></div>
    <div><h3>HEADTEACHER COMMENT</h3><p>{shown(report?.headteacher_comment||report?.reviewer_comment)}</p></div>
   </section>
   <section className="ssr-signatures" aria-label="Signatures">
    <SignatureLine sig={report?.teacher_signature} role="Class teacher" emptyText="Signed when the teacher submits"/>
    <SignatureLine sig={report?.headteacher_signature} role="Headteacher" emptyText="Signed when the report is approved"/>
    <SignatureLine sig={report?.parent_signature} role="Parent / Guardian" emptyText="Parent signs in the parent portal"/>
   </section>
   <footer className="ssr-footer">
    <div><strong>{isPublished?"SCHOOL-ISSUED REPORT":"DRAFT — NOT PUBLISHED"}</strong>
     <span>{isPublished&&report.published_at?" · Published "+printDate(report.published_at):""}</span>
     <p>{isPublished?"This is a school-issued term report, not a national examination certificate.":"This preview is not a final student report. Marks and approval must be verified before publication."}</p></div>
    <span>{report?.id?"Report ref: "+String(report.id).slice(0,12).toUpperCase():"UMURAGE"}</span>
   </footer>
  </div>
  {!isPublished&&<span className="ssr-watermark" aria-hidden="true">DRAFT</span>}
 </article>;
}

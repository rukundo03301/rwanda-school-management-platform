import {safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import {buildTvetAnnual,PASS_LINE} from "../../lib/tvet-annual.mjs";
import {DELIBERATION} from "../../lib/report-templates.mjs";
import {SignatureLine} from "./SignaturePad.jsx";
import "./tvet-report.css";

const shown=v=>v===null||v===undefined||v===""?"":String(v);
const dash=v=>v===null||v===undefined||v===""?"—":String(v);
const one=v=>v==null||v===""?"":String(Math.round(Number(v)*10)/10);
const pc=v=>v==null?"":one(v)+"%";
const level=name=>{const m=/(?:^|\s)L\s*([1-7])(?![0-9])|LEVEL\s*([1-7])|^L([1-7])/i.exec(String(name||""));return m?(m[1]||m[2]||m[3]):"";};
const trade=name=>{const m=/^L\s*[1-7]\s*([A-Z]{2,6})/i.exec(String(name||"").trim());return m?m[1].toUpperCase():"";};
const day=v=>{if(!v)return "";const d=new Date(v);return Number.isNaN(d.getTime())?"":d.toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"});};
const dc=r=>r.decision==="competent"?"C":r.decision==="not_yet_competent"?"NYC":"";

// One-page TVET report in the layout of the RTB "Learner's Assessment Report": ministry and school
// header, learner identity with photo, modules grouped as complementary, general and specific,
// Term 1, 2 and 3 marks (FA, IA, CA, TO) with the annual total, percentage and decision, then
// totals, position, conduct, trainer's comments, deliberation, abbreviations and the three signatures.
// The term being printed decides which terms are shown: a Term 2 report shows Terms 1 and 2.
export default function TvetReportTemplate({report,yearTerms,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,tagline,district,email,phone,sector}){
 const term=Number(report?.term_number||report?.term||1);
 const own={term_number:term,content:report?.content||{},teacher_comment:report?.teacher_comment||"",headteacher_comment:report?.headteacher_comment||""};
 const others=(Array.isArray(yearTerms)?yearTerms:[]).filter(t=>Number(t.term_number)<term).map(t=>({...t,term_number:Number(t.term_number)}));
 const a=buildTvetAnnual([...others,own]);
 const published=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const name=student||report?.student_name||"Learner";
 const lvl=level(className),trd=trade(className);
 const count=a.rows.length+a.groups.length;
 const dense=count>30?" tvr-xdense":count>22?" tvr-dense":"";
 const T=[1,2,3];
 // As on the RTB paper report: a term that has marks shows N/A for an FA, IA or CA not given.
 const cell=(r,t,k)=>{if(t>term)return "";const c=r.terms[t];if(!c)return "";if(k!=="to"&&c[k]==null&&c.to!=null&&!c.legacy)return "N/A";return shown(c[k]);};
 const decision=DELIBERATION.find(([k])=>k===a.annual.deliberation)?.[1]||"";
 const rows=g=>g.rows.map(r=><tr key={g.key+r.code+r.name}>
  <td className="tvr-code">{r.code}</td><td className="tvr-name">{r.name}</td><td>{r.max}</td>
  {T.map(t=>["fa","ia","ca","to"].map(k=><td key={t+k} className={(k==="to"?"tvr-to ":"")+(k==="fa"?"tvr-sep":"")}>{cell(r,t,k)}</td>))}
  <td className="tvr-sep tvr-to">{one(r.at)}</td><td>{pc(r.pct)}</td><td></td>
  <td className={r.decision==="not_yet_competent"?"tvr-nyc":"tvr-cc"} title={r.decisionFromMarks?"From the annual percentage":"Assessor's decision"}>{dc(r)}</td></tr>);
 const groupRow=(label,cls)=><tr className={cls}><td colSpan={19}>{label}</td></tr>;
 const comp=a.groups.find(g=>g.key==="complementary"),gen=a.groups.find(g=>g.key==="general"),spec=a.groups.find(g=>g.key==="specific");
 const span=(t,content,cls)=><td key={t} colSpan={4} className={"tvr-sep "+(cls||"")}>{t<=term&&a.terms[t].present?content:""}</td>;
 return <article className={"tvr"+dense} style={{"--tvr-navy":accent}} aria-label="Learner's assessment report">
  <header className="tvr-head">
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
    <span>LEARNER'S NAME: <b>{name}</b></span>
    <span>SDMS ID No: <b>{dash(studentCode)}</b></span>
    <span>TERM: <b>{term}</b></span>
   </div>
   <div className="tvr-photo">{photo?<img src={photo} alt={"Photo of "+name}/>:<span>No photo</span>}</div>
  </header>
  <h1 className="tvr-h1">LEARNER'S ASSESSMENT REPORT</h1>
  <div className="tvr-meta">
   <span>QUALIFICATION TITLE: <b>{lvl?"TVET Level "+lvl:"TVET"}</b></span><span>TRADE: <b>{trd||"—"}</b></span>
   <span>RQF LEVEL: <b>{lvl||"—"}</b></span><span>SECTOR: <b>{sector||"—"}</b></span>
  </div>
  <table className="tvr-grid">
   <colgroup><col className="c-code"/><col className="c-name"/><col className="c-max"/>{Array.from({length:16},(_,i)=><col key={i} className="c-n"/>)}</colgroup>
   <thead>
    <tr><th rowSpan={2}>Code</th><th rowSpan={2} className="tvr-name">Module</th><th rowSpan={2}>Max</th>
     {T.map(t=><th key={t} colSpan={4} className="tvr-sep">TERM {t}</th>)}<th colSpan={4} className="tvr-sep">ANNUAL</th></tr>
    <tr>{T.map(t=>["FA","IA","CA","TO"].map(k=><th key={t+k} className={k==="FA"?"tvr-sep":""}>{k}</th>))}<th className="tvr-sep">AT</th><th>%</th><th>Rk</th><th>Dc</th></tr>
   </thead>
   <tbody>
    {comp&&<>{groupRow("COMPLEMENTARY MODULES","tvr-grp")}{rows(comp)}</>}
    {(gen||spec)&&groupRow("CORE MODULES","tvr-core")}
    {gen&&<>{groupRow("GENERAL MODULES","tvr-grp")}{rows(gen)}</>}
    {spec&&<>{groupRow("SPECIFIC MODULES","tvr-grp")}{rows(spec)}</>}
    {!a.rows.length&&<tr><td colSpan={19}>No modules recorded.</td></tr>}
   </tbody>
   <tfoot>
    <tr><th colSpan={2}>TOTALS</th><th title="What the annual total is out of">{a.annual.max||""}</th>
     {T.map(t=>["fa","ia","ca","to"].map(k=><th key={t+k} className={k==="fa"?"tvr-sep":""}>{t<=term?one(a.terms[t][k]):""}</th>))}
     <th className="tvr-sep">{one(a.annual.at)}</th><th colSpan={3}></th></tr>
    <tr><th colSpan={3}>PERCENTAGE</th>{T.map(t=>span(t,pc(a.terms[t].pct),"tvr-big"))}<td colSpan={4} className="tvr-sep tvr-big">{pc(a.annual.pct)}</td></tr>
    <tr><th colSpan={3}>POSITION</th>{T.map(t=>span(t,a.terms[t].position))}<td colSpan={4} className="tvr-sep">{a.annual.position}</td></tr>
    <tr><th colSpan={3}>CONDUCT</th>{T.map(t=>span(t,a.terms[t].conduct!=null?a.terms[t].conduct+" / 40":""))}<td colSpan={4} className="tvr-sep">{a.annual.conduct!=null?a.annual.conduct+" / 40":""}</td></tr>
    <tr className="tvr-cmt"><th colSpan={3}>CLASS TRAINER'S COMMENTS &amp; REMARKS</th>{T.map(t=>span(t,a.terms[t].comment,"tvr-txt"))}<td colSpan={4} className="tvr-sep tvr-txt">{a.annual.remark}</td></tr>
   </tfoot>
  </table>
  <section className="tvr-boxes">
   <div><b>Deliberation conditions</b><ol>
    <li>Specific modules: competent at {PASS_LINE.specific}% and above.</li>
    <li>General and complementary modules: competent at {PASS_LINE.general}% and above.</li>
    <li>A module marked NYC must be reassessed before promotion.</li></ol></div>
   <div><b>Decision</b><p className="tvr-dec">{decision||(term<3?"Given after Term 3":"—")}</p>
    <p>{a.annual.competent} of {a.annual.modules} modules competent</p></div>
   <div><b>Abbreviations</b><p>FA: Formative Assessment · IA: Integrated Assessment · CA: Comprehensive Assessment (each out of Max) · TO: Total marks · N/A: not given · AT: Annual total · Rk: Rank · Dc: Decision · C: Competent · NYC: Not Yet Competent</p></div>
  </section>
  <section className="tvr-sigs" aria-label="Signatures">
   <SignatureLine sig={report?.teacher_signature} role="Class trainer" emptyText="Signed when the trainer submits"/>
   <SignatureLine sig={report?.headteacher_signature} role="Head of school" emptyText="Signed when the report is approved"/>
   <SignatureLine sig={report?.parent_signature} role="Parent / Guardian" emptyText="Parent signs in the parent portal"/>
  </section>
  <footer className="tvr-foot">
   <span>Blank cells were not recorded. A decision without an assessor's choice follows the annual percentage.</span>
   <span>{published?"Published "+day(report.published_at):"Draft, not published"}{schoolCode?" · School ID "+schoolCode:""}{report?.id?" · Ref "+String(report.id).slice(0,8).toUpperCase():""}</span>
  </footer>
  {!published&&<span className="tvr-wm" aria-hidden="true">DRAFT</span>}
 </article>;
}

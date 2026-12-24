import {safeTenantReportColor} from "../../lib/secondary-report-format.mjs";
import {buildTvetAnnual} from "../../lib/tvet-annual.mjs";
import {DELIBERATION} from "../../lib/report-templates.mjs";
import {cleanDesign,deliberationLines,abbreviationsText} from "../../lib/report-design.mjs";
import {SignatureLine} from "./SignaturePad.jsx";
import StudentQr from "./StudentQr.jsx";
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
export default function TvetReportTemplate({report,yearTerms,student,studentCode,className,schoolName,schoolCode,logoUrl,brandColor,yearName,photo,qr,tagline,district,email,phone,sector,design}){
 const D=cleanDesign(design||{}),L=D.labels,G=D.groupLabels;
 const term=Number(report?.term_number||report?.term||1);
 const own={term_number:term,content:report?.content||{},teacher_comment:report?.teacher_comment||"",headteacher_comment:report?.headteacher_comment||""};
 const others=(Array.isArray(yearTerms)?yearTerms:[]).filter(t=>Number(t.term_number)<term).map(t=>({...t,term_number:Number(t.term_number)}));
 const a=buildTvetAnnual([...others,own],{passLines:D.passLines});
 const published=report?.status==="published"&&!!report?.published_at;
 const accent=safeTenantReportColor(brandColor);
 const name=student||report?.student_name||"Learner";
 const lvl=level(className),trd=D.trade||trade(className);
 const count=a.rows.length+a.groups.length;
 const dense=count>30?" tvr-xdense":count>22?" tvr-dense":"";
 const T=[1,2,3];
 // As on the RTB paper report: a term that has marks shows N/A for an FA, IA or CA not given.
 const cell=(r,t,k)=>{if(t>term)return "";const c=r.terms[t];if(!c)return "";if(k!=="to"&&c[k]==null&&c.to!=null&&!c.legacy)return "N/A";return shown(c[k]);};
 // Like the official paper report: each term stands on its own, and the Annual columns (AT, %, Rk, Dc,
 // annual percentage, position and conduct) are filled only on the Term 3 report once Terms 1, 2 and 3 are all there.
 const ready=term===3&&T.every(t=>a.terms[t].present);
 const decision=DELIBERATION.find(([k])=>k===a.annual.deliberation)?.[1]||"";
 const rows=g=>g.rows.map(r=><tr key={g.key+r.code+r.name}>
  <td className="tvr-code">{r.code}</td><td className="tvr-name">{r.name}</td><td>{r.max}</td>
  {T.map(t=>["fa","ia","ca","to"].map(k=><td key={t+k} className={(k==="to"?"tvr-to ":"")+(k==="fa"?"tvr-sep":"")}>{cell(r,t,k)}</td>))}
  <td className="tvr-sep tvr-to">{ready?one(r.at):""}</td><td>{ready?pc(r.pct):""}</td><td></td>
  <td className={r.decision==="not_yet_competent"?"tvr-nyc":"tvr-cc"} title={r.decisionFromMarks?"From the annual percentage":"Assessor's decision"}>{ready?dc(r):""}</td></tr>);
 const groupRow=(label,cls)=><tr className={cls}><td colSpan={19}>{label}</td></tr>;
 const comp=a.groups.find(g=>g.key==="complementary"),gen=a.groups.find(g=>g.key==="general"),spec=a.groups.find(g=>g.key==="specific");
 const span=(t,content,cls)=><td key={t} colSpan={4} className={"tvr-sep "+(cls||"")}>{t<=term&&a.terms[t].present?content:""}</td>;
 return <article className={"tvr"+dense} style={{"--tvr-navy":accent}} aria-label="Learner's assessment report">
  <header className={"tvr-head"+(qr?" with-qr":"")}>
   <div className="tvr-logo">{logoUrl?<img src={logoUrl} alt={"Official logo of "+dash(schoolName)}/>:<span>School logo</span>}</div>
   <div className="tvr-left">
    <b>{D.countryLine}</b><b>{D.ministryLine}</b>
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
   {qr&&<StudentQr className="tvr-qr" schoolCode={schoolCode} token={qr}/>}
   <div className="tvr-photo">{photo?<img src={photo} alt={"Photo of "+name}/>:<span>No photo</span>}</div>
  </header>
  <h1 className="tvr-h1">{D.reportTitle}</h1>
  <div className="tvr-meta">
   <span>QUALIFICATION TITLE: <b>{D.qualificationTitle||(lvl?(trd||D.qualification)+" Level "+lvl:(trd||D.qualification))}</b></span><span>TRADE: <b>{trd||"—"}</b></span>
   <span>RQF LEVEL: <b>{lvl||"—"}</b></span><span>SECTOR: <b>{sector||D.sector||"—"}</b></span>
  </div>
  <table className="tvr-grid">
   <colgroup><col className="c-code"/><col className="c-name"/><col className="c-max"/>{Array.from({length:16},(_,i)=><col key={i} className="c-n"/>)}</colgroup>
   <thead>
    <tr><th rowSpan={2}>Code</th><th rowSpan={2} className="tvr-name">Module</th><th rowSpan={2}>Weight</th>
     {T.map(t=><th key={t} colSpan={4} className="tvr-sep">TERM {t}</th>)}<th colSpan={4} className="tvr-sep">ANNUAL</th></tr>
    <tr>{T.map(t=>["fa","ia","ca","to"].map(k=><th key={t+k} className={k==="fa"?"tvr-sep":""}>{L[k]}</th>))}<th className="tvr-sep">{L.at}</th><th>%</th><th>Rk</th><th>Dc</th></tr>
   </thead>
   <tbody>
    {comp&&<>{groupRow(G.complementary,"tvr-grp")}{rows(comp)}</>}
    {(gen||spec)&&groupRow(G.core,"tvr-core")}
    {gen&&<>{groupRow(G.general,"tvr-grp")}{rows(gen)}</>}
    {spec&&<>{groupRow(G.specific,"tvr-grp")}{rows(spec)}</>}
    {!a.rows.length&&<tr><td colSpan={19}>No modules recorded.</td></tr>}
   </tbody>
   <tfoot>
    <tr><th colSpan={2}>TOTALS</th><th title={ready?"What the annual total is out of":"What this term's total is out of"}>{ready?a.annual.max||"":a.terms[term]?.max||""}</th>
     {T.map(t=>["fa","ia","ca","to"].map(k=><th key={t+k} className={k==="fa"?"tvr-sep":""}>{t<=term?one(a.terms[t][k]):""}</th>))}
     <th className="tvr-sep">{ready?one(a.annual.at):""}</th><th colSpan={3}></th></tr>
    <tr><th colSpan={3}>PERCENTAGE</th>{T.map(t=>span(t,pc(a.terms[t].pct),"tvr-big"))}<td colSpan={4} className="tvr-sep tvr-big">{ready?pc(a.annual.pct):""}</td></tr>
    <tr><th colSpan={3}>POSITION</th>{T.map(t=>span(t,a.terms[t].position))}<td colSpan={4} className="tvr-sep">{ready?a.annual.position:""}</td></tr>
    <tr><th colSpan={3}>CONDUCT</th>{T.map(t=>span(t,a.terms[t].conduct!=null?a.terms[t].conduct+" / "+D.conductMax:""))}<td colSpan={4} className="tvr-sep">{ready&&a.annual.conduct!=null?a.annual.conduct+" / "+D.conductMax:""}</td></tr>
    <tr className="tvr-cmt"><th colSpan={3}>{D.commentsLabel}</th>{T.map(t=>span(t,a.terms[t].comment,"tvr-txt"))}<td colSpan={4} className="tvr-sep tvr-txt">{ready?a.annual.remark:""}</td></tr>
   </tfoot>
  </table>
  <section className="tvr-boxes">
   <div><b>Deliberation conditions</b><ol>
    {deliberationLines(D).map(x=><li key={x}>{x}</li>)}</ol></div>
   <div><b>Decision</b><p className="tvr-dec">{ready?(decision||"—"):"Given after Term 3"}</p>
    {ready&&<p>{a.annual.competent} of {a.annual.modules} modules competent</p>}</div>
   <div><b>Abbreviations</b><p>{abbreviationsText(D)}</p></div>
  </section>
  <section className="tvr-sigs" aria-label="Signatures">
   <SignatureLine sig={report?.teacher_signature} role={D.trainerLabel} emptyText="Signed when the trainer submits"/>
   <SignatureLine sig={report?.headteacher_signature} role={D.headLabel} emptyText="Signed when the report is approved"/>
   <SignatureLine sig={report?.parent_signature} role={D.parentLabel} emptyText="Parent signs in the parent portal"/>
  </section>
  <footer className="tvr-foot">
   <span>{D.footerNote||"Blank cells were not recorded. A decision without an assessor's choice follows the annual percentage. Positions are worked out from the marks."}</span>
   <span>{published?"Published "+day(report.published_at):"Draft, not published"}{schoolCode?" · School ID "+schoolCode:""}{report?.id?" · Ref "+String(report.id).slice(0,8).toUpperCase():""}</span>
  </footer>
  {!published&&<span className="tvr-wm" aria-hidden="true">DRAFT</span>}
 </article>;
}

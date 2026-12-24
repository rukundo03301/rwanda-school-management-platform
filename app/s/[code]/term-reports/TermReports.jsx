"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {TEMPLATE_LABEL,NURSERY_AREAS,NURSERY_DESCRIPTORS,COMPETENCE,TVET_CATEGORIES,DELIBERATION,categoryFor,cleanContent,contentProblems,missingForSubmit} from "../../../../lib/report-templates.mjs";
import TermReportView from "../../../ui/TermReportView.jsx";
import {applyMarkSources} from "../../../../lib/report-mark-sources.mjs";
import ReportStudio from "./ReportStudio.jsx";
import {commentGroups,MODULE_COMMENTS} from "../../../../lib/report-comments.mjs";
import {reportHelp} from "../../../../lib/report-help.mjs";
import {studioLevels} from "../../../../lib/report-studio.mjs";
import SignaturePad from "../../../ui/SignaturePad.jsx";
import ReportDesign from "./ReportDesign.jsx";
import ClassTemplate from "./ClassTemplate.jsx";
import ConductMarks from "./ConductMarks.jsx";
import {reportMailText} from "../../../../lib/report-summary.mjs";
import {removeForLearner} from "../../../../lib/report-class-template.mjs";
import {maxFor} from "../../../../lib/report-design.mjs";
import "../../../ui/signature.css";
const LEVEL={nursery:"Nursery",primary:"Primary",secondary:"Secondary",tvet:"TSS",university:"University"};
const STATUS={draft:"Draft",submitted:"Waiting for review",reviewed:"Reviewed, waiting for approval",approved:"Approved, ready to publish",published:"Published to family",returned:"Returned to teacher"};
const PERM_LABEL={"reports.review":"Review","reports.approve":"Approve","reports.publish":"Publish","reports.conduct":"Conduct marks"};
const inp={className:"input"};

function blankContent(level,subjects,design){
 if(level==="nursery")return {areas:Object.fromEntries(NURSERY_AREAS.map(([k])=>[k,{descriptor:"",summary:""}])),attendance:{}};
 if(level==="primary")return {subjects:subjects.map(name=>({name,continuous:"",exam:"",comment:""})),conduct:"",attendance:{}};
 if(level==="secondary")return {assessmentScheme:"nesa_25_25_50",subjects:subjects.map(name=>({name,unit:"",project:"",end_term:"",comment:""})),conduct:"",attendance:{}};
 if(level==="tvet")return {modules:subjects.map(x=>{const name=typeof x==="string"?x:x.name,code=typeof x==="string"?"":(x.code||"");return {code,name,category:x.category||categoryFor(code),max:x.max||maxFor(design,code),fa:"",ia:"",ca:"",competence:"",comment:""};}),conduct:"",conductMarks:"",classPosition:"",annualPosition:"",deliberation:"",attendance:{}};
 return {courses:subjects.map(name=>({code:"",name,credits:"",mark:""})),attendance:{}};
}

function Rows({list,cols,onChange,addLabel,blank}){
 const set=(i,k,v)=>onChange(list.map((r,j)=>j===i?{...r,[k]:v}:r));
 return <div><table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr>{cols.map(c=><th key={c.k} style={{textAlign:"left",padding:4}}>{c.l}</th>)}<th/></tr></thead>
  <tbody>{list.map((r,i)=><tr key={i}>{cols.map(c=><td key={c.k} style={{padding:4}}>{c.opts?<select {...inp} value={r[c.k]||""} onChange={e=>set(i,c.k,e.target.value)}><option value="">{c.empty||"Choose"}</option>{c.opts.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
   :<input {...inp} list={c.list} type={c.num?"number":"text"} min={c.num?0:undefined} max={c.max} step="any" value={r[c.k]??""} onChange={e=>set(i,c.k,e.target.value)}/>}</td>)}
   <td><button type="button" className="button small secondary" onClick={()=>onChange(list.filter((_,j)=>j!==i))}>Remove</button></td></tr>)}</tbody></table>
  <button type="button" className="button small secondary" onClick={()=>onChange([...list,{...blank}])}>{addLabel}</button></div>;
}

// Short ready-made comments for each module or subject; teachers pick one or type their own.
const ModuleComments=()=><datalist id="tr-module-comments">{MODULE_COMMENTS.map(x=><option key={x} value={x}/>)}</datalist>;

// A ready-made teacher comment, with the learner's own result band suggested first.
function CommentPicker({pct,onPick,label="Pick a ready comment"}){
 return <select className="input" value="" aria-label={label} onChange={e=>{if(e.target.value)onPick(e.target.value);}}>
  <option value="">{label}</option>
  {commentGroups(pct).map(([g,list])=><optgroup key={g} label={g}>{list.map(x=><option key={x} value={x}>{x}</option>)}</optgroup>)}
 </select>;
}

function ReportForm({level,content,setContent,design}){
 const pl=design?.passLines||{specific:70,general:50,complementary:50},auto=design?.autoPositions!==false,uses=design?.uses||["fa","ia","ca"];
 // FA, IA and CA columns follow the class template; one that already has marks always shows.
 const uc=[["fa","FA"],["ia","IA"],["ca","CA"]].filter(([k])=>uses.includes(k)||(content.modules||[]).some(m=>m[k]!=null&&m[k]!==""));
 const c=content;
 if(level==="nursery")return <div>{NURSERY_AREAS.map(([k,l])=><fieldset key={k} style={{border:"1px solid #dbe4f0",borderRadius:8,margin:"8px 0",padding:10}}><legend><strong>{l}</strong></legend>
  <select {...inp} value={c.areas[k].descriptor} onChange={e=>setContent({...c,areas:{...c.areas,[k]:{...c.areas[k],descriptor:e.target.value}}})}><option value="">Choose progress</option>{NURSERY_DESCRIPTORS.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
  <textarea {...inp} maxLength={600} placeholder="What the child can do and what comes next" value={c.areas[k].summary} onChange={e=>setContent({...c,areas:{...c.areas,[k]:{...c.areas[k],summary:e.target.value}}})}/></fieldset>)}</div>;
 if(level==="primary"||level==="secondary")return <>
  {level==="secondary"&&<p className="rem-resource-banner">{c.assessmentScheme==="nesa_25_25_50"?
    "Secondary report: enter normalized component points (Unit /25, Project /25, Term exam /50). Umurage totals them to /100; verify these against approved assessment records and school rules.":
    "Historical report: this record uses the earlier Continuous 50% + Exam 50% layout. Its marks are preserved and will not be silently recalculated."}</p>}
  {level==="secondary"&&c.assessmentScheme==="nesa_25_25_50"?
   <Rows list={c.subjects} onChange={v=>setContent({...c,subjects:v})} addLabel="+ Add subject"
    blank={{name:"",unit:"",project:"",end_term:"",comment:""}}
    cols={[{k:"name",l:"Subject"},{k:"unit",l:"End-of-unit /25",num:1,max:25},
      {k:"project",l:"Project /25",num:1,max:25},{k:"end_term",l:"Term exam /50",num:1,max:50},
      {k:"comment",l:"Comment",list:"tr-module-comments"}]}/>:
   <Rows list={c.subjects} onChange={v=>setContent({...c,subjects:v})} addLabel="+ Add subject"
    blank={{name:"",continuous:"",exam:"",comment:""}}
    cols={[{k:"name",l:"Subject"},{k:"continuous",l:"Continuous %",num:1,max:100},
     {k:"exam",l:"Exam %",num:1,max:100},{k:"comment",l:"Comment",list:"tr-module-comments"}]}/>}
  <ModuleComments/>
  <label>Conduct{c.conductBy?" (entered by the discipline office)":""}<input {...inp} maxLength={300} disabled={!!c.conductBy} value={c.conduct||""} onChange={e=>setContent({...c,conduct:e.target.value})}/></label></>;
 if(level==="tvet")return <>
  <p className="rem-resource-banner">Learner's assessment report (RTB layout): enter FA, IA and CA marks out of each module's maximum. TO is their total. Your earlier terms print next to this one automatically. The decision fills itself once {uc.map(([,l])=>l).join(", ")} are entered: Competent (C) from {pl.specific}% for specific modules, {pl.general}% for general and {pl.complementary}% for complementary modules, otherwise Not yet competent (NYC). Percentages and positions are worked out from the marks. You can still change it. Modules this learner did not take this term: press Remove.</p>
  <ModuleComments/>
  <div className="table-wrap"><Rows list={c.modules} onChange={v=>setContent(removeForLearner(c,v))} addLabel="+ Add module" blank={{code:"",name:"",category:"specific",max:maxFor(design,""),fa:"",ia:"",ca:"",competence:"",comment:""}}
   cols={[{k:"code",l:"Code"},{k:"name",l:"Module"},{k:"category",l:"Group",opts:TVET_CATEGORIES},{k:"max",l:"Weight",num:1,max:1000},...uc.map(([k,l])=>({k,l,num:1,max:1000})),{k:"competence",l:"Decision",opts:COMPETENCE,empty:"Auto (from marks)"},{k:"comment",l:"Comment",list:"tr-module-comments"}]}/></div>
  <div className="rem-resource-toolbar">
   <label>Conduct marks (out of {design?.conductMax||40}){c.conductBy?" — entered by the discipline office":""}<input {...inp} type="number" min={0} max={design?.conductMax||40} step="any" disabled={!!c.conductBy} value={c.conductMarks??""} onChange={e=>setContent({...c,conductMarks:e.target.value})}/></label>
   {auto?<p style={{margin:0}}><strong>Position this term:</strong> {c.classPosition||"after saving"} · <strong>Year so far:</strong> {c.annualPosition||"after saving"}<br/><small>Worked out from the saved marks of the whole class. Save the draft to update.</small></p>:<>
   <label>Position this term<input {...inp} maxLength={30} placeholder="e.g. 4 out of 32" value={c.classPosition||""} onChange={e=>setContent({...c,classPosition:e.target.value})}/></label>
   <label>Annual position (Term 3)<input {...inp} maxLength={30} placeholder="e.g. 5 out of 32" value={c.annualPosition||""} onChange={e=>setContent({...c,annualPosition:e.target.value})}/></label></>}
   <label>Decision (Term 3)<select {...inp} value={c.deliberation||""} onChange={e=>setContent({...c,deliberation:e.target.value})}><option value="">Not decided</option>{DELIBERATION.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
  </div></>;
 return <Rows list={c.courses} onChange={v=>setContent({...c,courses:v})} addLabel="+ Add course" blank={{code:"",name:"",credits:"",mark:""}}
   cols={[{k:"code",l:"Code"},{k:"name",l:"Course"},{k:"credits",l:"Credits",num:1,max:60},{k:"mark",l:"Mark %",num:1,max:100}]}/>;
}

export default function TermReports({code}){
 const [data,setData]=useState(null),[error,setError]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 // Links from notifications: ?tab=queue&report=… or ?tab=write&class=…&term=…&student=…
 // Read from the router (not location) so links opened inside the app are seen on the first render.
 const qs=useSearchParams().toString(),deep=useRef(null),seen=useRef(null);
 if(seen.current!==qs){seen.current=qs;deep.current=Object.fromEntries(new URLSearchParams(qs));}
 const [tab,setTab]=useState(""),[classId,setClassId]=useState(deep.current.class||""),[term,setTerm]=useState(()=>[1,2,3].includes(Number(deep.current.term))?Number(deep.current.term):1),[open,setOpen]=useState(null);
 const [content,setContent]=useState(null),[comment,setComment]=useState(""),[filter,setFilter]=useState("submitted"),[stepText,setStepText]=useState({}),[typed,setTyped]=useState({});
 const [sigOpen,setSigOpen]=useState(()=>deep.current.sig==="1");
 // My saved signature, shown in report previews where it will be applied.
 const [mySig,setMySig]=useState(null),[sigVersion,setSigVersion]=useState(0);
 const [mode,setMode]=useState(()=>deep.current.student?"single":"studio"),[picked,setPicked]=useState([]);
 // Marks typed in the class grid and not saved yet: ask before leaving the grid.
 const dirty=useRef(false);
 const leaveGrid=()=>{if(dirty.current&&!window.confirm("You have marks that are not saved yet. Leave without saving them?"))return false;dirty.current=false;return true;};
 const call=useCallback(async(body,query="")=>{
  const c=browserSupabase();const {data:{session}}=await c.auth.getSession();
  if(!session)throw Error("Please sign in to your school first.");
  const r=await fetch("/api/school/"+code+"/term-reports"+query,{method:body?"POST":"GET",cache:"no-store",
   headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
 },[code]);
 const load=useCallback(async()=>{
  try{const d=await call(null,classId?"?classId="+classId+"&term="+term:"?term="+term);setData(d);setError("");
   const want=deep.current.tab,ok={write:d.me.teacher,queue:d.me.perms.length>0,roles:d.me.owner,design:d.me.canDesign,conduct:!!d.me.conduct};
   setTab(t=>t||(want&&ok[want]?want:d.me.teacher?"write":d.me.conduct?"conduct":d.me.perms.length?"queue":"roles"));
   if(want==="queue"&&deep.current.report){const q=(d.queue||[]).find(x=>x.id===deep.current.report);if(q)setFilter(q.status);}
   if(!classId&&d.classes[0])setClassId(d.classes[0].id);}catch(e){setError(e.message);}
 },[call,classId,term]);
 useEffect(()=>{load();},[load]);
 useEffect(()=>{const d=deep.current;if(!data)return;const ok={write:data.me.teacher,queue:data.me.perms.length>0,roles:data.me.owner};
  if(d.tab&&ok[d.tab])setTab(d.tab);if(d.class&&d.class!==classId)setClassId(d.class);if([1,2,3].includes(Number(d.term)))setTerm(Number(d.term));
  if(d.report){const q=(data.queue||[]).find(x=>x.id===d.report);if(q)setFilter(q.status);}},[qs]);
 // Confirmations close by themselves; a problem stays until the person reads it and presses Cancel.
 useEffect(()=>{if(!note||reportHelp(note))return;const t=setTimeout(()=>setNote(""),8000);return()=>clearTimeout(t);},[note]);
 useEffect(()=>{if(!data?.me?.hasSignature){setMySig(null);return;}let alive=true;
  (async()=>{try{const c=browserSupabase();const {data:{session}}=await c.auth.getSession();if(!session)return;
   const r=await fetch("/api/school/"+code+"/signature",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});const d=await r.json();
   if(alive)setMySig(d.signature?.image?{image:d.signature.image,name:d.signature.name,title:d.signature.title}:null);}catch{if(alive)setMySig(null);}})();
  return()=>{alive=false;};},[data?.me?.hasSignature,code,sigVersion]);
 useEffect(()=>{if(open)setTimeout(()=>document.getElementById("tr-form")?.scrollIntoView({behavior:"smooth",block:"start"}),50);},[open]);
 // After a step succeeds its comment box is cleared, so the text is never reused for the next step.
 // Pulls graded homework, quizzes and assessment marks into the empty cells of the open report.
 const pull=async(studentId)=>{setBusy(true);setNote("");try{const d=await call({action:"marks",classId,studentId,term});const r=d.result;
  const out=applyMarkSources(level,content,r.subjects,r.summary);setContent(out.content);
  setNote(out.filled.length?"Filled "+out.filled.length+" cells from "+r.homework+" graded homework or quizzes and "+r.assessments+" assessment marks"+(r.window?" ("+r.window.from+" to "+r.window.to+")":" (no term dates set, so all class homework was used)")+". Check them, then save.":"No graded homework, quizzes or assessment marks were found for the empty cells"+(r.window?" in this term.":"."));}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 const act=async(body,done)=>{setBusy(true);setNote("");try{await call(body);setNote(done);if(body.reportId)setStepText(t=>({...t,[body.reportId]:""}));await load();return true;}catch(e){setNote(e.message);return false;}finally{setBusy(false);}};
 if(error)return <main className="rem-resources"><section className="rem-resource-card" role="alert">{error}<p><button type="button" className="button" onClick={()=>{setError("");load();}}>Try again</button></p></section></main>;
 if(!data)return <main className="rem-resources"><p>Opening term reports…</p></main>;
 const cv=data.classView,level=cv?.level,design=cv?.design||data.design;
 if(deep.current.student&&cv&&cv.id===classId&&!deep.current.opened){const s=cv.students.find(x=>x.id===deep.current.student);deep.current.opened=true;
  if(s)setTimeout(()=>openStudent(s),0);}
 const openStudent=s=>{setOpen(s.id);setNote("");const r=s.report;setComment(r?.teacher_comment||"");
  const base=blankContent(level,level==="tvet"&&cv.modules?.length?cv.modules:cv.subjects,design);const loaded=r?{...base,...r.content}:base;
  if(level==="tvet")loaded.modules=(loaded.modules||[]).map(m=>m.competenceAuto?{...m,competence:"",competenceAuto:false}:m);
  setContent(loaded);};
 const editable=r=>!r||r.status==="draft"||r.status==="returned";
 const queue=(data.queue||[]).filter(q=>filter==="all"||q.status===filter);
 const reportUrl=()=>window.location.origin+"/s/"+(data.school?.code||"")+"/report-card";
 const mailtoFor=(q,to=q.familyEmails)=>"mailto:"+to.map(encodeURIComponent).join(",")+"?subject="+encodeURIComponent(q.student+": Term "+q.term_number+" report card · "+(data.school?.name||""))+
  "&body="+encodeURIComponent(reportMailText({school:data.school?.name||"",student:q.student,className:q.className,term:q.term_number,yearName:data.year?.name||"",template:q.template,content:q.content||{},
   teacherComment:q.teacher_comment||"",headComment:q.headteacher_comment||"",url:reportUrl()}).slice(0,1800));
 async function emailReports(list,to){
  if(!list.length)return;setBusy(true);setNote("");
  try{const r=(await call({action:"email",reportIds:list.map(q=>q.id),...(to?{to}:{})})).result||{};
   setNote(r.sent+(r.sent===1?" email sent":" emails sent")+" for "+r.reports+(r.reports===1?" report.":" reports.")+(r.noEmail?.length?" No email on file: "+r.noEmail.slice(0,5).join(", ")+".":"")+(r.failed?.length?" Not sent: "+r.failed.slice(0,3).join("; "):""));}
  catch(e){setNote(e.message);}finally{setBusy(false);}
 }
 const can=p=>data.me.perms.includes(p);
 const tabs=[data.me.teacher&&["write","Write reports"],data.me.conduct&&["conduct","Conduct marks"],data.me.perms.length&&["queue",data.me.perms.some(p=>p!=="reports.conduct")?"Review, approve and publish":"All submitted reports"],data.me.canDesign&&["design","Report design"],data.me.owner&&["roles","Who can do what"]].filter(Boolean);
 return <main className="rem-resources">
  <header><h1>Term Reports</h1><p>Teachers draft reports for their classes. The report template follows each class's education level. The people the school owner chooses review, approve and publish them to families.</p></header>
  <div className="rem-resource-toolbar">{tabs.map(([k,l])=><button key={k} type="button" className={"button"+(tab===k&&!(k==="queue"&&filter==="published")?"":" secondary")} onClick={()=>{if(tab==="write"&&k!=="write"&&!leaveGrid())return;setTab(k);if(k==="queue"&&filter==="published")setFilter("submitted");setNote("");}}>{l}</button>)}
   {data.me.perms.length>0&&<button type="button" className={"button"+(tab==="queue"&&filter==="published"?"":" secondary")} onClick={()=>{if(tab==="write"&&!leaveGrid())return;setTab("queue");setFilter("published");setPicked([]);setNote("");}}>Published reports ({(data.queue||[]).filter(q=>q.status==="published").length})</button>}</div>
  {(data.me.teacher||data.me.perms.includes("reports.approve"))&&<div className={"sig-panel"+(data.me.hasSignature?"":" missing")}>
   <div><strong>My e-signature</strong><small>{data.me.hasSignature?"Saved. It is applied when you "+(data.me.teacher?"submit":"approve")+" a report.":"Not set up yet. You need it to "+(data.me.teacher?"submit":"approve")+" reports."}</small></div>
   <button type="button" className={"button small"+(data.me.hasSignature?" secondary":"")} onClick={()=>setSigOpen(true)}>{data.me.hasSignature?"View or change":"Set up my e-signature"}</button>
  </div>}
  {sigOpen&&<SignaturePad code={code} onClose={()=>setSigOpen(false)} onSaved={()=>{setSigVersion(v=>v+1);load();}}/>}
  {note&&(()=>{const help=reportHelp(note);
   if(!help)return <p className="rem-resource-banner" role="status" style={{position:"fixed",right:24,bottom:24,zIndex:50,maxWidth:420,margin:0,display:"flex",gap:12,alignItems:"flex-start",boxShadow:"0 8px 24px rgba(20,40,80,.2)"}}><span style={{flex:1}}>{note}</span><button type="button" className="button small secondary" aria-label="Dismiss message" onClick={()=>setNote("")}>Close</button></p>;
   return <div role="alert" className="tr-help">
    <strong>{help.title}</strong>
    <p>{note}</p>
    <b>What to do</b>
    <ol>{help.steps.map(x=><li key={x}>{x}</li>)}</ol>
    <div className="tr-help-actions">
     {help.action==="signature"&&!sigOpen&&<button type="button" className="button small" onClick={()=>{setSigOpen(true);setNote("");}}>Set up my e-signature</button>}
     <button type="button" className="button small secondary" onClick={()=>setNote("")}>Cancel</button>
    </div></div>;})()}

  {tab==="conduct"&&data.me.conduct&&<ConductMarks classes={data.conductClasses||[]} call={call} setNote={setNote}/>}
  {tab==="write"&&<section>
   <div className="rem-resource-toolbar">
    <label>Class<select value={classId} onChange={e=>{if(!leaveGrid())return;setClassId(e.target.value);setOpen(null);}}>{data.classes.map(c=><option key={c.id} value={c.id}>{c.name} ({LEVEL[c.level]||"level not set"})</option>)}</select></label>
    <label>Term<select value={term} onChange={e=>{if(!leaveGrid())return;setTerm(Number(e.target.value));setOpen(null);}}>{[1,2,3].map(t=><option key={t} value={t}>Term {t}</option>)}</select></label>
   </div>
   {cv&&!level&&<p className="rem-resource-banner">This class has no education level yet. Ask the school administrator to set it under Administration, Academic Setup.</p>}
   {cv&&level&&studioLevels.includes(level)&&<div className="rem-resource-toolbar">
    <button type="button" className={"button small"+(mode==="studio"?"":" secondary")} onClick={()=>{setMode("studio");setOpen(null);}}>Whole class (Report Studio)</button>
    <button type="button" className={"button small"+(mode==="single"?"":" secondary")} onClick={()=>{if(leaveGrid())setMode("single");}}>One student at a time</button>
    {level==="tvet"&&<button type="button" className={"button small"+(mode==="template"?"":" secondary")} onClick={()=>{if(leaveGrid()){setMode("template");setOpen(null);}}}>Report template of this class</button>}</div>}
   {cv&&level==="tvet"&&mode==="template"&&cv.template&&<ClassTemplate key={classId} data={data} cv={cv} classId={classId} call={call} reload={load} setNote={setNote}/>}
   {cv&&level&&studioLevels.includes(level)&&mode==="studio"&&<ReportStudio key={classId+"-"+term} data={data} cv={cv} classId={classId} term={term} level={level} call={call} reload={load} onDirty={v=>{dirty.current=v;}}
     setNote={setNote} mySig={mySig} needSignature={()=>{setSigOpen(true);setNote("Add your e-signature first, then generate.");}} blankContent={blankContent}/>}
   {cv&&level&&(!studioLevels.includes(level)||mode==="single"||(mode==="template"&&level!=="tvet"))&&<><p><strong>Template:</strong> {TEMPLATE_LABEL[level]}</p>
    {(()=>{const drafts=cv.students.filter(s=>s.report&&editable(s.report));if(!drafts.length)return null;
     const submitAll=async()=>{if(!data.me.hasSignature){setSigOpen(true);setNote("Add your e-signature first, then sign the reports.");return;}
      const ready=[],skipped=[];
      for(const s of drafts){const content=s.report.content||{},clean=(()=>{try{return cleanContent(level,content,undefined,design);}catch(e){return null;}})();
       const miss=clean?missingForSubmit(level,clean,design):["marks that need correcting"];
       if(miss.length||String(s.report.teacher_comment||"").trim().length<5){skipped.push(s.name+" ("+(miss.length?miss.slice(0,2).join(", "):"teacher comment")+")");continue;}
       ready.push({studentId:s.id,content,teacherComment:s.report.teacher_comment});}
      if(!ready.length){setNote("No draft is complete yet. Still missing: "+skipped.slice(0,4).join("; ")+".");return;}
      setBusy(true);let sent=0;const failed=[];
      try{for(let i=0;i<ready.length;i+=40){const res=(await call({action:"saveMany",classId,term,submit:true,items:ready.slice(i,i+40)})).result.results;
        for(const r of res){if(r.ok)sent++;else failed.push((cv.students.find(x=>x.id===r.studentId)?.name||"Student")+": "+r.error);}}}
      catch(e){failed.push(e.message);}finally{setBusy(false);}
      await load();
      setNote(sent+(sent===1?" report":" reports")+" signed by you and sent for review."+(skipped.length?" Still drafts, not complete: "+skipped.slice(0,4).join("; ")+(skipped.length>4?" and "+(skipped.length-4)+" more":"")+".":"")+(failed.length?" Not sent: "+failed.slice(0,3).join("; "):""));};
     return <div className="rem-resource-toolbar"><button type="button" className="button" disabled={busy} onClick={submitAll}>Sign and submit all drafts ({drafts.length})</button>
      <small>Signs every finished draft in this class with your e-signature in one go. Drafts that are not complete stay as drafts and are listed.</small></div>;})()}
    <div className="table-wrap"><table><thead><tr><th>Student</th><th>Status</th><th/></tr></thead><tbody>{cv.students.map(s=><tr key={s.id}>
     <td>{s.name}</td><td>{s.report?STATUS[s.report.status]:"Not started"}</td>
     <td><button type="button" className="button small" onClick={()=>openStudent(s)}>{editable(s.report)?(s.report?"Continue":"Write report"):"View"}</button></td></tr>)}</tbody></table></div>
    {open&&content&&(()=>{const s=cv.students.find(x=>x.id===open);const r=s.report;
     return <section id="tr-form" className="rem-resource-card" style={{marginTop:16,scrollMarginTop:80}}>
      <h2>{s.name} · Term {term}</h2>
      {r?.status==="returned"&&<p className="rem-resource-banner">Returned to you: {r.return_reason}</p>}
      {editable(r)?<>
       {["primary","secondary","tvet"].includes(level)&&<div className="rem-resource-toolbar"><button type="button" className="button secondary" disabled={busy} onClick={()=>pull(s.id)}>Fill marks from homework, quizzes and assessments</button>
        <small>Only empty cells are filled. You can still type or change any mark.</small></div>}
       <ReportForm level={level} content={content} setContent={setContent} design={design}/>
       <div className="rem-resource-toolbar"><label>Days present<input {...inp} type="number" min={0} value={content.attendance?.present??""} onChange={e=>setContent({...content,attendance:{...content.attendance,present:e.target.value}})}/></label>
        <label>School days<input {...inp} type="number" min={0} value={content.attendance?.total??""} onChange={e=>setContent({...content,attendance:{...content.attendance,total:e.target.value}})}/></label></div>
       <label>Teacher comment
        {["primary","secondary","tvet"].includes(level)&&<CommentPicker pct={cleanContent(level,content,[],design).average} onPick={setComment}/>}
        <textarea {...inp} maxLength={1500} value={comment} onChange={e=>setComment(e.target.value)} placeholder="Pick a ready comment above, or type your own"/></label>
       {(()=>{const p=contentProblems(level,content,design);return p.length?<div className="rem-resource-banner" role="alert" style={{borderColor:"#dc2626",color:"#991b1b"}}><strong>Please correct before saving:</strong><ul style={{margin:"6px 0 0 18px"}}>{p.map(x=><li key={x}>{x}</li>)}</ul></div>:null;})()}
       <div className="rem-resource-links">
        <button type="button" className="button secondary" disabled={busy||contentProblems(level,content,design).length>0} onClick={()=>act({action:"save",classId,studentId:s.id,term,content,teacherComment:comment},"Draft saved.")}>Save draft</button>
        <button type="button" className="button" disabled={busy||contentProblems(level,content,design).length>0} onClick={async()=>{if(!data.me.hasSignature){setSigOpen(true);setNote("Add your e-signature first, then submit.");return;}if(await act({action:"save",classId,studentId:s.id,term,content,teacherComment:comment,submit:true},"Report signed and submitted for review."))setOpen(null);}}>Sign and submit for review</button>
        <button type="button" className="button secondary" onClick={()=>setOpen(null)}>Close</button>
       </div>
       <h3>Preview</h3>{["primary","secondary","tvet"].includes(level)&&<button type="button" className="button secondary" onClick={()=>window.print()}>Print draft / Save PDF</button>}<TermReportView
        report={{template:level,content:cleanContent(level,content,[],design),teacher_comment:comment,term_number:term,status:"draft",
         teacher_signature:mySig?{...mySig,preview:"applied when you submit"}:null}}
        student={s.name} studentCode={s.code} className={cv?.name||data.classes.find(x=>x.id===classId)?.name||""}
        yearName={data.year?.name} schoolName={data.school?.name} schoolCode={data.school?.code}
        logoUrl={data.school?.logoUrl} brandColor={data.school?.primaryColor} tagline={data.school?.tagline} photo={s.photo} qr={s.qr}
        yearTerms={s.yearTerms} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={design}/>
      </>:<><TermReportView report={{...r,term_number:term}} student={s.name} studentCode={s.code}
        className={data.classes.find(x=>x.id===classId)?.name||""} yearName={data.year?.name}
        schoolName={data.school?.name} schoolCode={data.school?.code} logoUrl={data.school?.logoUrl}
        brandColor={data.school?.primaryColor} tagline={data.school?.tagline} photo={s.photo} qr={s.qr} yearTerms={s.yearTerms} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={design}/>{["primary","secondary","tvet"].includes(level)&&<button type="button" className="button secondary" onClick={()=>window.print()}>Print / Save PDF</button>} <button type="button" className="button secondary" onClick={()=>setOpen(null)}>Close</button></>}
     </section>;})()}
   </>}
  </section>}

  {tab==="queue"&&<section>
   <div className="rem-resource-toolbar" role="group" aria-label="Show reports">
    {["submitted","reviewed","approved","returned","published","all"].map(s=><button key={s} type="button" aria-pressed={filter===s} className={"button small"+(filter===s?"":" secondary")} onClick={()=>{setFilter(s);setPicked([]);}}>{s==="all"?"All":STATUS[s]} ({(data.queue||[]).filter(q=>s==="all"||q.status===s).length})</button>)}</div>
   {filter==="published"&&queue.length>0&&<p className="muted">Published reports stay here as the school's copy. Open one to print, save as PDF or email it to the parents and the student.</p>}
   {!queue.length&&<p className="ds-empty">No reports in this list.</p>}
   {queue.length>1&&(()=>{const sel=queue.filter(q=>picked.includes(q.id));const run=async(step,ok,label)=>{
     if(step==="approve"&&!data.me.hasSignature){setSigOpen(true);setNote("Add your e-signature first, then approve.");return;}
     const todo=sel.filter(ok);if(!todo.length){setNote("None of the selected reports can be "+label+" from here.");return;}
     setBusy(true);let done=0;const failed=[];for(const q of todo){try{await call({action:"advance",reportId:q.id,step,comment:stepText[q.id]||""});done++;}catch(e){failed.push(q.student+": "+e.message);}}
     setBusy(false);setPicked([]);await load();setNote(done+(done===1?" report ":" reports ")+label+"."+(failed.length?" Not done: "+failed.slice(0,3).join("; "):""));};
    return <div className="rem-resource-toolbar" style={{position:"sticky",top:0,zIndex:5,background:"#fff",padding:"8px 0"}}>
     <label><input type="checkbox" checked={sel.length===queue.length} onChange={e=>setPicked(e.target.checked?queue.map(q=>q.id):[])}/> Select all {queue.length}</label>
     <span>{sel.length} selected</span>
     {can("reports.review")&&<button type="button" className="button small secondary" disabled={busy||!sel.length} onClick={()=>run("review",q=>q.status==="submitted","reviewed")}>Mark selected reviewed</button>}
     {can("reports.approve")&&<button type="button" className="button small" disabled={busy||!sel.length} onClick={()=>run("approve",q=>["submitted","reviewed"].includes(q.status),"signed and approved")}>Sign and approve selected</button>}
     {can("reports.publish")&&<button type="button" className="button small secondary" disabled={busy||!sel.length} onClick={()=>run("publish",q=>q.status==="approved","published to families")}>Publish selected</button>}
     {can("reports.publish")&&data.mailReady&&<button type="button" className="button small secondary" disabled={busy||!sel.some(q=>q.status==="published")} onClick={()=>emailReports(sel.filter(q=>q.status==="published"))}>Email selected to families</button>}
     <small>Open each report below to read it before you sign.</small></div>;})()}
   {queue.map(q=><details key={q.id} id={"rep-"+q.id} open={q.id===deep.current.report||undefined} ref={el=>{if(el&&q.id===deep.current.report&&!deep.current.scrolled){deep.current.scrolled=true;setTimeout(()=>el.scrollIntoView({behavior:"smooth",block:"start"}),100);}}} className="rem-resource-card" style={{marginBottom:10,scrollMarginTop:80,...(q.id===deep.current.report?{outline:"3px solid #f5b400"}:{})}}>
    <summary><input type="checkbox" aria-label={"Select report for "+q.student} checked={picked.includes(q.id)} onClick={e=>e.stopPropagation()} onChange={e=>setPicked(e.target.checked?[...picked,q.id]:picked.filter(x=>x!==q.id))}/> <strong>{q.student}</strong> · {q.className} · Term {q.term_number} · {LEVEL[q.template]} · {STATUS[q.status]}</summary>
    {["primary","secondary","tvet"].includes(q.template)&&<button type="button" className="button small secondary" onClick={()=>window.print()}>{q.status==="published"?"Print / Save PDF copy":"Print report preview / Save PDF"}</button>}
    <TermReportView report={!q.headteacher_signature&&mySig&&can("reports.approve")&&["submitted","reviewed"].includes(q.status)?{...q,headteacher_signature:{...mySig,preview:"applied when you approve"}}:q} student={q.student} studentCode={q.studentCode}
     className={q.className} yearName={data.year?.name} schoolName={data.school?.name}
     schoolCode={data.school?.code} logoUrl={data.school?.logoUrl} brandColor={data.school?.primaryColor} tagline={data.school?.tagline} photo={q.photo} qr={q.qr} yearTerms={q.yearTerms} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={q.design||data.design}/>
    {q.return_reason&&q.status==="returned"&&<p>Returned: {q.return_reason}</p>}
    <label>Comment or reason<textarea {...inp} maxLength={1500} value={stepText[q.id]||""} onChange={e=>setStepText({...stepText,[q.id]:e.target.value})}/></label>
    <div className="rem-resource-links">
     {q.status==="submitted"&&can("reports.review")&&<button type="button" className="button" disabled={busy} onClick={()=>act({action:"advance",reportId:q.id,step:"review",comment:stepText[q.id]||""},"Report reviewed.")}>Mark reviewed</button>}
     {["submitted","reviewed"].includes(q.status)&&can("reports.approve")&&<button type="button" className="button" disabled={busy} onClick={()=>{if(!data.me.hasSignature){setSigOpen(true);setNote("Add your e-signature first, then approve.");return;}act({action:"advance",reportId:q.id,step:"approve",comment:stepText[q.id]||""},"Report signed and approved. The comment is printed as the headteacher comment.");}}>Sign and approve</button>}
     {q.status==="approved"&&can("reports.publish")&&<button type="button" className="button" disabled={busy} onClick={()=>act({action:"advance",reportId:q.id,step:"publish"},"Report published. The family can now read it.")}>Publish to family</button>}
     {["submitted","reviewed","approved"].includes(q.status)&&(can("reports.review")||can("reports.approve"))&&<button type="button" className="button secondary" disabled={busy} onClick={()=>act({action:"advance",reportId:q.id,step:"return",comment:stepText[q.id]||""},"Report returned to the teacher.")}>Return to teacher</button>}
     {q.status==="published"&&can("reports.publish")&&(q.familyEmails?.length?(data.mailReady
      ?<button type="button" className="button" disabled={busy} onClick={()=>emailReports([q])}title={q.familyEmails.join(", ")}>Email to parents and student ({q.familyEmails.length})</button>
      :<a className="button" href={mailtoFor(q)}>Email to parents and student (open in my email app)</a>)
      :<small className="muted">No parent or student email on file. Type one below, or add it on the student's admission form.</small>)}
     {q.status==="published"&&can("reports.publish")&&<form style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}} onSubmit={async e=>{e.preventDefault();const to=(typed[q.id]||"").trim();if(!to)return;if(data.mailReady){await emailReports([q],to);setTyped(t=>({...t,[q.id]:""}));}else window.location.href=mailtoFor(q,[to]);}}>
      <input type="email" required maxLength={254} className="input" style={{maxWidth:260}} aria-label={"Send the report of "+q.student+" to an email"} placeholder="Student or parent email" value={typed[q.id]||""} onChange={e=>setTyped({...typed,[q.id]:e.target.value})}/>
      <button className="button small secondary" disabled={busy}>Send to this email</button></form>}
     {q.status==="published"&&can("reports.publish")&&<button type="button" className="button secondary" disabled={busy} onClick={()=>act({action:"advance",reportId:q.id,step:"withdraw",comment:stepText[q.id]||""},"Report withdrawn and returned to the teacher.")}>Withdraw</button>}
    </div>
   </details>)}
  </section>}

  {tab==="design"&&data.me.canDesign&&<ReportDesign data={data} call={call} reload={load} setNote={setNote}/>}

  {tab==="roles"&&data.members&&<section>
   <p>Choose who may review, approve and publish term reports. You, the owner, can always do all three. Teachers always draft reports for the classes they teach.</p>
   <div className="table-wrap"><table><thead><tr><th>Person</th><th>Role</th>{Object.values(PERM_LABEL).map(l=><th key={l}>{l}</th>)}<th/></tr></thead>
    <tbody>{data.members.map(m=><RoleRow key={m.id} m={m} busy={busy} onSave={p=>act({action:"roles",userId:m.id,permissions:p},"Saved for "+(m.name||m.email)+".")}/>)}</tbody></table></div>
  </section>}
 </main>;
}

function RoleRow({m,busy,onSave}){
 const [p,setP]=useState(m.permissions);
 const roleName={school_admin:"Principal",teacher:"Teacher",staff:"Staff"}[m.role]||m.role;
 return <tr><td>{m.name||m.email}<br/><small>{m.name?m.email:""}</small></td><td>{roleName}</td>
  {Object.keys(PERM_LABEL).map(k=><td key={k}><input type="checkbox" aria-label={PERM_LABEL[k]+" for "+(m.name||m.email)} checked={p.includes(k)} onChange={e=>setP(e.target.checked?[...p,k]:p.filter(x=>x!==k))}/></td>)}
  <td><button type="button" className="button small" disabled={busy||JSON.stringify([...p].sort())===JSON.stringify([...m.permissions].sort())} onClick={()=>onSave(p)}>Save</button></td></tr>;
}

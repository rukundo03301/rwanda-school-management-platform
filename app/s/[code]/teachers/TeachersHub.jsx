"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {rowState,niceDate,kigaliToday,addDays,coverSuggestions,clashFor,checkCoverDates} from "../../../../lib/teacher-cover.mjs";
import "./teachers.css";

// Teachers & Classes. Owner and principals (academics.manage): who teaches what, by teacher or by class,
// give a class to another teacher, cover a teacher who is away (ends by itself), class teachers, and
// requests from teachers. A teacher: their own classes (with covers) and "Request a class".
// Every change is checked again on the server.
const cname=c=>c?c.name+(c.section?" "+c.section:""):"Class";
const TABS=["teachers","classes","away","requests"];

export default function TeachersHub({code}){
 const sp=useSearchParams(),router=useRouter();
 const [client,setClient]=useState(null),[d,setD]=useState(null),[err,setErr]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const [dialog,setDialog]=useState(null),[q,setQ]=useState("");
 useEffect(()=>{setClient(browserSupabase());},[]);
 const call=useCallback(async body=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/teachers",{method:body?"POST":"GET",cache:"no-store",
   headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Something did not work. Try again.");return j;
 },[client,code]);
 const load=useCallback(async()=>{try{setD(await call());setErr("");}catch(e){setErr(e.message);}},[call]);
 useEffect(()=>{if(client)load();},[client,load]);
 // One place for every change: runs it, shows the result, reloads, closes the dialog.
 const run=async(body,done)=>{
  setBusy(true);setErr("");
  try{const j=await call(body);setMsg(typeof done==="function"?done(j):done);setDialog(null);await load();return j;}
  catch(e){setErr(e.message);return null;}finally{setBusy(false);}
 };

 const v=useMemo(()=>{
  if(!d)return null;
  const today=d.today||kigaliToday();
  const cls=new Map(d.classes.map(c=>[c.id,c])),subj=new Map(d.subjects.map(s=>[s.id,s]));
  const ppl=new Map([...d.teachers,...(d.others||[])].map(p=>[p.id,p]));
  const who=id=>ppl.get(id)?.name||"Teacher";
  const label=a=>cname(cls.get(a.class_id))+" · "+(subj.get(a.subject_id)?.name||"Subject");
  const rows=d.assignments.map(a=>({...a,state:rowState(a,today)})).filter(a=>a.state!=="ended"&&a.state!=="off");
  const subjectsOf=id=>d.classSubjects.filter(m=>m.class_id===id).map(m=>subj.get(m.subject_id)).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name));
  const awayOf=id=>d.absences.find(x=>x.teacher_id===id&&x.status==="active");
  return {today,cls,subj,who,label,rows,subjectsOf,awayOf};
 },[d]);

 if(err&&!d)return <section className="tc-wrap"><div className="tc-alert bad"><b>Could not open Teachers & Classes</b><span>{err}</span><button className="tc-btn ghost" onClick={load}>Try again</button></div></section>;
 if(!d||!v)return <section className="tc-wrap"><p className="tc-muted">Loading teachers and classes…</p></section>;
 const manager=d.actor.manager;
 const pending=d.requests.filter(r=>r.status==="pending");
 const tab=manager?(TABS.includes(sp.get("tab"))?sp.get("tab"):"teachers"):"mine";
 const go=t=>router.replace("/s/"+code+"/teachers?tab="+t,{scroll:false});
 const shared={d,v,run,busy,setDialog,code};

 return <section className="tc-wrap">
  <header className="tc-head">
   <div><h2>{manager?"Teachers & Classes":"My Classes"}</h2>
    <p>{manager?"See who teaches what, add or remove classes, and cover a teacher who is away. A cover ends by itself on its last day.":"The classes you teach. Covers for a teacher who is away show in orange and end by themselves."}</p></div>
   {!manager&&d.actor.teacher&&<button className="tc-btn" onClick={()=>setDialog({kind:"request"})}>+ Request a class</button>}
  </header>
  {msg&&<div className="tc-alert good"><span>{msg}</span><button className="tc-btn ghost" onClick={()=>setMsg("")}>Close</button></div>}
  {err&&<div className="tc-alert bad"><b>That did not work</b><span>{err}</span><button className="tc-btn ghost" onClick={()=>setErr("")}>Close</button></div>}
  {!d.year&&<div className="tc-alert bad"><span>There is no current school year yet. Set one in School Settings first.</span></div>}
  {manager&&<nav className="tc-tabs" role="tablist">
   {[["teachers","By teacher",d.teachers.length],["classes","By class",d.classes.length],["away","Away & covers",d.absences.length],["requests","Requests",pending.length]].map(([k,l,n])=>
    <button key={k} role="tab" aria-selected={tab===k} className={tab===k?"on":""} onClick={()=>go(k)}>{l}<b className={k==="requests"&&n?"hot":""}>{n}</b></button>)}
  </nav>}
  {tab==="teachers"&&<ByTeacher {...shared} q={q} setQ={setQ} call={call} setErr={setErr}/>}
  {tab==="classes"&&<ByClass {...shared}/>}
  {tab==="away"&&<Away {...shared}/>}
  {tab==="requests"&&<Requests {...shared}/>}
  {tab==="mine"&&<Mine {...shared}/>}
  {dialog&&<Dialog {...shared} dlg={dialog}/>}
 </section>;
}

function Chip({a,v,children,tone}){
 const t=tone||(a.state==="cover"||a.state==="cover-soon"?"cover":a.state==="paused"?"paused":"");
 return <span className={"tc-chip "+t}><span>{v.label(a)}{children}</span></span>;
}
function coverNote(a,v,mine){
 const until="until "+niceDate(a.ends_on);
 const forWho=a.covering_for?(mine?" for ":" (for ")+v.who(a.covering_for)+(mine?"":")"):"";
 if(a.state==="cover-soon")return " · Cover from "+niceDate(a.starts_on)+" "+until+forWho;
 return " · Cover "+until+forWho;
}

const when=iso=>{if(!iso)return "never";const d=Math.floor((Date.now()-Date.parse(iso))/86400000);return d<=0?"today":d===1?"yesterday":d+" days ago";};
// Opens the teacher's own workspace in a new tab, view only, so the owner or principal sees exactly what they see.
async function viewAccount(t,code,call,setErr){
 const w=window.open("about:blank","_blank");
 try{
  const r=(await call({action:"viewAs",teacherId:t.id})).result;
  const url="/s/"+code+"/viewas#"+encodeURIComponent(JSON.stringify({pass:r.pass,name:r.name,role:r.role,path:r.path,exp:r.expiresAt,back:r.back}));
  if(w)w.location.href=url;else window.location.href=url;
 }catch(e){if(w)w.close();setErr(e.message);}
}
function Activity({a,t}){
 if(!a)return null;
 const r=a.reports;
 return <div className="tc-row"><b>This year</b><div className="tc-chips">
  <span className="tc-chip">Reports: {r.draft} draft · {r.waiting} waiting for review · {r.approved+r.published} approved or published</span>
  <span className="tc-chip">Homework: {a.homework.total} set ({a.homework.last30} in the last 30 days)</span>
  <span className="tc-chip">Last signed in {when(t.lastSignIn)} · last work {when(a.lastWork)}</span>
 </div></div>;
}
function ByTeacher({d,v,setDialog,q,setQ,code,call,setErr}){
 const list=d.teachers.filter(t=>!q||(t.name+" "+t.email).toLowerCase().includes(q.toLowerCase()));
 return <div className="tc-list">
  <input className="tc-search" placeholder="Search a teacher" value={q} onChange={e=>setQ(e.target.value)}/>
  {!d.teachers.length&&<p className="tc-muted">No teachers yet. Add staff with the Teacher position in People.</p>}
  {list.map(t=>{
   const mine=v.rows.filter(a=>a.teacher_id===t.id);
   const regular=mine.filter(a=>a.kind!=="cover"),covers=mine.filter(a=>a.kind==="cover");
   const classTeacher=d.classes.filter(c=>c.class_teacher_id===t.id);
   const away=v.awayOf(t.id);
   return <article key={t.id} className={"tc-card"+(away?" away":"")}>
    <div className="tc-card-top">
     <div><h3>{t.name}</h3><small>{t.email}</small></div>
     <button className="tc-btn ghost" title="See this teacher's workspace exactly as they see it. View only." onClick={()=>viewAccount(t,code,call,setErr)}>View their account</button>
     {away?<span className="tc-badge away">Away until {niceDate(away.ends_on)}</span>:null}
     {away?<button className="tc-btn ghost" onClick={()=>setDialog({kind:"absence",absence:away})}>Change absence</button>
      :<button className="tc-btn warn" disabled={!regular.length} title={regular.length?"":"This teacher has no classes to cover"} onClick={()=>setDialog({kind:"away",teacher:t})}>Away / sick</button>}
    </div>
    <div className="tc-row"><b>Teaches</b><div className="tc-chips">
     {regular.length?regular.map(a=><Chip key={a.class_id+a.subject_id} a={a} v={v}>
      {a.state==="paused"&&<em> · paused while away</em>}
      <span className="tc-chip-acts">
       <button onClick={()=>setDialog({kind:"give",from:t,a})}>Give to…</button>
       <button onClick={()=>setDialog({kind:"cover",forTeacher:t,a})}>Cover…</button>
       <button aria-label={"Remove "+v.label(a)} onClick={()=>setDialog({kind:"remove",teacher:t,a})}>×</button>
      </span></Chip>):<span className="tc-muted">No classes yet</span>}
     <button className="tc-btn small" onClick={()=>setDialog({kind:"add",teacher:t})}>+ Add class</button>
    </div></div>
    <Activity a={d.activity?.[t.id]} t={t}/>
    {classTeacher.length>0&&<div className="tc-row"><b>Class teacher of</b><div className="tc-chips">{classTeacher.map(c=><span key={c.id} className="tc-chip ct">{cname(c)}</span>)}</div></div>}
    {covers.length>0&&<div className="tc-row"><b>Covering</b><div className="tc-chips">{covers.map(a=><Chip key={a.class_id+a.subject_id} a={a} v={v}>
     <em>{coverNote(a,v,false)}</em>
     <span className="tc-chip-acts"><button onClick={()=>setDialog({kind:"endcover",teacher:t,a})}>End</button></span></Chip>)}</div></div>}
   </article>;})}
 </div>;
}

function ByClass({d,v,run,busy,setDialog}){
 if(!d.classes.length)return <p className="tc-muted">No active classes this year. Add classes in School Settings.</p>;
 return <div className="tc-grid">
  {d.classes.map(c=>{
   const subs=v.subjectsOf(c.id);
   const gaps=subs.filter(s=>!v.rows.some(a=>a.class_id===c.id&&a.subject_id===s.id&&(a.state==="regular"||a.state==="cover")));
   return <article key={c.id} className="tc-card">
    <div className="tc-card-top"><div><h3>{cname(c)}</h3><small>{subs.length} subjects{gaps.length?" · ":""}{gaps.length?<span className="tc-red">{gaps.length} without a teacher</span>:""}</small></div></div>
    <label className="tc-field"><span>Class teacher</span>
     <select value={c.class_teacher_id||""} disabled={busy} onChange={e=>run({action:"classTeacher",classId:c.id,teacherId:e.target.value||null},
      e.target.value?v.who(e.target.value)+" is now class teacher of "+cname(c)+".":"Class teacher removed from "+cname(c)+".")}>
      <option value="">No class teacher</option>
      {d.teachers.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
     </select></label>
    <table className="tc-table tc-classtab"><tbody>
     {subs.map(s=>{const here=v.rows.filter(a=>a.class_id===c.id&&a.subject_id===s.id);
      return <tr key={s.id}><td>{s.name}</td><td>
       {here.length?here.map(a=><span key={a.teacher_id} className={"tc-who "+(a.kind==="cover"?"cover":a.state==="paused"?"paused":"")}>
        {v.who(a.teacher_id)}{a.kind==="cover"?" (cover until "+niceDate(a.ends_on)+")":a.state==="paused"?" (away)":""}</span>)
        :<button className="tc-gap" onClick={()=>setDialog({kind:"fill",c,s})}>No teacher · choose</button>}
       {here.length>0&&<button className="tc-link" onClick={()=>setDialog({kind:"fill",c,s})}>change</button>}
      </td></tr>;})}
     {!subs.length&&<tr><td className="tc-muted">No subjects in this class yet. Add them in School Settings.</td></tr>}
    </tbody></table>
   </article>;})}
 </div>;
}

// Another teacher who still teaches this class and subject for good, so it needs no cover.
function stillTaught(rows,a,awayId){
 return rows.find(o=>o.active&&o.kind!=="cover"&&o.teacher_id!==awayId&&o.class_id===a.class_id&&o.subject_id===a.subject_id);
}

function Away({d,v,setDialog}){
 return <div className="tc-list">
  <p className="tc-muted">To mark a teacher away, open <b>By teacher</b> and press <b>Away / sick</b> on their card.</p>
  {!d.absences.length&&<p className="tc-muted">Nobody is away right now.</p>}
  {d.absences.map(x=>{
   const covers=v.rows.filter(a=>a.kind==="cover"&&a.absence_id===x.id);
   const theirs=v.rows.filter(a=>a.teacher_id===x.teacher_id&&a.kind!=="cover");
   const open=theirs.filter(a=>!covers.some(c=>c.class_id===a.class_id&&c.subject_id===a.subject_id)&&!stillTaught(v.rows,a,x.teacher_id));
   const reason=(d.reasons.away.find(([k])=>k===x.reason)||[,"Away"])[1];
   return <article key={x.id} className="tc-card away">
    <div className="tc-card-top"><div><h3>{v.who(x.teacher_id)}</h3><small>{reason} · {niceDate(x.starts_on)} to {niceDate(x.ends_on)}{x.pause_access?" · access paused":""}</small>{x.note&&<p className="tc-note">{x.note}</p>}</div>
     <button className="tc-btn ghost" onClick={()=>setDialog({kind:"absence",absence:x})}>End or change</button></div>
    <div className="tc-row"><b>Covered by</b><div className="tc-chips">
     {covers.length?covers.map(a=><Chip key={a.teacher_id+a.class_id+a.subject_id} a={a} v={v}><em> → {v.who(a.teacher_id)}</em></Chip>):<span className="tc-muted">No covers</span>}
    </div></div>
    {open.length>0&&<div className="tc-row"><b className="tc-red">Not covered</b><div className="tc-chips">
     {open.map(a=><Chip key={a.class_id+a.subject_id} a={a} v={v} tone="gap"><span className="tc-chip-acts">
      <button onClick={()=>setDialog({kind:"cover",forTeacher:{id:x.teacher_id,name:v.who(x.teacher_id)},a,absence:x})}>Cover…</button></span></Chip>)}
    </div></div>}
   </article>;})}
 </div>;
}

function Requests({d,v,run,busy}){
 const [notes,setNotes]=useState({});
 const pending=d.requests.filter(r=>r.status==="pending"),done=d.requests.filter(r=>r.status!=="pending");
 return <div className="tc-list">
  {!pending.length&&<p className="tc-muted">No requests waiting. Teachers can ask for a class from their own My Classes page.</p>}
  {pending.map(r=>{const c=v.cls.get(r.class_id);
   return <article key={r.id} className="tc-card">
    <div className="tc-card-top"><div><h3>{v.who(r.teacher_id)} asks for {cname(c)}</h3><small>Sent {new Date(r.created_at).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</small></div></div>
    <ul className="tc-req">{r.subject_ids.map(s=>{const clash=clashFor(d.assignments,r.teacher_id,r.class_id,s,v.today);
     return <li key={s}>{v.subj.get(s)?.name||"Subject"}{clash.length>0&&<span className="tc-warn"> ⚠ already taught by {clash.map(v.who).join(", ")} — both will teach it</span>}</li>;})}</ul>
    {r.note&&<p className="tc-note">“{r.note}”</p>}
    <label className="tc-field"><span>Note to the teacher (optional)</span><input value={notes[r.id]||""} maxLength={500} onChange={e=>setNotes({...notes,[r.id]:e.target.value})}/></label>
    <div className="tc-acts">
     <button className="tc-btn" disabled={busy} onClick={()=>run({action:"request.decide",requestId:r.id,decision:"approve",note:notes[r.id]||""},"Approved. "+v.who(r.teacher_id)+" now teaches "+cname(c)+".")}>Approve</button>
     <button className="tc-btn ghost" disabled={busy} onClick={()=>run({action:"request.decide",requestId:r.id,decision:"decline",note:notes[r.id]||""},"Request declined.")}>Decline</button>
    </div>
   </article>;})}
  {done.length>0&&<><h4 className="tc-sub">Answered in the last 30 days</h4>
   <table className="tc-table"><tbody>{done.map(r=><tr key={r.id}><td>{v.who(r.teacher_id)}</td><td>{cname(v.cls.get(r.class_id))}</td>
    <td><span className={"tc-badge "+r.status}>{r.status}</span></td><td className="tc-muted">{r.decision_note||""}</td></tr>)}</tbody></table></>}
 </div>;
}

function Mine({d,v,run,busy}){
 const mine=v.rows.filter(a=>a.teacher_id===d.actor.id);
 const regular=mine.filter(a=>a.kind!=="cover"),covers=mine.filter(a=>a.kind==="cover");
 const classTeacher=d.classes.filter(c=>c.class_teacher_id===d.actor.id);
 const away=v.awayOf(d.actor.id);
 return <div className="tc-list">
  {away&&<div className="tc-alert warn"><span>You are marked away until {niceDate(away.ends_on)}.{away.pause_access?" Your classes are paused until you are back.":""}</span></div>}
  <article className="tc-card">
   <div className="tc-row"><b>My classes</b><div className="tc-chips">
    {regular.length?regular.map(a=><Chip key={a.class_id+a.subject_id} a={a} v={v}>{a.state==="paused"&&<em> · paused while you are away</em>}</Chip>):<span className="tc-muted">No classes yet. Press Request a class.</span>}
   </div></div>
   {classTeacher.length>0&&<div className="tc-row"><b>Class teacher of</b><div className="tc-chips">{classTeacher.map(c=><span key={c.id} className="tc-chip ct">{cname(c)}</span>)}</div></div>}
   {covers.length>0&&<div className="tc-row"><b>Covering</b><div className="tc-chips">{covers.map(a=><Chip key={a.class_id+a.subject_id} a={a} v={v}><em>{coverNote(a,v,true)}</em></Chip>)}</div></div>}
  </article>
  <h4 className="tc-sub">My class requests</h4>
  {!d.requests.length&&<p className="tc-muted">You have not asked for a class yet.</p>}
  {d.requests.length>0&&<table className="tc-table"><tbody>{d.requests.map(r=><tr key={r.id}>
   <td>{cname(v.cls.get(r.class_id))}</td><td>{r.subject_ids.map(s=>v.subj.get(s)?.name).filter(Boolean).join(", ")}</td>
   <td><span className={"tc-badge "+r.status}>{r.status==="pending"?"waiting for the principal":r.status}</span>{r.decision_note&&<div className="tc-muted">{r.decision_note}</div>}</td>
   <td>{r.status==="pending"&&<button className="tc-btn ghost small" disabled={busy} onClick={()=>run({action:"request.cancel",requestId:r.id},"Request cancelled.")}>Cancel</button>}</td></tr>)}</tbody></table>}
 </div>;
}

// Every dialog has a Cancel button and explains in one line what will happen.
function Dialog({d,v,run,busy,setDialog,dlg}){
 const close=()=>setDialog(null);
 const today=v.today;
 const [f,setF]=useState(()=>{
  if(dlg.kind==="add")return {classId:"",subjectIds:[]};
  if(dlg.kind==="give")return {toId:"",subjectIds:[dlg.a.subject_id],classTeacherToo:false};
  if(dlg.kind==="cover")return {teacherId:"",startsOn:dlg.absence?.starts_on&&dlg.absence.starts_on>today?dlg.absence.starts_on:today,endsOn:dlg.absence?.ends_on||addDays(today,4)};
  if(dlg.kind==="remove")return {reason:""};
  if(dlg.kind==="away")return {reason:"sick",startsOn:today,endsOn:addDays(today,4),note:"",pauseAccess:false,all:"",covers:{}};
  if(dlg.kind==="absence")return {endsOn:dlg.absence.ends_on};
  if(dlg.kind==="fill")return {teacherId:""};
  if(dlg.kind==="request")return {classId:"",subjectIds:[],note:""};
  return {};
 });
 const set=p=>setF(o=>({...o,...p}));
 const toggle=id=>set({subjectIds:f.subjectIds.includes(id)?f.subjectIds.filter(x=>x!==id):[...f.subjectIds,id]});
 const opt=t=>t.name+(t.sameSubject?" · teaches this subject":t.knowsClass?" · knows this class":"")+" · "+t.load+" classes";
 let title="",body=null,ok=null;

 if(dlg.kind==="add"){
  const t=dlg.teacher,subs=f.classId?v.subjectsOf(f.classId):[];
  const has=s=>v.rows.some(a=>a.teacher_id===t.id&&a.class_id===f.classId&&a.subject_id===s&&a.kind!=="cover");
  title="Add a class to "+t.name;
  body=<><ClassPick d={d} value={f.classId} onChange={id=>set({classId:id,subjectIds:[]})}/>
   {f.classId&&<fieldset className="tc-checks"><legend>Subjects they will teach</legend>
    {subs.map(s=>{const other=v.rows.filter(a=>a.class_id===f.classId&&a.subject_id===s.id&&a.teacher_id!==t.id&&a.kind!=="cover");
     return <label key={s.id}><input type="checkbox" disabled={has(s.id)} checked={has(s.id)||f.subjectIds.includes(s.id)} onChange={()=>toggle(s.id)}/>{s.name}
      {has(s.id)?<em> · already theirs</em>:other.length?<em> · now {other.map(a=>v.who(a.teacher_id)).join(", ")}</em>:null}</label>;})}
    {!subs.length&&<p className="tc-muted">This class has no subjects yet.</p>}</fieldset>}</>;
  ok=<button className="tc-btn" disabled={busy||!f.subjectIds.length} onClick={()=>run({action:"assign",teacherId:t.id,classId:f.classId,subjectIds:f.subjectIds},
   t.name+" now teaches "+f.subjectIds.length+" subject"+(f.subjectIds.length>1?"s":"")+" in "+cname(v.cls.get(f.classId))+".")}>Add class</button>;
 }else if(dlg.kind==="give"){
  const {from,a}=dlg,c=v.cls.get(a.class_id);
  const theirs=v.rows.filter(x=>x.teacher_id===from.id&&x.class_id===a.class_id&&x.kind!=="cover");
  const sug=coverSuggestions({teachers:d.teachers,assignments:d.assignments,classId:a.class_id,subjectId:a.subject_id,awayIds:[from.id],today});
  title="Give "+cname(c)+" to another teacher";
  body=<><p className="tc-muted">For good: {from.name} stops teaching it and the new teacher keeps it. For a few days, use Cover instead.</p>
   <label className="tc-field"><span>New teacher</span><select value={f.toId} onChange={e=>set({toId:e.target.value})}><option value="">Choose a teacher</option>{sug.map(t=><option key={t.id} value={t.id}>{opt(t)}</option>)}</select></label>
   <fieldset className="tc-checks"><legend>Subjects to give</legend>{theirs.map(x=><label key={x.subject_id}><input type="checkbox" checked={f.subjectIds.includes(x.subject_id)} onChange={()=>toggle(x.subject_id)}/>{v.subj.get(x.subject_id)?.name}</label>)}</fieldset>
   {c?.class_teacher_id===from.id&&<label className="tc-check1"><input type="checkbox" checked={f.classTeacherToo} onChange={e=>set({classTeacherToo:e.target.checked})}/>Also make them class teacher of {cname(c)}</label>}</>;
  ok=<button className="tc-btn" disabled={busy||!f.toId||!f.subjectIds.length} onClick={()=>run({action:"give",fromId:from.id,toId:f.toId,classId:a.class_id,subjectIds:f.subjectIds,classTeacherToo:f.classTeacherToo},
   cname(c)+" now belongs to "+v.who(f.toId)+".")}>Give class</button>;
 }else if(dlg.kind==="cover"){
  const {forTeacher,a}=dlg;
  const sug=coverSuggestions({teachers:d.teachers,assignments:d.assignments,classId:a.class_id,subjectId:a.subject_id,awayIds:[forTeacher.id],today});
  const bad=checkCoverDates(f.startsOn,f.endsOn,today);
  title="Cover "+v.label(a);
  body=<><p className="tc-muted">The cover teacher teaches this class from the first day to the last day, then it leaves their list by itself. {forTeacher.name} keeps the class.</p>
   <label className="tc-field"><span>Cover teacher</span><select value={f.teacherId} onChange={e=>set({teacherId:e.target.value})}><option value="">Choose a teacher</option>{sug.map(t=><option key={t.id} value={t.id}>{opt(t)}</option>)}</select></label>
   <Dates f={f} set={set} bad={bad}/></>;
  ok=<button className="tc-btn" disabled={busy||!f.teacherId||!!bad} onClick={()=>run({action:"cover",teacherId:f.teacherId,classId:a.class_id,subjectId:a.subject_id,forId:forTeacher.id,startsOn:f.startsOn,endsOn:f.endsOn},
   v.who(f.teacherId)+" covers "+v.label(a)+" until "+niceDate(f.endsOn)+".")}>Start cover</button>;
 }else if(dlg.kind==="remove"){
  const {teacher,a}=dlg;
  title="Remove "+v.label(a)+" from "+teacher.name;
  body=<><p className="tc-muted">{teacher.name} will no longer see this class. Marks, homework and reports already made stay.</p>
   <label className="tc-field"><span>Why?</span><select value={f.reason} onChange={e=>set({reason:e.target.value})}><option value="">Choose a reason</option>{d.reasons.remove.map(r=><option key={r}>{r}</option>)}</select></label></>;
  ok=<button className="tc-btn danger" disabled={busy||(!f.reason&&a.state!=="paused")} onClick={()=>run({action:"remove",teacherId:teacher.id,classId:a.class_id,subjectId:a.subject_id,reason:f.reason},v.label(a)+" removed from "+teacher.name+".")}>Remove</button>;
 }else if(dlg.kind==="endcover"){
  const {teacher,a}=dlg;
  title="End this cover now?";
  body=<p className="tc-muted">{teacher.name} stops covering {v.label(a)} today. What they entered stays.</p>;
  ok=<button className="tc-btn danger" disabled={busy} onClick={()=>run({action:"remove",teacherId:teacher.id,classId:a.class_id,subjectId:a.subject_id},"Cover ended.")}>End cover</button>;
 }else if(dlg.kind==="fill"){
  const {c,s}=dlg;
  const sug=coverSuggestions({teachers:d.teachers,assignments:d.assignments,classId:c.id,subjectId:s.id,today});
  title=cname(c)+" · "+s.name;
  body=<label className="tc-field"><span>Teacher</span><select value={f.teacherId} onChange={e=>set({teacherId:e.target.value})}><option value="">Choose a teacher</option>{sug.map(t=><option key={t.id} value={t.id}>{opt(t)}</option>)}</select></label>;
  ok=<button className="tc-btn" disabled={busy||!f.teacherId} onClick={()=>run({action:"assign",teacherId:f.teacherId,classId:c.id,subjectIds:[s.id]},v.who(f.teacherId)+" now teaches "+s.name+" in "+cname(c)+".")}>Save</button>;
 }else if(dlg.kind==="away"){
  const t=dlg.teacher;
  const all=v.rows.filter(a=>a.teacher_id===t.id&&a.kind!=="cover");
  const theirs=all.filter(a=>!stillTaught(v.rows,a,t.id));
  const shared=all.filter(a=>stillTaught(v.rows,a,t.id));
  const bad=checkCoverDates(f.startsOn,f.endsOn,today);
  const pick=(a,id)=>set({covers:{...f.covers,[a.class_id+"#"+a.subject_id]:id}});
  const sameForAll=id=>set({all:id,covers:Object.fromEntries(theirs.map(a=>[a.class_id+"#"+a.subject_id,id]))});
  const chosen=theirs.filter(a=>f.covers[a.class_id+"#"+a.subject_id]).length;
  title=t.name+" is away";
  body=<>
   <div className="tc-two"><label className="tc-field"><span>Reason</span><select value={f.reason} onChange={e=>set({reason:e.target.value})}>{d.reasons.away.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label></div>
   <Dates f={f} set={set} bad={bad}/>
   <label className="tc-field"><span>Note (optional)</span><input value={f.note} maxLength={500} onChange={e=>set({note:e.target.value})} placeholder="e.g. Hospital, back on Monday"/></label>
   <label className="tc-check1"><input type="checkbox" checked={f.pauseAccess} onChange={e=>set({pauseAccess:e.target.checked})}/>Pause {t.name}'s access to these classes while away</label>
   <h4 className="tc-sub">Who covers each class?</h4>
   <label className="tc-field"><span>Same teacher for all</span><select value={f.all} onChange={e=>sameForAll(e.target.value)}><option value="">Choose one by one below</option>
    {d.teachers.filter(x=>x.id!==t.id).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <table className="tc-table tc-covtab"><tbody>{shared.map(a=><tr key={"s"+a.class_id+a.subject_id}><td>{v.label(a)}</td><td className="tc-muted">Still taught by {v.who(stillTaught(v.rows,a,t.id).teacher_id)}</td></tr>)}{theirs.map(a=>{const sug=coverSuggestions({teachers:d.teachers,assignments:d.assignments,classId:a.class_id,subjectId:a.subject_id,awayIds:[t.id],today});
    return <tr key={a.class_id+a.subject_id}><td>{v.label(a)}</td><td><select value={f.covers[a.class_id+"#"+a.subject_id]||""} onChange={e=>pick(a,e.target.value)}>
     <option value="">No cover</option>{sug.map(x=><option key={x.id} value={x.id}>{opt(x)}</option>)}</select></td></tr>;})}</tbody></table>
   <p className="tc-muted">{theirs.length?chosen+" of "+theirs.length+" classes covered.":"Every class still has another teacher."} Covers end by themselves on {niceDate(f.endsOn)||"the last day"}.</p></>;
  ok=<button className="tc-btn" disabled={busy||!!bad} onClick={()=>run({action:"away",teacherId:t.id,reason:f.reason,startsOn:f.startsOn,endsOn:f.endsOn,note:f.note,pauseAccess:f.pauseAccess,
   covers:theirs.map(a=>({classId:a.class_id,subjectId:a.subject_id,teacherId:f.covers[a.class_id+"#"+a.subject_id]||null}))},
   j=>t.name+" is marked away. "+j.added+" class"+(j.added===1?"":"es")+" covered"+(j.uncovered?", "+j.uncovered+" without cover":"")+".")}>Start cover</button>;
 }else if(dlg.kind==="absence"){
  const x=dlg.absence;
  title=v.who(x.teacher_id)+" · away until "+niceDate(x.ends_on);
  body=<><p className="tc-muted">If the teacher is back, end it now: covers stop today and their classes come back. To change the last day, pick a new date.</p>
   <label className="tc-field"><span>New last day</span><input type="date" min={today} value={f.endsOn} onChange={e=>set({endsOn:e.target.value})}/></label>
   <button className="tc-btn ghost" disabled={busy||!f.endsOn||f.endsOn===x.ends_on||f.endsOn<today} onClick={()=>run({action:"absence.change",absenceId:x.id,endsOn:f.endsOn},"New last day: "+niceDate(f.endsOn)+". Covers follow it.")}>Save new last day</button></>;
  ok=<button className="tc-btn danger" disabled={busy} onClick={()=>run({action:"absence.end",absenceId:x.id},v.who(x.teacher_id)+" is back. Covers ended.")}>Teacher is back · end now</button>;
 }else if(dlg.kind==="request"){
  const subs=f.classId?v.subjectsOf(f.classId):[];
  const mineHas=s=>v.rows.some(a=>a.teacher_id===d.actor.id&&a.class_id===f.classId&&a.subject_id===s&&a.kind!=="cover");
  const taken=s=>(d.taken||[]).includes(f.classId+"#"+s);
  title="Request a class";
  body=<><p className="tc-muted">The principal approves or declines. You will see the answer here and in your bell.</p>
   <ClassPick d={d} value={f.classId} onChange={id=>set({classId:id,subjectIds:[]})}/>
   {f.classId&&<fieldset className="tc-checks"><legend>Subjects</legend>{subs.map(s=><label key={s.id}><input type="checkbox" disabled={mineHas(s.id)} checked={mineHas(s.id)||f.subjectIds.includes(s.id)} onChange={()=>toggle(s.id)}/>{s.name}
    {mineHas(s.id)?<em> · already yours</em>:taken(s.id)?<em> · another teacher has it</em>:null}</label>)}</fieldset>}
   <label className="tc-field"><span>Why? (optional)</span><input value={f.note} maxLength={500} onChange={e=>set({note:e.target.value})} placeholder="e.g. I taught this class last year"/></label></>;
  ok=<button className="tc-btn" disabled={busy||!f.subjectIds.length} onClick={()=>run({action:"request.create",classId:f.classId,subjectIds:f.subjectIds,note:f.note},"Request sent to the principal.")}>Send request</button>;
 }
 return <div className="tc-modal" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e=>{if(e.key==="Escape")close();}}>
  <div className="tc-box"><h3>{title}</h3>{body}<div className="tc-acts end"><button className="tc-btn ghost" onClick={close}>Cancel</button>{ok}</div></div>
 </div>;
}
function ClassPick({d,value,onChange}){
 return <label className="tc-field"><span>Class</span><select value={value} onChange={e=>onChange(e.target.value)}><option value="">Choose a class</option>
  {d.classes.map(c=><option key={c.id} value={c.id}>{cname(c)}</option>)}</select></label>;
}
function Dates({f,set,bad}){
 return <><div className="tc-two">
  <label className="tc-field"><span>First day</span><input type="date" value={f.startsOn} onChange={e=>set({startsOn:e.target.value})}/></label>
  <label className="tc-field"><span>Last day</span><input type="date" value={f.endsOn} min={f.startsOn} onChange={e=>set({endsOn:e.target.value})}/></label>
 </div>{bad&&<p className="tc-red">{bad}</p>}</>;
}

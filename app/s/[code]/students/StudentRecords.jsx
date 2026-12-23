"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import EmailLogin from "../../../ui/EmailLogin.jsx";
import {useRouter,useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {downloadStatement} from "../../../../lib/fee-download.js";
import {Icon} from "../../../ui/DashboardShell.jsx";
import "./students.css";
// Date-only values (birthdays, due dates) are read as text: new Date() shifts them a day west of UTC.
const dmy=v=>{const [y,m,d]=String(v||"").slice(0,10).split("-");return y&&m&&d?d+"/"+m+"/"+y:"";};

// Student Records: every pupil's school fees and the school checklist (uniform, card, exam papers...)
// on one page. The list shows who is complete; opening a pupil shows everything about them.
const CAT={uniform:["Uniform","#7c3aed"],card:["Student card","#0891b2"],materials:["Books and materials","#0d9488"],exam:["Exam papers","#c2410c"],fees:["Other payment","#15803d"],other:["Other","#64748b"]};
const LEVEL={all:"All levels",nursery:"Nursery",primary:"Primary",secondary:"Secondary",tvet:"TSS",private:"Private candidates",university:"University"};
const STATUS={done:["Done","ok"],missing:["Missing","miss"],waived:["Not needed","na"]};
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";

export default function StudentRecords({code}){
 const sp=useSearchParams(),router=useRouter();
 const studentId=sp.get("student")||"";
 const [client,setClient]=useState(null),[d,setD]=useState(null),[one,setOne]=useState(null),[err,setErr]=useState(""),[note,setNote]=useState(null),[busy,setBusy]=useState(false);
 useEffect(()=>{setClient(browserSupabase());},[]);
 const call=useCallback(async(body,query="")=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/student-records"+query,{method:body?"POST":"GET",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code]);
 const api=useCallback(async(path,body)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/"+path,{method:"POST",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code]);
 const load=useCallback(async()=>{
  try{const [all,me]=await Promise.all([call(),studentId?call(null,"?student="+encodeURIComponent(studentId)):Promise.resolve(null)]);setD(all);setOne(me);setErr("");}
  catch(e){setErr(e.message);}
 },[call,studentId]);
 useEffect(()=>{if(client)load();},[client,load]);
 const act=useCallback(async(body,ok)=>{setBusy(true);setNote(null);
  try{const j=await call(body);await load();if(ok)setNote({ok:true,text:typeof ok==="function"?ok(j.result):ok});return j;}
  catch(e){setNote({ok:false,text:e.message});return null;}finally{setBusy(false);}},[call,load]);
 const go=(id,what)=>{setNote(null);router.push("/s/"+code+"/students"+(id?"?student="+id+(what?"&do="+what:""):""),{scroll:true});};
 if(err&&!d)return <section className="ds-panel"><h3>Student records are not available</h3><p role="alert">{err}</p></section>;
 if(!d)return <section className="ds-panel"><p>Loading student records…</p></section>;
 return <div className="sr-wrap">
  {note&&<div className={"notice "+(note.ok?"info":"error")} role={note.ok?"status":"alert"}>{note.text}</div>}
  {studentId&&one?.student?<Portfolio code={code} d={one} s={one.student} act={act} api={api} reload={load} setNote={setNote} busy={busy} back={()=>go("")} say={t=>{router.push("/s/"+code+"/students");setTimeout(()=>setNote({ok:true,text:t}),50);}}/>:<List d={{...d,code}} open={go} act={act} call={call} busy={busy}/>}
 </div>;
}

function Progress({done,total}){
 const pct=total?Math.round(done*100/total):100;
 return <div className="sr-prog" title={done+" of "+total}><i style={{width:pct+"%",background:pct===100?"#16a34a":pct>=50?"#f59e0b":"#dc2626"}}/><span>{total?done+"/"+total:"No items"}</span></div>;
}

function List({d,open,act,call,busy}){
 const [gone,setGone]=useState(null),[q,setQ]=useState(""),[cls,setCls]=useState("all"),[show,setShow]=useState("all"),[setup,setSetup]=useState(!d.items.length&&d.can.manage);
 const list=d.students.filter(s=>(cls==="all"||s.classId===cls)&&(!q||(s.name+" "+s.code).toLowerCase().includes(q.toLowerCase()))
  &&(show==="all"||(show==="fees"&&s.fees&&s.fees.balance>0)||(show==="late"&&s.fees&&s.fees.overdue>0)||(show==="missing"&&s.done<s.total)||(show==="complete"&&s.done===s.total&&(!s.fees||s.fees.balance===0))));
 const complete=d.students.filter(s=>s.done===s.total&&(!s.fees||s.fees.balance===0)).length;
 const missing=d.students.filter(s=>s.done<s.total).length;
 const owing=d.students.filter(s=>s.fees&&s.fees.balance>0).length;
 const late=d.students.filter(s=>s.fees&&s.fees.overdue>0).length;
 return <>
  <header className="sr-head"><div><h2>Student Accounts</h2><p>Open any student to see their fees, record a payment, manage their login and parents, and message their parents{d.year?" ("+d.year.name+")":""}.</p></div>
   {d.can.manage&&<a className="button" href={"/s/"+d.code+"/admissions?tab=applications"}>+ Enrol a student</a>}
   {d.can.manage&&<button className="button secondary" onClick={()=>setSetup(x=>!x)}><Icon name="check" size={16}/> {setup?"Close checklist setup":"Set up the checklist"}</button>}
   {d.can.edit&&<button className="button secondary" onClick={()=>setGone(x=>x?null:{at:Date.now()})}>{gone?"Close removed students":"Removed students"}</button>}</header>
  {gone&&<Removed key={gone.at} call={call} act={act} busy={busy}/>}
  <div className="sr-stats">
   <button className={"sr-stat teal"+(show==="all"?" on":"")} onClick={()=>setShow("all")}><b>{d.students.length}</b><small>Students</small></button>
   <button className={"sr-stat green"+(show==="complete"?" on":"")} onClick={()=>setShow("complete")}><b>{complete}</b><small>Everything complete</small></button>
   <button className={"sr-stat orange"+(show==="missing"?" on":"")} onClick={()=>setShow("missing")}><b>{missing}</b><small>Missing checklist items</small></button>
   {d.can.finance&&<button className={"sr-stat red"+(show==="late"?" on":"")} onClick={()=>setShow("late")}><b>{late}</b><small>Fees past due</small></button>}
   {d.can.finance&&<button className={"sr-stat blue"+(show==="fees"?" on":"")} onClick={()=>setShow("fees")}><b>{owing}</b><small>Still owe fees</small></button>}
  </div>
  {setup&&<Setup d={d} act={act} busy={busy}/>}
  <section className="ds-panel">
   <div className="sr-filters"><input className="input" placeholder="Search name or student ID" aria-label="Search students" value={q} onChange={e=>setQ(e.target.value)}/>
    <select className="input" aria-label="Class" value={cls} onChange={e=>setCls(e.target.value)}><option value="all">All classes</option>{d.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <span className="muted">{list.length} shown</span></div>
   <table className="sr-table"><thead><tr><th>Student</th><th>Class</th><th>Checklist</th>{d.can.finance&&<th>Fees still owed</th>}<th/></tr></thead><tbody>
    {list.slice(0,400).map(s=><tr key={s.id} className="sr-rowlink" onClick={()=>open(s.id)}>
     <td><div className="sr-who">{s.photo?<img className="sr-thumb" src={s.photo} alt="" loading="lazy"/>:<span className="sr-thumb sr-thumb-empty">{s.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("")}</span>}<div><b>{s.name}</b>{s.feesFree&&<> <span className="sr-pay good">Studies free</span></>}<br/><small className="muted">{s.code}</small></div></div></td><td>{s.className}</td><td><Progress done={s.done} total={s.total}/></td>
     {d.can.finance&&<td>{s.fees.balance>0?<span className={s.fees.overdue>0?"sr-owe late":"sr-owe"}>{rwf(s.fees.balance)}{s.fees.overdue>0?" · past due":""}</span>:<span className="sr-paid">{s.feesFree?"Studies free":"Paid"}</span>}</td>}
     <td><div className="sr-acts" onClick={e=>e.stopPropagation()}><button className="button secondary small" onClick={()=>open(s.id)}>Open</button>
      {d.can.edit&&<><button className="button secondary small" onClick={()=>open(s.id,"edit")}>Edit</button><button className="button secondary small" onClick={()=>open(s.id,"remove")}>Delete</button></>}</div></td></tr>)}
   </tbody></table>
   {!list.length&&<p className="muted">No students match.</p>}
   {list.length>400&&<p className="muted">Showing the first 400. Search or choose a class to narrow the list.</p>}
  </section>
 </>;
}

function Setup({d,act,busy}){
 const blank={name:"",category:"uniform",price:"",levelBand:"all"};
 const [f,setF]=useState(blank),[bulk,setBulk]=useState(null);
 const counts=useMemo(()=>{const m={};for(const s of d.students)for(const id of s.missing)m[id]=(m[id]||0)+1;return m;},[d.students]);
 return <section className="ds-panel sr-setup">
  <h3>School checklist</h3>
  <p className="muted">List what every pupil must bring or buy. Each pupil's page then shows a tick box for each item.</p>
  <form className="sr-form" onSubmit={async e=>{e.preventDefault();if(await act({action:"item.add",...f},"Added \""+f.name+"\" to the checklist"))setF(blank);}}>
   <label>Item<input className="input" maxLength={120} placeholder="School uniform (2 sets)" value={f.name} onChange={e=>setF({...f,name:e.target.value})}/></label>
   <label>Type<select className="input" value={f.category} onChange={e=>setF({...f,category:e.target.value})}>{d.options.categories.map(c=><option key={c} value={c}>{CAT[c][0]}</option>)}</select></label>
   <label>For<select className="input" value={f.levelBand} onChange={e=>setF({...f,levelBand:e.target.value})}>{d.options.levels.map(l=><option key={l} value={l}>{LEVEL[l]||l}</option>)}</select></label>
   <label>Price if the school sells it (RWF)<input className="input" type="number" min={0} value={f.price} onChange={e=>setF({...f,price:e.target.value})}/></label>
   <button className="button" disabled={busy||f.name.trim().length<2}>Add item</button>
  </form>
  {!d.items.length?<p className="muted">No items yet. Common ones: school uniform, sports kit, student card, exam papers, reams of paper, exercise books, mattress (boarding).</p>:
  <table className="sr-table"><thead><tr><th>Item</th><th>Type</th><th>For</th><th>Price</th><th>Still missing</th><th/></tr></thead><tbody>
   {d.items.map(i=><tr key={i.id}><td><b>{i.name}</b></td><td><span className="sr-cat" style={{background:CAT[i.category][1]+"1f",color:CAT[i.category][1]}}>{CAT[i.category][0]}</span></td><td>{LEVEL[i.level_band]}</td>
    <td>{i.price_rwf!=null?rwf(i.price_rwf):"-"}</td><td>{counts[i.id]||0} pupils</td>
    <td className="sr-acts"><button className="button secondary small" onClick={()=>setBulk({item:i,classId:"",picked:{}})}>Tick for a class</button>
     <button className="button secondary small" disabled={busy} onClick={()=>act({action:"item.remove",itemId:i.id},"Removed \""+i.name+"\"")}>Remove</button></td></tr>)}
  </tbody></table>}
  {bulk&&<div className="sr-bulk">
   <div className="sr-filters"><b>{bulk.item.name}: tick the pupils who have it</b>
    <select className="input" aria-label="Class" value={bulk.classId} onChange={e=>setBulk({...bulk,classId:e.target.value,picked:{}})}><option value="">Choose a class</option>{d.classes.filter(c=>bulk.item.level_band==="all"||c.levelBand===bulk.item.level_band).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <button className="button secondary small" onClick={()=>setBulk(null)}>Close</button></div>
   {bulk.classId&&(()=>{const kids=d.students.filter(s=>s.classId===bulk.classId);const pickedIds=Object.keys(bulk.picked).filter(k=>bulk.picked[k]);
    return <><div className="sr-kids">{kids.map(s=>{const has=!s.missing.includes(bulk.item.id);return <label key={s.id} className={has?"has":""}><input type="checkbox" disabled={has} checked={has||!!bulk.picked[s.id]} onChange={e=>setBulk({...bulk,picked:{...bulk.picked,[s.id]:e.target.checked}})}/>{s.name}{has&&<small> (done)</small>}</label>;})}</div>
     <div className="sr-filters"><button className="button secondary small" onClick={()=>setBulk({...bulk,picked:Object.fromEntries(kids.filter(s=>s.missing.includes(bulk.item.id)).map(s=>[s.id,true]))})}>Select all missing</button>
      <button className="button" disabled={busy||!pickedIds.length} onClick={async()=>{if(await act({action:"mark",itemId:bulk.item.id,studentIds:pickedIds,status:"done"},r=>bulk.item.name+": ticked for "+r.count+" pupils"))setBulk({...bulk,picked:{}});}}>Save {pickedIds.length||""} ticks</button></div></>;})()}
  </div>}
 </section>;
}

// Sign-in details shown once after creating a login or a new password, ready to print and hand over.
export function Issued({school,code,who,username,password,onClose,kind="student"}){
 const url=(typeof window!=="undefined"?window.location.origin:"")+"/s/"+code+"/login";
 return <div className="sr-issued print-card">
  <h4>{school} · Sign-in card</h4>
  <p><b>{who}</b></p>
  <dl><dt>Sign in at</dt><dd>{url}</dd><dt>Username</dt><dd><kbd>{username}</kbd></dd>{password&&<><dt>First password</dt><dd><kbd>{password}</kbd></dd></>}</dl>
  <p className="micro">{password?"They choose their own password the first time they sign in. This password is shown only once.":"Their password did not change."}</p>
  <EmailLogin code={code} who={who} username={username} password={password} kind={kind}/>
  <div className="row no-print"><button className="button small" onClick={()=>window.print()}>Print card</button>
   <button className="button secondary small" onClick={()=>navigator.clipboard?.writeText("Sign in at: "+url+"\nUsername: "+username+(password?"\nFirst password: "+password:""))}>Copy</button>
   <button className="button secondary small" onClick={onClose}>Done</button></div>
 </div>;
}

function LoginCard({code,d,s,api,reload,setNote}){
 const [busy,setBusy]=useState(false),[issued,setIssued]=useState(null);
 const L=s.login||{};
 async function go(action){setBusy(true);setNote(null);
  try{const j=await api("student-login",{action,studentId:s.id});setIssued({username:j.studentId,password:j.temporaryPassword});await reload();}
  catch(e){setNote({ok:false,text:e.message});}finally{setBusy(false);}}
 return <section className="ds-panel sr-card login"><h3><Icon name="user"/> Student login</h3>
  <p className="muted">No phone or email needed. The student signs in with their Student ID and a password.</p>
  <div className="sr-money"><div><small>Username</small><b>{L.username||s.code}</b></div><div><small>Login</small><b className={L.hasLogin&&L.active?"pos":"neg"}>{L.hasLogin?(L.active?"Active":"Turned off"):"Not created"}</b></div></div>
  {issued&&<Issued school={d.school?.name||"School"} code={code} who={s.name} username={issued.username} password={issued.password} onClose={()=>setIssued(null)}/>}
  {d.can.logins&&!issued&&<div className="row">
   {!L.hasLogin&&<button className="button small" disabled={busy} onClick={()=>go("create")}>{busy?"Creating…":"Create login"}</button>}
   {L.hasLogin&&L.active&&<button className="button secondary small" disabled={busy} onClick={()=>{if(window.confirm("Give "+s.name+" a new first password? The old one stops working."))go("reset");}}>{busy?"Working…":"Forgot password? Make a new one"}</button>}
  </div>}
 </section>;
}

function Parents({code,d,s,act,busy}){
 const [form,setForm]=useState(null),[issued,setIssued]=useState(null),[ed,setEd]=useState(null);
 async function add(e){e.preventDefault();
  const j=await act({action:"parent.add",studentId:s.id,phone:form.phone,name:form.name,relationship:form.relationship||"parent"},r=>r.existing?r.name+" already had a login and is now linked to "+s.name+".":r.name+" can now sign in with their phone number.");
  if(j){setForm(null);setIssued({who:j.result.name,username:j.result.username,password:j.result.password});}}
 async function reset(g){if(!window.confirm("Give "+g.name+" a new first password? The old one stops working."))return;
  const j=await act({action:"parent.reset",studentId:s.id,userId:g.userId},"New password ready for "+g.name+".");
  if(j)setIssued({who:g.name,username:j.result.username,password:j.result.password});}
 return <section className="ds-panel sr-card fam"><h3><Icon name="users"/> Parents and guardians</h3>
  {s.guardians?.length?<ul className="sr-plain">{s.guardians.map(g=><li key={g.userId}><b>{g.name}</b>
   <small className="muted"> {g.relationship.replace("_"," ")}{g.username?" · signs in with "+g.username:g.email?" · "+g.email:""}{g.lastSignIn?"":" · has not signed in yet"}</small>
   {d.can.parents&&g.username&&<button className="button secondary small" disabled={busy} onClick={()=>reset(g)}>New password</button>}
   {d.can.parents&&g.username&&<button className="button secondary small" disabled={busy} onClick={()=>setEd({userId:g.userId,name:g.name,phone:g.username,was:g.username})}>Edit</button>}
   {d.can.parents&&<button className="button secondary small" disabled={busy} onClick={()=>{if(window.confirm("Remove "+g.name+" as a parent of "+s.name+"? They will no longer see this child."))act({action:"parent.unlink",userId:g.userId,studentId:s.id},g.name+" was removed from "+s.name+".");}}>Remove</button>}
   {ed?.userId===g.userId&&<EditParent ed={ed} setEd={setEd} act={act} busy={busy}/>}</li>)}</ul>
   :<p className="muted">No parent has a login yet.</p>}
  {s.phones?.filter(p=>!s.guardians?.some(g=>g.username===p.phone)).length>0&&<><small className="muted">Phone numbers without a login:</small>
   <ul className="sr-plain">{s.phones.filter(p=>!s.guardians?.some(g=>g.username===p.phone)).map(p=><li key={p.phone}><a href={"tel:"+p.phone}><b>{p.phone}</b></a><small className="muted"> {p.label}</small>
    {d.can.parents&&<button className="button secondary small" disabled={busy} onClick={()=>setForm({phone:p.phone,name:p.label==="Parent"?"":p.label,relationship:"parent"})}>Give login</button>}</li>)}</ul></>}
  {issued&&<Issued kind="parent" school={d.school?.name||"School"} code={code} who={issued.who} username={issued.username} password={issued.password} onClose={()=>setIssued(null)}/>}
  {d.can.parents&&!form&&!issued&&<div className="row"><button className="button small" onClick={()=>setForm({relationship:"parent"})}>+ Add parent (phone number)</button>
   <a className="button secondary small" href={"/s/"+code+"/admissions?tab=guardians"}>Invite by email</a></div>}
  {form&&<form className="sr-form" onSubmit={add}>
   <label>Parent's name<input className="input" required maxLength={60} value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></label>
   <label>Phone number (this is their username)<input className="input" required inputMode="tel" placeholder="0788123456" value={form.phone||""} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
   <label>Relationship<select className="input" value={form.relationship} onChange={e=>setForm({...form,relationship:e.target.value})}><option value="parent">Parent</option><option value="legal_guardian">Legal guardian</option></select></label>
   <p className="micro">Only add a parent the school has checked in person. If this phone already has a login, they keep it and can see this child too.</p>
   <div className="row"><button className="button small" disabled={busy}>{busy?"Adding…":"Add parent and make login"}</button><button type="button" className="button secondary small" onClick={()=>setForm(null)}>Cancel</button></div>
  </form>}
 </section>;
}

export function EditParent({ed,setEd,act,busy}){
 return <form className="sr-form" onSubmit={async e=>{e.preventDefault();if(await act({action:"parent.edit",userId:ed.userId,name:ed.name,phone:ed.phone},r=>r.name+" saved."+(r.signInChanged?" They now sign in with "+r.username+" and the same password.":"")))setEd(null);}}>
  <label>Parent's name<input className="input" required minLength={2} maxLength={60} value={ed.name} onChange={e=>setEd({...ed,name:e.target.value})}/></label>
  <label>Phone number (this is their username)<input className="input" required inputMode="tel" value={ed.phone} onChange={e=>setEd({...ed,phone:e.target.value})}/></label>
  {ed.phone!==ed.was&&<p className="micro">Tell the parent: from now on they sign in with the new number. The password stays the same.</p>}
  <div className="row"><button className="button small" disabled={busy}>{busy?"Saving…":"Save"}</button><button type="button" className="button secondary small" onClick={()=>setEd(null)}>Cancel</button></div></form>;
}

function Messages({d,s,act,busy}){
 const [text,setText]=useState("");
 const hasParents=!!s.guardians?.length;
 if(!d.can.message&&!s.messages?.length)return null;
 return <section className="ds-panel sr-card msg"><h3><Icon name="chat"/> Messages to parents</h3>
  {d.can.message&&(hasParents?<form className="sr-form" onSubmit={async e=>{e.preventDefault();if(await act({action:"message.send",studentId:s.id,text},r=>"Sent to "+r.parents+" parent"+(r.parents===1?"":"s")+"."))setText("");}}>
   <textarea className="input" required minLength={2} maxLength={2000} rows={3} placeholder={"e.g. Please send the exam fee of 5,000 RWF for "+s.name.split(" ")[0]+" by Friday."} value={text} onChange={e=>setText(e.target.value)}/>
   <div className="row"><button className="button small" disabled={busy||text.trim().length<2}>{busy?"Sending…":"Send to parents"}</button>
    <span className="micro">They see it on their dashboard and in their notifications.</span></div>
  </form>:<p className="muted">Add a parent with a login first, then you can message them here.</p>)}
  {s.messages===null&&<p className="micro">Messages are being switched on for this school.</p>}
  {s.messages?.length>0&&<ul className="sr-plain sr-msgs">{s.messages.map(m=><li key={m.id}><p style={{margin:0,whiteSpace:"pre-wrap"}}>{m.body}</p>
   <small className="muted">{new Date(m.at).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Kigali"})} · {m.reads?"Read by "+m.reads+" parent"+(m.reads===1?"":"s"):"Not read yet"}</small></li>)}</ul>}
 </section>;
}

export function RecordPayment({s,bills,start,api,reload,setNote,onDone,approveOwn=false}){
 const left=b=>Math.max(b.balance-(b.pending||0),1);
 const [bill,setBill]=useState(start);const x=bills.find(b=>b.id===bill)||bills[0];
 const [f,setF]=useState({amount:String(left(x)),method:"mtn_momo",reference:"",paidOn:new Date().toISOString().slice(0,10)}),[busy,setBusy]=useState(false);
 async function save(e){e.preventDefault();setBusy(true);setNote(null);
  try{const j=await api("fees",{action:"payment.report",invoiceId:x.id,amount:Number(f.amount),method:f.method,reference:f.reference,paidOn:f.paidOn});
   setNote({ok:true,text:"Payment of "+rwf(Number(f.amount))+" recorded for "+s.name+". "+(approveOwn?"Approve it to finish, then it counts as paid.":"Another person with approval rights confirms it, then it counts as paid.")});onDone({id:j.result?.id,amount:Number(f.amount),method:f.method});await reload();}
  catch(e2){setNote({ok:false,text:e2.message});}finally{setBusy(false);}}
 return <form className="sr-form sr-box" onSubmit={save}>
  <b>Record a payment from {s.name}</b>
  <label>Which bill<select className="input" value={x.id} onChange={e=>{const b=bills.find(y=>y.id===e.target.value);setBill(b.id);setF({...f,amount:String(left(b))});}}>
   {bills.map(b=><option key={b.id} value={b.id}>{b.description} — still owed {rwf(b.balance)}</option>)}</select></label>
  <label>Amount paid (RWF)<input className="input" required type="number" min="1" max={x.balance} step="1" value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
  <label>How<select className="input" value={f.method} onChange={e=>setF({...f,method:e.target.value})}><option value="mtn_momo">MTN MoMo</option><option value="airtel_money">Airtel Money</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="other">Other</option></select></label>
  <label>Reference (MoMo or bank number, or receipt book number)<input className="input" required minLength={4} maxLength={120} value={f.reference} onChange={e=>setF({...f,reference:e.target.value})}/></label>
  <label>Date paid<input className="input" type="date" required value={f.paidOn} onChange={e=>setF({...f,paidOn:e.target.value})}/></label>
  <div className="row"><button className="button small" disabled={busy}>{busy?"Saving…":"Record payment"}</button><button type="button" className="button secondary small" onClick={()=>onDone()}>Cancel</button></div>
 </form>;
}

// How the money was checked, in the words the school uses. Also used by Take payment.
export const EVIDENCE=[["cash_count","I counted the cash"],["provider_statement","I saw it on MoMo or Airtel"],["bank_statement","I saw it at the bank"],["other","Something else"]];

// Change a saved payment. Waiting for approval: it is simply edited. Already approved: the owner writes
// what was wrong, the old payment and receipt are cancelled, and a new payment and receipt replace them.
function ChangePayment({p,api,reload,setNote,onDone}){
 const fix=p.status==="posted";
 const [f,setF]=useState({amount:String(p.amount),method:p.method,reference:p.reference,paidOn:p.paidOn,evidence:p.method==="cash"?"cash_count":p.method==="bank_transfer"?"bank_statement":p.method==="other"?"other":"provider_statement",reason:""}),[busy,setBusy]=useState(false);
 const same=Number(f.amount)===p.amount&&f.method===p.method&&f.reference.trim()===p.reference&&f.paidOn===p.paidOn;
 async function save(e){e.preventDefault();setBusy(true);setNote(null);
  try{const j=await api("fees",{action:fix?"payment.correct":"payment.edit",paymentId:p.id,amount:Number(f.amount),method:f.method,reference:f.reference,paidOn:f.paidOn,...(fix?{evidence:f.evidence,reason:f.reason}:{})});
   await reload();setNote({ok:true,text:fix?"Payment corrected. New receipt "+j.result.receipt_number+" replaces "+(p.receipt||"the old one")+".":"Payment changed to "+rwf(Number(f.amount))+". It is still waiting for approval."});onDone();}
  catch(e2){setNote({ok:false,text:e2.message});}finally{setBusy(false);}}
 return <form className="sr-form sr-box" onSubmit={save}>
  <b>{fix?"Correct this approved payment":"Edit this payment"} · {p.bill}</b>
  {fix&&<p className="micro">The old payment and its receipt are cancelled and kept on record. A new payment and a new receipt replace them.</p>}
  <label>Amount paid (RWF)<input className="input" required autoFocus type="number" min="1" step="1" value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
  <label>How<select className="input" value={f.method} onChange={e=>setF({...f,method:e.target.value})}>{Object.entries(METHODS).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
  <label>Reference (MoMo or bank number, or receipt book number)<input className="input" required minLength={4} maxLength={120} value={f.reference} onChange={e=>setF({...f,reference:e.target.value})}/></label>
  <label>Date paid<input className="input" type="date" required value={f.paidOn} onChange={e=>setF({...f,paidOn:e.target.value})}/></label>
  {fix&&<><label>How did you check the money?<select className="input" value={f.evidence} onChange={e=>setF({...f,evidence:e.target.value})}>{EVIDENCE.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
   <label>What was wrong (at least 15 letters, kept on record)<input className="input" required minLength={15} maxLength={500} placeholder="Example: The amount was typed wrong" value={f.reason} onChange={e=>setF({...f,reason:e.target.value})}/></label></>}
  <div className="row"><button className="button small" disabled={busy||same||(fix&&f.reason.trim().length<15)}>{busy?"Saving…":fix?"Save the correction":"Save changes"}</button><button type="button" className="button secondary small" onClick={onDone}>Cancel</button></div>
 </form>;
}

// Change a bill nobody has paid yet: what it is for, the amount and the due date.
function EditBill({b,api,reload,setNote,onDone}){
 const [f,setF]=useState({description:b.description,amount:String(b.amount),dueOn:b.dueOn}),[busy,setBusy]=useState(false);
 const same=f.description.trim()===b.description&&Number(f.amount)===b.amount&&f.dueOn===b.dueOn;
 async function save(e){e.preventDefault();setBusy(true);setNote(null);
  try{await api("fees",{action:"invoice.edit",invoiceId:b.id,description:f.description,amount:Number(f.amount),dueOn:f.dueOn});
   await reload();setNote({ok:true,text:"Bill "+b.number+" changed: "+f.description.trim()+", "+rwf(Number(f.amount))+"."});onDone();}
  catch(e2){setNote({ok:false,text:e2.message});}finally{setBusy(false);}}
 return <form className="sr-form sr-box" onSubmit={save}>
  <b>Edit bill {b.number}</b>
  <label>What it is for<input className="input" required autoFocus minLength={3} maxLength={120} value={f.description} onChange={e=>setF({...f,description:e.target.value})}/></label>
  <label>Amount (RWF)<input className="input" required type="number" min="1" step="1" value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
  <label>Due date<input className="input" required type="date" value={f.dueOn} onChange={e=>setF({...f,dueOn:e.target.value})}/></label>
  <p className="micro">Only this student's bill changes. The parents are told about the change.</p>
  <div className="row"><button className="button small" disabled={busy||same}>{busy?"Saving…":"Save changes"}</button><button type="button" className="button secondary small" onClick={onDone}>Cancel</button></div>
 </form>;
}

// Shrinks a chosen or camera photo in the browser first, so even big phone pictures upload quickly.
export function shrink(file){return new Promise((ok,bad)=>{
 const url=URL.createObjectURL(file),img=new Image();
 img.onload=()=>{const k=Math.min(1,1400/Math.max(img.width,img.height));const c=document.createElement("canvas");
  c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  URL.revokeObjectURL(url);ok(c.toDataURL("image/jpeg",0.85));};
 img.onerror=()=>{URL.revokeObjectURL(url);bad(Error("This file is not a photo we can read. Choose a JPG or PNG."));};
 img.src=url;});}

function PhotoButtons({s,act,busy}){
 const [err,setErr]=useState("");
 async function pick(e){const f=e.target.files?.[0];e.target.value="";if(!f)return;setErr("");
  try{const image=await shrink(f);await act({action:"photo.set",studentId:s.id,image},"Photo saved for "+s.name+".");}catch(x){setErr(x.message);}}
 return <div className="sr-photo-btns">
  <label className={"button secondary small"+(busy?" disabled":"")}>{s.photo?"Change photo":"Add photo"}
   <input type="file" accept="image/*" hidden disabled={busy} onChange={pick}/></label>
  {s.photo&&<button className="button secondary small" disabled={busy} onClick={()=>{if(window.confirm("Remove "+s.name+"'s photo?"))act({action:"photo.remove",studentId:s.id},"Photo removed.");}}>Remove photo</button>}
  {err&&<small role="alert" className="sr-photo-err">{err}</small>}
 </div>;
}

const KINDS=[["tuition","School fees"],["boarding","Boarding"],["meals","Meals"],["transport","Transport"],["examination","Exams"],["registration","Registration"],["uniform","School uniform"],["books","Books and materials"],["other","Other"]];
const PAY_STATUS={posted:["Confirmed","good"],pending:["Waiting for approval","wait"],rejected:["Rejected","bad"],reversed:["Reversed","bad"]};
const METHODS={mtn_momo:"MTN MoMo",airtel_money:"Airtel Money",bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};

// Everything about one student's money in one card: bills, add a bill, record a payment,
// payment history, statement downloads and a reminder to the parents.
function FeesCard({code,d,s,f,act,api,reload,setNote,busy}){
 const [paying,setPaying]=useState(null),[adding,setAdding]=useState(false),[change,setChange]=useState(null),[dl,setDl]=useState("");
 const want=useSearchParams().get("do");
 useEffect(()=>{if(!f)return;const o=(f.invoices||[]).filter(x=>x.balance>0);
  if(want==="pay"&&d.can.record&&o.length)setPaying(o[0].id);else if((want==="bill"||want==="pay")&&d.can.bill)setAdding(true);},[want,!!f]);
 async function file(fmt){setDl(fmt);setNote(null);try{await downloadStatement(code,s.id,fmt);}catch(e){setNote({ok:false,text:e.message});}finally{setDl("");}}
 if(!f)return <section className="ds-panel sr-card fees"><h3><Icon name="wallet"/> School fees</h3><p className="muted">Fee amounts are shown to the owner and to staff with finance rights.</p></section>;
 const open=(f.invoices||[]).filter(x=>x.balance>0);
 const bill=change?.bill&&f.invoices.find(x=>x.id===change.bill&&x.canEdit),pay=change?.pay&&s.payments?.find(x=>x.id===change.pay&&(x.canEdit||x.canCorrect));
 return <section id="fees" className="ds-panel sr-card fees sr-wide"><h3><Icon name="wallet"/> School fees{f.paid>0&&f.balance>0&&<span className="sr-pay wait">Part paid · {rwf(f.balance)} left</span>}</h3>
  <div className="sr-money"><div><small>Billed</small><b>{rwf(f.billed)}</b></div><div><small>Paid</small><b className="pos">{rwf(f.paid)}</b></div><div><small>Still owed</small><b className={f.balance>0?"neg":"pos"}>{rwf(f.balance)}</b></div></div>
  {f.overdue>0&&<p className="sr-alert">{rwf(f.overdue)} is past the due date.</p>}
  <div className="sr-actions">
   {d.can.record&&open.length>0&&<button className="button small" onClick={()=>{setAdding(false);setPaying(open[0].id);}}>Record a payment</button>}
   {d.can.bill&&<button className="button small" onClick={()=>{setPaying(null);setAdding(true);}}>+ Add a bill</button>}
   <button className="button secondary small" disabled={!!dl} onClick={()=>file("pdf")}>{dl==="pdf"?"Making PDF…":"Statement (PDF)"}</button>
   <button className="button secondary small" disabled={!!dl} onClick={()=>file("xlsx")}>{dl==="xlsx"?"Making Excel…":"Statement (Excel)"}</button>
   {d.can.remind&&f.balance>0&&<button className="button secondary small" disabled={busy} onClick={()=>act({action:"fees.remind",studentId:s.id},"Reminder sent to the parents.")}>Remind parents</button>}
  </div>
  {d.can.record&&!open.length&&<p className="micro">Nothing is owed right now. To take money for something new (uniform, meals, boarding…), first press "+ Add a bill", then record the payment.</p>}
  {adding&&<AddBill s={s} d={d} act={act} busy={busy} onDone={()=>setAdding(false)}/>}
  {paying&&<RecordPayment key={paying} s={s} bills={open} start={paying} api={api} reload={reload} setNote={setNote} approveOwn={d.can.approveOwn} onDone={()=>setPaying(null)}/>}
  <h4 className="sr-sub">Bills</h4>
  {f.invoices?.length?<table className="sr-table"><thead><tr><th>Bill</th><th>Due</th><th>Amount</th><th>Still owed</th><th/></tr></thead><tbody>
   {f.invoices.map(x=><tr key={x.id}><td>{x.description}<br/><small className="muted">{x.number}{x.term?" · "+x.term:""}</small></td><td>{dmy(x.dueOn)}</td><td>{rwf(x.amount)}</td>
    <td>{x.balance===0?<span className="sr-paid">{x.waived>0?(x.paid>0?"Paid, rest cleared":"Cleared by the school"):"Paid"}</span>:<><span className={"sr-owe"+(x.late?" late":"")}>{rwf(x.balance)}</span>{x.paid>0&&<><br/><span className="sr-pay wait">Part paid</span> <small className="muted">{rwf(x.paid)} paid</small></>}</>}
     {x.pending>0&&<><br/><small className="sr-wait">{rwf(x.pending)} waiting for approval</small></>}</td>
    <td><div className="sr-acts">{x.balance>0&&d.can.record&&<button className="button secondary small" onClick={()=>{setAdding(false);setPaying(x.id);}}>Pay</button>}
     {x.canEdit&&<button className="button secondary small" onClick={()=>setChange({bill:x.id})}>Edit</button>}</div></td></tr>)}
  </tbody></table>:<p className="muted">No bills yet.{d.can.bill?" Press \"+ Add a bill\" to bill this student.":""}</p>}
  {bill&&<EditBill key={bill.id} b={bill} api={api} reload={reload} setNote={setNote} onDone={()=>setChange(null)}/>}
  <h4 className="sr-sub">Payments</h4>
  {s.payments?.length?<table className="sr-table"><thead><tr><th>Date</th><th>For</th><th>How</th><th>Amount</th><th>Status</th><th/></tr></thead><tbody>
   {s.payments.map(p=><tr key={p.id}><td>{dmy(p.paidOn)}</td><td>{p.bill}</td><td>{METHODS[p.method]||p.method}<br/><small className="muted">Ref {p.reference}</small></td><td>{rwf(p.amount)}</td>
    <td><span className={"sr-pay "+(PAY_STATUS[p.status]||["",""])[1]}>{(PAY_STATUS[p.status]||[p.status])[0]}</span>{p.receipt&&<><br/><small className="muted">Receipt {p.receipt}</small></>}
     {p.status==="pending"&&p.canApprove&&<><br/><a href={"/s/"+code+"/fees?tab=payments"}>Approve →</a></>}
     {p.status==="pending"&&p.mine&&!p.canApprove&&<><br/><small className="muted">Another person must approve it</small></>}</td>
    <td><div className="sr-acts">{p.receiptId&&<a className="button small" target="_blank" rel="noreferrer" href={"/s/"+code+"/fees?tab=receipts&receipt="+p.receiptId}>Print receipt</a>}
     {(p.canEdit||p.canCorrect)&&<button className="button secondary small" onClick={()=>setChange({pay:p.id})}>{p.canCorrect?"Correct":"Edit"}</button>}</div></td></tr>)}
  </tbody></table>:<p className="muted">No payments recorded yet.</p>}
  {pay&&<ChangePayment key={pay.id} p={pay} api={api} reload={reload} setNote={setNote} onDone={()=>setChange(null)}/>}
 </section>;
}

function AddBill({s,d,act,busy,onDone}){
 const has=(s.billable||[]).length>0;
 const [mode,setMode]=useState(has?"set":"new"),[feeId,setFeeId]=useState(s.billable?.[0]?.id||""),[f,setF]=useState({kind:"tuition",label:"",amount:"",dueOn:"",term:""});
 async function save(e){e.preventDefault();
  const body=mode==="set"?{action:"bill.add",studentId:s.id,feeId}:{action:"bill.add",studentId:s.id,kind:f.kind,label:f.label||KINDS.find(k=>k[0]===f.kind)[1],amount:Number(f.amount),dueOn:f.dueOn,term:f.term};
  if(await act(body,r=>"Bill "+r.invoice+" added: "+r.description+", "+rwf(r.amount)+"."+(r.parentsTold?" The parents were told.":"")))onDone();}
 return <form className="sr-form sr-box" onSubmit={save}>
  <b>Add a bill for {s.name}</b>
  <div className="sr-seg" role="group">
   <button type="button" className={mode==="set"?"on":""} disabled={!has} onClick={()=>setMode("set")}>A fee the school already set{has?" ("+s.billable.length+")":""}</button>
   {d.can.newFee&&<button type="button" className={mode==="new"?"on":""} onClick={()=>setMode("new")}>A new charge for this student</button>}
  </div>
  {mode==="set"?<label>Which fee<select className="input" value={feeId} onChange={e=>setFeeId(e.target.value)}>{(s.billable||[]).map(x=><option key={x.id} value={x.id}>{x.label}{x.term?" · "+x.term:""} — {rwf(x.amount)} (due {dmy(x.dueOn)})</option>)}</select></label>:<>
   <div className="sr-kinds">{KINDS.map(([k,l])=><button type="button" key={k} className={f.kind===k?"on":""} onClick={()=>setF({...f,kind:k,label:""})}>{l}</button>)}</div>
   <label>What it is for<input className="input" maxLength={70} placeholder={KINDS.find(k=>k[0]===f.kind)[1]} value={f.label} onChange={e=>setF({...f,label:e.target.value})}/></label>
   <label>Amount (RWF)<input className="input" required type="number" min="1" step="1" value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
   <label>Due date<input className="input" required type="date" value={f.dueOn} onChange={e=>setF({...f,dueOn:e.target.value})}/></label>
   <label>Term (optional)<input className="input" maxLength={50} placeholder="Term 1" value={f.term} onChange={e=>setF({...f,term:e.target.value})}/></label></>}
  <p className="micro">The parents see the new bill on their page and in their notifications.</p>
  <div className="row"><button className="button small" disabled={busy||(mode==="set"&&!feeId)}>{busy?"Adding…":"Add the bill"}</button><button type="button" className="button secondary small" onClick={onDone}>Cancel</button></div>
 </form>;
}

// Students taken off the lists. Bringing one back gives back their class, login and unpaid bills.
function Removed({call,act,busy}){
 const [rows,setRows]=useState(null),[err,setErr]=useState("");
 const load=useCallback(()=>call(null,"?removed=1").then(j=>setRows(j.removed)).catch(e=>setErr(e.message)),[call]);
 useEffect(()=>{load();},[load]);
 return <section className="ds-panel"><h3>Removed students</h3>
  {err?<p role="alert">{err}</p>:!rows?<p>Loading…</p>:!rows.length?<p className="muted">No student has been removed.</p>:
  <table className="sr-table"><thead><tr><th>Student</th><th>Why</th><th>When</th><th/></tr></thead><tbody>{rows.map(s=><tr key={s.id}><td><b>{s.name}</b><br/><small className="muted">{s.code}</small></td><td>{s.reason||"Not written"}</td><td>{dmy(s.at)}</td>
   <td><button className="button secondary small" disabled={busy} onClick={async()=>{if(await act({action:"student.restore",studentId:s.id},r=>s.name+" is back."+(r.has_class?"":" Press Edit on the student to choose a class.")))load();}}>Bring back</button></td></tr>)}</tbody></table>}
 </section>;
}

function EditStudent({d,s,act,busy,onDone}){
 const [f,setF]=useState({first:s.first||"",last:s.last||"",dateOfBirth:s.dateOfBirth||"",classId:s.classId||""});
 async function save(e){e.preventDefault();
  if(await act({action:"student.edit",studentId:s.id,...f},r=>f.first+" "+f.last+" saved."+(r.moved?" The class was changed."+(r.bills_cancelled?" "+r.bills_cancelled+" unpaid bills of the old class were cancelled.":"")+(r.bills_added?" "+r.bills_added+" bills of the new class were added.":""):"")))onDone();}
 return <section className="ds-panel"><h3>Edit student</h3><form className="sr-form" onSubmit={save}>
  <label>First name<input className="input" required maxLength={90} value={f.first} onChange={e=>setF({...f,first:e.target.value})}/></label>
  <label>Last name<input className="input" required maxLength={90} value={f.last} onChange={e=>setF({...f,last:e.target.value})}/></label>
  <label>Date of birth<input className="input" type="date" value={f.dateOfBirth} onChange={e=>setF({...f,dateOfBirth:e.target.value})}/></label>
  <label>Class<select className="input" value={f.classId} onChange={e=>setF({...f,classId:e.target.value})}>{!s.classId&&<option value="">No class yet</option>}{d.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  <div className="row"><button className="button small" disabled={busy}>{busy?"Saving…":"Save"}</button><button type="button" className="button secondary small" onClick={onDone}>Cancel</button></div></form></section>;
}

function RemoveStudent({d,s,act,busy,onDone,onGone}){
 const [f,setF]=useState({reason:"",cancelBills:!!d.can.cancelBills&&s.fees?.balance>0});
 async function save(e){e.preventDefault();
  const j=await act({action:"student.remove",studentId:s.id,...f});
  if(j)onGone(s.name+" was removed from the lists."+(j.result.bills_cancelled?" "+j.result.bills_cancelled+" unpaid bills were cancelled.":"")+(j.result.bills_still_owed?" "+j.result.bills_still_owed+" bills are still owed.":"")+" You can bring them back under Removed students.");}
 return <section className="ds-panel"><h3>Delete {s.name}?</h3>
  <p className="muted">The student leaves all lists and can no longer sign in. Marks, reports, payments and receipts are kept, and you can bring the student back at any time.</p>
  <form className="sr-form" onSubmit={save}>
   <label>Why? (at least 8 letters)<input className="input" required autoFocus minLength={8} maxLength={400} placeholder="Example: moved to another school" value={f.reason} onChange={e=>setF({...f,reason:e.target.value})}/></label>
   {d.can.cancelBills&&s.fees?.balance>0&&<label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={f.cancelBills} onChange={e=>setF({...f,cancelBills:e.target.checked})}/> Also cancel the bills nobody has paid on</label>}
   <div className="row"><button className="button small danger" disabled={busy||f.reason.trim().length<8}>{busy?"Working…":"Yes, delete"}</button><button type="button" className="button secondary small" onClick={onDone}>No, keep</button></div></form></section>;
}

// A child the school lets study free: automatic and whole-class bills skip them, and what they owe can be cleared.
function FreeStudent({s,act,busy,onDone}){
 const [f,setF]=useState({reason:"",clear:s.fees?.balance>0});
 async function save(e){e.preventDefault();
  if(await act({action:"student.free",studentId:s.id,free:true,...f},r=>s.name+" now studies free."+(r.waived_rwf?" "+rwf(r.waived_rwf)+" they owed was cleared.":"")+(r.waiting?" "+r.waiting+" bills have a payment waiting for approval, so they stay.":"")))onDone();}
 return <section className="ds-panel"><h3>Let {s.name} study free</h3>
  <p className="muted">Automatic fees and whole-class bills will skip this student. If the family can pay a part, press Edit on the bill instead and write the smaller amount.</p>
  <form className="sr-form" onSubmit={save}>
   <label>Why? (at least 8 letters, kept on record)<input className="input" required autoFocus minLength={8} maxLength={400} placeholder="Example: helped by the school" value={f.reason} onChange={e=>setF({...f,reason:e.target.value})}/></label>
   {s.fees?.balance>0&&<label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={f.clear} onChange={e=>setF({...f,clear:e.target.checked})}/> Also clear the {rwf(s.fees.balance)} still owed now</label>}
   <div className="row"><button className="button small" disabled={busy||f.reason.trim().length<8}>{busy?"Saving…":"Yes, studies free"}</button><button type="button" className="button secondary small" onClick={onDone}>Cancel</button></div></form></section>;
}

function Portfolio({code,d,s,act,api,reload,setNote,busy,back,say}){
 const want=useSearchParams().get("do"),[panel,setPanel]=useState(null);
 useEffect(()=>{if((want==="edit"||want==="remove")&&d.can.edit)setPanel(want);else if(want==="free"&&d.can.free)setPanel(want);},[want,s.id]);
 const items=new Map(d.items.map(i=>[i.id,i]));
 const pct=s.total?Math.round(s.done*100/s.total):100;
 const f=s.fees;
 const allGood=s.done===s.total&&(!f||f.balance===0);
 return <>
  <button className="sr-back" onClick={back}><Icon name="down" size={16}/> All students</button>
  <section className={"sr-hero "+(allGood?"good":"todo")}>
   {s.photo?<img className="sr-avatar sr-photo" src={s.photo} alt={"Photo of "+s.name}/>:<span className="sr-avatar">{s.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("")}</span>}
   <div><h2>{s.name}</h2><p>{s.code} · {s.className}{s.dateOfBirth?" · Born "+dmy(s.dateOfBirth):""}</p>
    {d.can.photo&&<PhotoButtons s={s} act={act} busy={busy}/>}
    {(d.can.edit||d.can.free)&&<div className="sr-photo-btns">
     {d.can.edit&&<button className="button small" onClick={()=>setPanel("edit")}>Edit student</button>}
     {d.can.free&&(s.feesFree?<button className="button small" disabled={busy} onClick={()=>{if(window.confirm(s.name+" will be billed again like other students. Continue?"))act({action:"student.free",studentId:s.id,free:false},r=>s.name+" pays fees again."+(r.issued_count?" "+r.issued_count+" automatic bills were added.":""));}}>Stop studying free</button>
      :<button className="button small" onClick={()=>setPanel("free")}>Studies free</button>)}
     {d.can.edit&&<button className="button small" onClick={()=>setPanel("remove")}>Delete</button>}</div>}</div>
   <div className="sr-verdict">{allGood?<><Icon name="check"/> Everything is complete</>:<><Icon name="alert"/> {[s.done<s.total?(s.total-s.done)+" checklist item"+(s.total-s.done===1?"":"s")+" missing":null,f&&f.balance>0?(f.paid>0?"Part paid, "+rwf(f.balance)+" left":rwf(f.balance)+" fees owed"):null].filter(Boolean).join(" · ")}</>}</div>
  </section>
  {s.feesFree&&<div className="notice info">This student studies free{s.feesFreeReason?": "+s.feesFreeReason:"."}</div>}
  {panel==="edit"&&<EditStudent key={s.id} d={d} s={s} act={act} busy={busy} onDone={()=>setPanel(null)}/>}
  {panel==="free"&&<FreeStudent s={s} act={act} busy={busy} onDone={()=>setPanel(null)}/>}
  {panel==="remove"&&<RemoveStudent d={d} s={s} act={act} busy={busy} onDone={()=>setPanel(null)} onGone={say}/>}
  <div className="sr-grid">
   <FeesCard code={code} d={d} s={s} f={f} act={act} api={api} reload={reload} setNote={setNote} busy={busy}/>
   <section className="ds-panel sr-card check"><h3><Icon name="check"/> School checklist <span className="sr-pct">{pct}%</span></h3>
    {!s.checklist.length?<p className="muted">The school has no checklist items for this level yet.{d.can.manage?" Use \"Set up the checklist\" on the list of students.":""}</p>:
    <ul className="sr-checks">{s.checklist.map(c=>{const it=items.get(c.itemId);if(!it)return null;return <li key={c.itemId} className={STATUS[c.status][1]}>
     <div><b>{it.name}</b><small style={{color:CAT[it.category][1]}}>{CAT[it.category][0]}{it.price_rwf!=null?" · "+rwf(it.price_rwf):""}</small>{c.updatedAt&&c.status!=="missing"&&<small className="muted">Updated {new Date(c.updatedAt).toLocaleDateString("en-GB")}</small>}</div>
     {d.can.mark?<div className="sr-seg" role="group" aria-label={it.name}>{Object.entries(STATUS).map(([k,[l]])=><button key={k} className={c.status===k?"on "+STATUS[k][1]:""} disabled={busy||c.status===k} onClick={()=>act({action:"mark",itemId:c.itemId,studentId:s.id,status:k},it.name+": "+l.toLowerCase())}>{l}</button>)}</div>
      :<span className={"sr-badge "+STATUS[c.status][1]}>{STATUS[c.status][0]}</span>}
    </li>;})}</ul>}
   </section>
   <Parents code={code} d={d} s={s} act={act} busy={busy}/>
   <Messages d={d} s={s} act={act} busy={busy}/>
   <LoginCard code={code} d={d} s={s} api={api} reload={reload} setNote={setNote}/>
  </div>
 </>;
}

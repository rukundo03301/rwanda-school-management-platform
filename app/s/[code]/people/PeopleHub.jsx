"use client";
import {useCallback,useEffect,useState} from "react";
import {useSearchParams,useRouter} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {printCards} from "../../../../lib/id-card.mjs";
import {Icon} from "../../../ui/DashboardShell.jsx";
import {EditParent,Issued} from "../students/StudentRecords.jsx";
import "../students/students.css";

// People: one place for everyone at the school. Each tab says who may add that kind of person
// and has its own + Add button. The servers check the same rules again.
const TABS=["staff","students","parents"];
const ROLE={school_owner:"School Owner",school_admin:"Principal",teacher:"Teacher",staff:"School Staff"};
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const since=t=>t?new Date(t).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"Never";

export default function PeopleHub({code}){
 const sp=useSearchParams(),router=useRouter();
 const tab=TABS.includes(sp.get("tab"))?sp.get("tab"):"staff";
 const [client,setClient]=useState(null),[admin,setAdmin]=useState(null),[students,setStudents]=useState(null),[parents,setParents]=useState(null);
 const [err,setErr]=useState({}),[q,setQ]=useState("");
 useEffect(()=>{setClient(browserSupabase());},[]);
 const call=useCallback(async(path,body)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/"+path,{method:body?"POST":"GET",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code]);
 const load=useCallback(async()=>{
  const e={};
  await Promise.all([
   call("admin").then(setAdmin).catch(x=>{e.staff=x.message;}),
   call("student-records").then(setStudents).catch(x=>{e.students=x.message;}),
   call("student-records?parents=1").then(setParents).catch(x=>{e.parents=x.message;})]);
  setErr(e);
 },[call]);
 useEffect(()=>{if(client)load();},[client,load]);
 const go=t=>{setQ("");router.replace("/s/"+code+"/people?tab="+t,{scroll:false});};

 // One row per person: someone can be both owner and teacher.
 const staff=[];
 if(admin?.team){const by=new Map();for(const m of admin.team){if(!m.active)continue;
  if(!by.has(m.auth_user_id)){by.set(m.auth_user_id,{...m,roles:[]});staff.push(by.get(m.auth_user_id));}
  by.get(m.auth_user_id).roles.push(m.role);}}
 const actor=admin?.actor;
 const canStaff=!!actor&&(actor.isOwner||(actor.permissions||[]).includes("people.invite"));
 const canEnrol=!!actor&&(actor.isOwner||(actor.admissionsPermissions||[]).includes("admissions.manage"));
 const canParent=!!students?.can?.parents;
 const counts={staff:admin?staff.length:"…",students:students?.students?students.students.length:"…",parents:parents?parents.parents.length:"…"};
 const match=t=>!q||t.toLowerCase().includes(q.toLowerCase());

 return <div className="sr-wrap">
  <header className="sr-head"><div><h2>People</h2><p>Everyone at {admin?.school?.name||"the school"}: staff, students and parents. Choose a group, then add or open a person.</p></div></header>
  <div className="sr-stats" role="tablist">
   {[["staff","teal","Staff"],["students","blue","Students"],["parents","green","Parents"]].map(([k,c,l])=>
    <button key={k} role="tab" aria-selected={tab===k} className={"sr-stat "+c+(tab===k?" on":"")} onClick={()=>go(k)}><b>{counts[k]}</b><small>{l}</small></button>)}
  </div>
  {tab==="staff"&&<Staff code={code} list={staff.filter(m=>match(m.name+" "+m.email+" "+m.customRole))} err={err.staff} can={canStaff} q={q} setQ={setQ} call={call} school={admin?.school}/>}
  {tab==="students"&&<Students code={code} d={students} err={err.students} can={canEnrol} q={q} setQ={setQ} match={match}/>}
  {tab==="parents"&&<Parents code={code} d={parents} students={students?.students||[]} school={admin?.school?.name||students?.school?.name} err={err.parents} can={canParent} q={q} setQ={setQ} match={match} call={call} reload={load}/>}
 </div>;
}

function Who({children}){return <p className="people-who"><Icon name="lock" size={14}/> {children}</p>;}
function Search({q,setQ,label,n}){return <div className="sr-filters"><input className="input" placeholder={label} aria-label={label} value={q} onChange={e=>setQ(e.target.value)}/><span className="muted">{n} shown</span></div>;}

function Staff({code,list,err,can,q,setQ,call,school}){
 const [note,setNote]=useState("");
 // The window opens with the click (browsers block it later), then the cards are fetched into it.
 async function cards(id){
  setNote("");const win=window.open("","_blank");
  if(!win){setNote("Allow pop-ups to print the cards.");return;}
  win.document.write("<p style='font-family:Arial'>Preparing the cards…</p>");
  try{const j=await call("scan?list=staffcards"),rows=id?j.rows.filter(r=>r.id===id):j.rows;
   if(!rows.length)throw Error("There is no ID card for this person.");
   win.document.open();printCards({school,code,students:rows,win,staff:true});}
  catch(e){win.close();setNote(e.message);}
 }
 const works=m=>m.roles.some(r=>["school_admin","teacher","staff"].includes(r));
 return <section className="ds-panel">
  <div className="people-bar"><h3>Staff</h3>{list.some(works)&&<button type="button" className="button secondary" onClick={()=>cards()}>Print all staff ID cards</button>}{can&&<a className="button" href={"/s/"+code+"/admin?tab=team&add=1"}>+ Add staff member</a>}</div>
  <Who>Added by the school owner, and by a principal the owner allowed to add people.</Who>
  {note&&<div className="notice error" role="alert">{note}</div>}
  {err?<p role="alert">{err}</p>:<>
   <Search q={q} setQ={setQ} label="Search name, login or position" n={list.length}/>
   <table className="sr-table"><thead><tr><th>Name</th><th>Position</th><th>Signs in with</th><th/></tr></thead><tbody>
    {list.map(m=><tr key={m.auth_user_id}><td><b>{m.name||m.email||"Staff member"}</b></td>
     <td>{m.customRole||m.roles.map(r=>ROLE[r]||r).join(" + ")}{m.customRole&&<><br/><small className="muted">{m.roles.map(r=>ROLE[r]||r).join(" + ")}</small></>}</td>
     <td>{m.username?<>Username <b>{m.username}</b></>:m.schoolIssued?<span className="sr-wait">No username yet. Press Edit, then "New username".</span>:m.email}</td>
     <td><div className="sr-acts">{works(m)&&<button type="button" className="button secondary small" onClick={()=>cards(m.auth_user_id)}>ID card</button>}<a className="button secondary small" href={"/s/"+code+"/admin?tab=team&person="+m.auth_user_id}>Edit</a>
      {!m.roles.includes("school_owner")&&<a className="button secondary small" href={"/s/"+code+"/admin?tab=team&person="+m.auth_user_id+"&do=remove"}>Delete</a>}</div></td></tr>)}
   </tbody></table>
   {!list.length&&<p className="muted">No staff match.</p>}</>}
 </section>;
}

function Students({code,d,err,can,q,setQ,match}){
 const list=(d?.students||[]).filter(s=>match(s.name+" "+s.code+" "+s.className));
 return <section className="ds-panel">
  <div className="people-bar"><h3>Students</h3>{can&&<a className="button" href={"/s/"+code+"/admissions?tab=applications"}>+ Enrol a student</a>}</div>
  <Who>Enrolled by the school owner, and by staff the owner gave admissions rights.</Who>
  {err?<p role="alert">{err}</p>:!d?<p>Loading students…</p>:<>
   <Search q={q} setQ={setQ} label="Search name, student ID or class" n={list.length}/>
   <table className="sr-table"><thead><tr><th>Student</th><th>Class</th>{d.can.finance&&<th>Fees still owed</th>}<th/></tr></thead><tbody>
    {list.slice(0,400).map(s=><tr key={s.id}><td><b>{s.name}</b><br/><small className="muted">{s.code}</small></td><td>{s.className}</td>
     {d.can.finance&&<td>{s.fees.balance>0?<span className="sr-owe">{rwf(s.fees.balance)}</span>:<span className="sr-paid">Paid</span>}</td>}
     <td><a className="button secondary small" href={"/s/"+code+"/students?student="+s.id}>Open account</a>
      {d.can.edit&&<>{" "}<a className="button secondary small" href={"/s/"+code+"/students?student="+s.id+"&do=edit"}>Edit</a>{" "}<a className="button secondary small" href={"/s/"+code+"/students?student="+s.id+"&do=remove"}>Delete</a></>}</td></tr>)}
   </tbody></table>
   {!list.length&&<p className="muted">No students match.</p>}
   {list.length>400&&<p className="muted">Showing the first 400. Search to narrow the list.</p>}</>}
 </section>;
}

function Parents({code,d,students,school,err,can,q,setQ,match,call,reload}){
 const [form,setForm]=useState(null),[busy,setBusy]=useState(false),[note,setNote]=useState(null),[issued,setIssued]=useState(null),[ed,setEd]=useState(null);
 async function act(body,ok){setBusy(true);setNote(null);try{const j=await call("student-records",body);await reload();setNote({ok:true,text:ok(j.result)});return j;}catch(x){setNote({ok:false,text:x.message});return null;}finally{setBusy(false);}}
 const list=(d?.parents||[]).filter(p=>match(p.name+" "+p.username+" "+p.email+" "+p.children.map(c=>c.name+" "+c.code).join(" ")));
 const phones=(d?.phonesOnly||[]).filter(p=>match(p.phone+" "+p.label+" "+p.children.map(c=>c.name).join(" ")));
 const pick=students.filter(s=>form?.find&&(s.name+" "+s.code).toLowerCase().includes(form.find.toLowerCase())).slice(0,8);
 async function add(e){e.preventDefault();setBusy(true);setNote(null);
  try{const j=await call("student-records",{action:"parent.add",studentId:form.student.id,phone:form.phone,name:form.name,relationship:form.relationship||"parent"});
   const r=j.result;setNote({ok:true,text:r.existing?r.name+" already had a login and is now linked to "+form.student.name+".":r.name+" can now sign in with their phone number."});
   if(r.password)setIssued({who:r.name,username:r.username,password:r.password});setForm(null);await reload();}
  catch(x){setNote({ok:false,text:x.message});}finally{setBusy(false);}}
 return <section className="ds-panel">
  <div className="people-bar"><h3>Parents and guardians</h3>{can&&!form&&<button className="button" onClick={()=>{setIssued(null);setForm({relationship:"parent",find:""});}}>+ Add parent</button>}</div>
  <Who>Added by the school owner and principals with a phone number, or invited by email by staff with admissions rights. Only add a parent the school has checked in person.</Who>
  {note&&<div className={"notice "+(note.ok?"info":"error")} role={note.ok?"status":"alert"}>{note.text}</div>}
  {issued&&<Issued kind="parent" school={school||"School"} code={code} who={issued.who} username={issued.username} password={issued.password} onClose={()=>setIssued(null)}/>}
  {form&&<form className="sr-form people-form" onSubmit={add}>
   {!form.student?<label>Whose parent? Search the student<input className="input" autoFocus placeholder="Student name or ID" value={form.find} onChange={e=>setForm({...form,find:e.target.value})}/>
    {pick.length>0&&<ul className="people-pick">{pick.map(s=><li key={s.id}><button type="button" onClick={()=>setForm({...form,student:s})}><b>{s.name}</b> <small className="muted">{s.code} · {s.className}</small></button></li>)}</ul>}</label>
   :<p>Parent of <b>{form.student.name}</b> <small className="muted">{form.student.code}</small> <button type="button" className="button secondary small" onClick={()=>setForm({...form,student:null})}>Change</button></p>}
   <label>Parent's name<input className="input" required maxLength={60} value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></label>
   <label>Phone number (this is their username)<input className="input" required inputMode="tel" placeholder="0788123456" value={form.phone||""} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
   <label>Relationship<select className="input" value={form.relationship} onChange={e=>setForm({...form,relationship:e.target.value})}><option value="parent">Parent</option><option value="legal_guardian">Legal guardian</option></select></label>
   <div className="row"><button className="button small" disabled={busy||!form.student}>{busy?"Adding…":"Add parent and make login"}</button><button type="button" className="button secondary small" onClick={()=>setForm(null)}>Cancel</button>
    <a className="button secondary small" href={"/s/"+code+"/admissions?tab=guardians"}>Invite by email instead</a></div>
  </form>}
  {err?<p role="alert">{err}</p>:!d?<p>Loading parents…</p>:<>
   <Search q={q} setQ={setQ} label="Search parent, phone or child" n={list.length}/>
   <table className="sr-table"><thead><tr><th>Parent</th><th>Signs in with</th><th>Children</th><th>Last sign-in</th>{can&&<th/>}</tr></thead><tbody>
    {list.map(p=><tr key={p.userId}><td><b>{p.name}</b><br/><small className="muted">{p.relationship.replace("_"," ")}</small></td>
     <td>{p.username?<>Phone <b>{p.username}</b></>:p.email}</td>
     <td>{p.children.map(c=><a key={c.id} className="people-kid" href={"/s/"+code+"/students?student="+c.id}>{c.name}</a>)}</td>
     <td>{since(p.lastSignIn)}</td>
     {can&&<td>{p.username&&(ed?.userId===p.userId?<EditParent ed={ed} setEd={setEd} act={act} busy={busy}/>:<button className="button secondary small" onClick={()=>setEd({userId:p.userId,name:p.name,phone:p.username,was:p.username})}>Edit</button>)}
      {p.children.map(c=><button key={c.id} className="button secondary small" disabled={busy} onClick={()=>{if(window.confirm("Remove "+p.name+" as a parent of "+c.name+"? They will no longer see this child."))act({action:"parent.unlink",userId:p.userId,studentId:c.id},()=>p.name+" was removed from "+c.name+".");}}>Remove{p.children.length>1?" from "+c.name:""}</button>)}</td>}</tr>)}
   </tbody></table>
   {!list.length&&<p className="muted">No parents with a login match.</p>}
   {phones.length>0&&<><h4 className="people-sub">Phone numbers without a login ({phones.length})</h4>
    <p className="micro">The school has these numbers from registration. Open the child's account and press "Give login".</p>
    <table className="sr-table"><thead><tr><th>Phone</th><th>Children</th></tr></thead><tbody>
     {phones.slice(0,300).map(p=><tr key={p.phone}><td><a href={"tel:"+p.phone}><b>{p.phone}</b></a><br/><small className="muted">{p.label}</small></td>
      <td>{p.children.map(c=><a key={c.id} className="people-kid" href={"/s/"+code+"/students?student="+c.id}>{c.name}</a>)}</td></tr>)}
    </tbody></table></>}</>}
 </section>;
}

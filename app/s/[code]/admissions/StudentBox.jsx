"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Issued,shrink} from "../students/StudentRecords.jsx";
import {printCards} from "../../../../lib/id-card.mjs";
import StudentQr from "../../../ui/StudentQr.jsx";

// Official registration box for one student: Student ID, passport photo and the student's login.
// With autoLogin the login is created as soon as the box opens (right after admission).
export default function StudentBox({code,client,studentId,admittedNow,autoLogin,schoolInfo,placement,onChanged}){
 const [s,setS]=useState(null),[can,setCan]=useState({}),[school,setSchool]=useState("School");
 const [issued,setIssued]=useState(null),[busy,setBusy]=useState(""),[err,setErr]=useState(""),[note,setNote]=useState("");
 const tried=useRef(false);
 const call=useCallback(async(path,body)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/"+path,{method:body?"POST":"GET",cache:"no-store",
   headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code]);
 const load=useCallback(async()=>{
  const j=await call("student-records?student="+studentId);
  setS(j.student);setCan(j.can||{});setSchool(j.school?.name||"School");return j;
 },[call,studentId]);
 async function login(action){
  setBusy(action);setErr("");setNote("");
  try{const j=await call("student-login",{action,studentId});setIssued({username:j.studentId,password:j.temporaryPassword});await load();onChanged?.();}
  catch(e){setErr(e.message);}finally{setBusy("");}
 }
 useEffect(()=>{load().then(j=>{
  if(autoLogin&&!tried.current&&j.can?.logins&&!j.student?.login?.hasLogin){tried.current=true;login("create");}
 }).catch(e=>setErr(e.message));},[load]);// eslint-disable-line react-hooks/exhaustive-deps
 async function photo(e){
  const f=e.target.files?.[0];e.target.value="";if(!f)return;
  setBusy("photo");setErr("");setNote("");
  try{const image=await shrink(f);await call("student-records",{action:"photo.set",studentId,image});await load();onChanged?.();setNote("Photo saved.");}
  catch(x){setErr(x.message);}finally{setBusy("");}
 }
 if(!s)return <div className="sb">{err?<div className="notice error" role="alert">{err}</div>:<p className="muted">Loading the student…</p>}</div>;
 const L=s.login||{};
 return <div className="sb">
  {admittedNow&&<div className="sb-done">✓ Registered. {s.name} is now a student of {school}.</div>}
  <div className="sb-top">
   <div className="sb-photo">
    {s.photo?<img src={s.photo} alt={"Photo of "+s.name}/>:<span>{s.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("")}</span>}
    {can.photo&&<label className={"button secondary small"+(busy?" disabled":"")}>{busy==="photo"?"Saving…":s.photo?"Change photo":"Add passport photo"}
     <input type="file" accept="image/*" capture="user" hidden disabled={!!busy} onChange={photo}/></label>}
   </div>
   <div className="sb-id">
    <small>Student ID</small><b>{s.code}</b>
    <small>Name</small><strong>{s.name}</strong>
    {placement?.level&&<><small>Level</small><strong>{placement.level}</strong></>}
    {placement?.option&&<><small>Option</small><strong>{placement.option}</strong></>}
    <small>Class</small><strong>{s.className||"Not placed yet"}</strong>
    {s.dateOfBirth&&<><small>Born</small><strong>{new Date(s.dateOfBirth+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})}</strong></>}
   </div>
  </div>
  {s.qr&&<section className="sb-login sb-qr"><StudentQr schoolCode={code} token={s.qr}/>
   <div><h4>QR code</h4><p className="muted">Made automatically for {s.name}. It is on the ID card and on the report card. Teachers, principals and discipline staff scan it for attendance, meals and school fees.</p></div></section>}
  <section className="sb-login">
   <h4>Student login</h4>
   <p className="muted">Given automatically when the child is admitted. Username = Student ID; the first password is shown once below (print or email it). The student chooses a new password the first time they sign in.</p>
   <div className="sb-row"><span>Username <kbd>{L.username||s.code}</kbd></span><span>Login <b className={L.hasLogin&&L.active?"sb-ok":"sb-no"}>{L.hasLogin?(L.active?"Active":"Turned off"):busy==="create"?"Creating…":"Not created"}</b></span></div>
   {issued&&<Issued school={school} code={code} who={s.name} username={issued.username} password={issued.password} onClose={()=>setIssued(null)}/>}
   {can.logins&&!issued&&<div className="sb-row">
    {!L.hasLogin&&<button className="button small" disabled={!!busy} onClick={()=>login("create")}>{busy==="create"?"Creating…":"Create login"}</button>}
    {L.hasLogin&&L.active&&<button className="button secondary small" disabled={!!busy} onClick={()=>{if(window.confirm("Give "+s.name+" a new first password? The old one stops working."))login("reset");}}>{busy==="reset"?"Working…":"New password"}</button>}
   </div>}
   {!can.logins&&<p className="muted">Only the school owner or a principal can create student logins.</p>}
  </section>
  {err&&<div className="notice error" role="alert">{err}</div>}{note&&<div className="notice ok" role="status">{note}</div>}
  <div className="sb-row"><button type="button" className="button small" onClick={()=>printCards({school:{...(schoolInfo||{}),name:schoolInfo?.name||school},code,students:[{...s,placement}]})}>🪪 Print student ID card</button>
   {!s.photo&&<small className="muted">Add the passport photo first so it shows on the card.</small>}</div>
  <a className="button secondary small" href={"/s/"+code+"/students?student="+s.id}>Open the full student account (fees, parents, checklist)</a>
 </div>;
}

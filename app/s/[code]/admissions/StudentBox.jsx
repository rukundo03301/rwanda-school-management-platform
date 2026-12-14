"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Issued,shrink} from "../students/StudentRecords.jsx";

// Official registration box for one student: Student ID, passport photo and the student's login.
// With autoLogin the login is created as soon as the box opens (right after admission).
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dmy=v=>v?new Date(v+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}):"";
// Printable student ID card (bank-card size, front and back) in its own window.
function printCard({school,s,placement,code}){
 const w=window.open("","_blank");if(!w){alert("Allow pop-ups to print the card.");return;}
 const color=/^#[0-9a-f]{6}$/i.test(school?.primaryColor||"")?school.primaryColor:"#0B2545";
 const initials=s.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("");
 const origin=window.location.origin;
 w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Student ID card · ${esc(s.name)}</title><style>
 @page{size:A4;margin:12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
 body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#14213d;background:#eef2f7}
 .sheet{display:flex;gap:8mm;flex-wrap:wrap;padding:10mm;justify-content:center}
 .card{width:85.6mm;height:54mm;border-radius:3.2mm;overflow:hidden;background:#fff;box-shadow:0 1mm 4mm rgba(0,0,0,.18);position:relative;border:.2mm solid #d5dbe5}
 .top{background:${color};color:#fff;height:13mm;display:flex;align-items:center;gap:2.4mm;padding:0 3mm}
 .logo{width:9.5mm;height:9.5mm;border-radius:50%;background:#fff;display:grid;place-items:center;overflow:hidden;flex:none}
 .logo img{width:100%;height:100%;object-fit:contain}
 .sch{font-weight:800;font-size:2.9mm;line-height:1.15;text-transform:uppercase}
 .sub{font-size:2.1mm;letter-spacing:.35mm;opacity:.9;margin-top:.5mm}
 .body{display:flex;gap:3mm;padding:2.6mm 3mm 0}
 .photo{width:21mm;height:26.5mm;border-radius:1.6mm;border:.5mm solid ${color};overflow:hidden;background:#e8edf5;display:grid;place-items:center;font-size:8mm;font-weight:800;color:#8a9ab8;flex:none}
 .photo img{width:100%;height:100%;object-fit:cover}
 .info{min-width:0;flex:1}.name{font-size:3.6mm;font-weight:800;line-height:1.15;margin-bottom:1.4mm}
 .row{font-size:2.3mm;margin:.55mm 0;display:flex;gap:1.5mm}.row span{color:#6b7a96;width:13mm;flex:none;text-transform:uppercase;font-size:1.9mm;padding-top:.25mm}
 .id{font-family:"Courier New",monospace;font-weight:800;font-size:3.6mm;color:${color}}
 .foot{position:absolute;left:0;right:0;bottom:0;height:5.2mm;background:${color};color:#fff;font-size:2.1mm;display:flex;align-items:center;justify-content:space-between;padding:0 3mm}
 .back .text{padding:4mm 4mm 0;font-size:2.4mm;line-height:1.45}
 .back h4{margin:0 0 1.5mm;font-size:2.7mm;color:${color};text-transform:uppercase}
 .login{margin-top:2mm;background:#f2f5fa;border-radius:1.5mm;padding:1.6mm 2mm;font-size:2.2mm}
 .sign{position:absolute;bottom:8mm;right:4mm;width:30mm;border-top:.25mm solid #14213d;font-size:2mm;text-align:center;padding-top:.6mm}
 .tools{text-align:center;padding:6mm 0 0}.tools button{font-size:14px;padding:8px 18px;border-radius:8px;border:0;background:${color};color:#fff;cursor:pointer}
 @media print{body{background:#fff}.tools{display:none}.card{box-shadow:none}}
 </style></head><body><div class="tools"><button onclick="window.print()">Print card</button></div><div class="sheet">
 <div class="card"><div class="top"><div class="logo">${school?.logoUrl?`<img src="${esc(school.logoUrl)}" alt="">`:""}</div>
  <div><div class="sch">${esc(school?.name||"School")}</div><div class="sub">STUDENT IDENTITY CARD</div></div></div>
  <div class="body"><div class="photo">${s.photo?`<img src="${esc(s.photo)}" alt="">`:esc(initials)}</div>
  <div class="info"><div class="name">${esc(s.name)}</div>
   <div class="row"><span>Student ID</span><b class="id">${esc(s.code)}</b></div>
   ${placement?.level?`<div class="row"><span>Level</span><b>${esc(placement.level)}</b></div>`:""}
   ${placement?.option?`<div class="row"><span>Option</span><b>${esc(placement.option)}</b></div>`:""}
   ${s.dateOfBirth?`<div class="row"><span>Born</span><b>${esc(dmy(s.dateOfBirth))}</b></div>`:""}
  </div></div>
  <div class="foot"><span>${esc(school?.code||code)}</span><span>${placement?.year?"Academic year "+esc(placement.year):""}</span></div></div>
 <div class="card back"><div class="text"><h4>${esc(school?.name||"School")}</h4>
  This card belongs to the student named on the front and must be shown on request. If found, please return it to the school.
  <div class="login"><b>Student login</b><br>Username: <b>${esc(s.code)}</b><br>Sign in at: ${esc(origin+"/s/"+code+"/login")}</div></div>
  <div class="sign">Head teacher</div>
  <div class="foot"><span>${esc(s.code)}</span><span>${placement?.className?esc(placement.className):""}</span></div></div>
 </div><script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`);
 w.document.close();
}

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
  <div className="sb-row"><button type="button" className="button small" onClick={()=>printCard({school:{...(schoolInfo||{}),name:schoolInfo?.name||school},s,placement,code})}>🪪 Print student ID card</button>
   {!s.photo&&<small className="muted">Add the passport photo first so it shows on the card.</small>}</div>
  <a className="button secondary small" href={"/s/"+code+"/students?student="+s.id}>Open the full student account (fees, parents, checklist)</a>
 </div>;
}

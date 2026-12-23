"use client";
import {useEffect,useState} from "react";
import {shrink} from "../students/StudentRecords.jsx";
import {DOC_KINDS,RELATIONS} from "../../../../lib/admission-constants.mjs";
import "./admission-form.css";

const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const RW_LEVELS=["Level 1","Level 2","Level 3","Level 4","Level 5","Level 6","TC (Tronc Commun)","S1","S2","S3","S4","S5","S6"];
// A dropdown of the school's own choices, then common ones, then "Other — type it".
function Pick({label,value,onChange,school,common=[],placeholder,max=80}){
 const known=[...school,...common.filter(x=>!school.includes(x))];
 const [typing,setTyping]=useState(!!value&&!known.includes(value));
 return <label>{label}
  {typing?<span className="af-pick"><input className="input" autoFocus maxLength={max} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)}/>
   <button type="button" className="af-link" onClick={()=>{setTyping(false);onChange("");}}>Choose from list</button></span>
  :<select className="input" value={value} onChange={e=>{if(e.target.value==="__type"){setTyping(true);onChange("");}else onChange(e.target.value);}}>
   <option value="">Choose…</option>
   {school.length>0&&<optgroup label="At this school">{school.map(x=><option key={x} value={x}>{x}</option>)}</optgroup>}
   {common.filter(x=>!school.includes(x)).length>0&&<optgroup label={school.length?"Other":"Choose"}>{common.filter(x=>!school.includes(x)).map(x=><option key={x} value={x}>{x}</option>)}</optgroup>}
   <option value="__type">Other — type it…</option>
  </select>}
 </label>;
}
const LEVELS=["Nursery 1","Nursery 2","Nursery 3","P1","P2","P3","P4","P5","P6","S1","S2","S3","S4","S5","S6","Level 3","Level 4","Level 5","Year 1","Year 2","Year 3"];
const SECTIONS=["Nursery","Primary","O-Level (S1–S3)","MCB","MPC","PCB","PCM","MEG","HEG","HGL","LKK","MCE","Tourism","Accounting","Software Development","Computer Systems & Architecture","Networking","Multimedia","Electricity","Electronics & Telecommunication","Building Construction","Automobile Technology","Food & Beverage Operations","Culinary Arts","Fashion Design","Agriculture"];
const ACCEPT=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
const kb=n=>n>=1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" KB";
const EXTRA_IDEAS=["Religion","Medical condition","Allergies","Blood group","Boarding or day","Transport","National ID / NIDA number","Previous school results","Sponsor","Languages spoken","Special needs","Sports and talents"];
const emptyParent=r=>({name:"",relationship:r,phone:"",email:""});

// Uploads each chosen document straight to private storage, then lets the server check and record it.
export async function uploadDocuments({api,client,applicationId,docs,onStep}){
 const failed=[];
 for(const [i,d] of docs.entries()){
  onStep&&onStep(i+1,docs.length);
  const meta={applicationId,fileName:d.file.name,mimeType:d.file.type,size:d.file.size,kind:d.kind,label:(d.label||"").trim()};
  try{
   const init=(await api({action:"doc.init",...meta})).result;
   const up=await client.storage.from(init.bucket).uploadToSignedUrl(init.path,init.token,d.file,{contentType:d.file.type});
   if(up.error)throw Error("upload");
   await api({action:"doc.finish",...meta,path:init.path});
  }catch(e){failed.push(d.file.name+(e.message&&e.message!=="upload"?" ("+e.message+")":""));}
 }
 return failed;
}

// Passport photo of the child: shrunk in the browser to a JPG, uploaded with the documents,
// and copied onto the student when the child is admitted.
async function photoFile(file){
 const url=await shrink(file);
 const blob=await (await fetch(url)).blob();
 return {file:new File([blob],"student-photo.jpg",{type:"image/jpeg"}),url};
}
function PhotoPick({photo,setPhoto,current,disabled}){
 const [err,setErr]=useState("");
 async function pick(e){const f=e.target.files?.[0];e.target.value="";if(!f)return;setErr("");
  try{const {file,url}=await photoFile(f);setPhoto({file,url,kind:"photo",label:"",key:Math.random()});}catch(x){setErr(x.message);}}
 const shown=photo?.url||current;
 return <div className="af-photo">
  <div className="af-photo-box">{shown?<img src={shown} alt="Student photo"/>:<span>No photo yet</span>}</div>
  <div className="af-photo-side">
   <b>Student passport photo</b>
   <small>A clear face photo. On a phone this opens the camera. It becomes the student's photo when admitted.</small>
   <label className={"button secondary small"+(disabled?" disabled":"")}>{shown?"Change photo":"Add student photo"}
    <input type="file" accept="image/*" capture="user" hidden disabled={disabled} onChange={pick}/></label>
   {photo&&<button type="button" className="af-link" onClick={()=>setPhoto(null)}>Remove the new photo</button>}
   {err&&<small role="alert" className="af-err">{err}</small>}
  </div>
 </div>;
}
function usePhotoUrl(code,client,application){
 const doc=[...(application?.details?.documents||[])].reverse().find(x=>x.kind==="photo");
 const [url,setUrl]=useState("");
 useEffect(()=>{let live=true;setUrl("");if(!doc||!application)return;
  (async()=>{try{const {data:{session}}=await client.auth.getSession();
   const r=await fetch("/api/school/"+code+"/admissions?application="+application.id+"&doc="+doc.id,{cache:"no-store",headers:{Authorization:"Bearer "+session.access_token}});
   const j=await r.json();if(live&&r.ok)setUrl(j.url);}catch{}})();
  return()=>{live=false;};},[code,client,application?.id,doc?.id]);// eslint-disable-line react-hooks/exhaustive-deps
 return url;
}

function DocPicker({docs,setDocs}){
 const add=files=>{const list=[...files].map(file=>({file,kind:/report|bulletin|result/i.test(file.name)?"report":/certif/i.test(file.name)?"certificate":/birth/i.test(file.name)?"birth":"other",label:"",key:Math.random()}));setDocs([...docs,...list].slice(0,12));};
 return <div className="af-docs">
  <label className="af-drop"><input type="file" multiple accept={ACCEPT} onChange={e=>{add(e.target.files||[]);e.target.value="";}}/>
   <strong>+ Add documents</strong><span>School reports, certificates, birth certificate, transfer letter… PDF or photo, up to 10 MB each. On a phone you can take a photo.</span></label>
  {docs.map((d,i)=><div className="af-doc" key={d.key}>
   <span className="af-doc-name">{d.file.name}<small>{kb(d.file.size)}</small></span>
   <select className="input" aria-label="Type of document" value={d.kind} onChange={e=>setDocs(docs.map((x,j)=>j===i?{...x,kind:e.target.value}:x))}>{DOC_KINDS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
   <input className="input" aria-label="Name of this document (optional)" maxLength={60} placeholder={d.kind==="other"||d.kind==="statement"?"What is it? e.g. Bank statement":"Name (optional) e.g. S3 Term 2 report"} value={d.label||""} onChange={e=>setDocs(docs.map((x,j)=>j===i?{...x,label:e.target.value}:x))}/>
   <button type="button" className="button secondary small" onClick={()=>setDocs(docs.filter((_,j)=>j!==i))}>Remove</button>
  </div>)}
 </div>;
}

// The full admission form: the child, where they come from, what they apply for, parents and documents.
// "application" is given when editing an existing application.
export default function ApplicationForm({code,api,client,years:initialYears,classes=[],canAddYear,canAdmit=false,application,onDone,onCancel}){
 const d=application?.details||{};
 const currentPhoto=usePhotoUrl(code,client,application);
 const dob=(application?.date_of_birth||"").split("-");
 const [years,setYears]=useState(initialYears.filter(y=>y.status!=="closed"));
 const [f,setF]=useState({firstName:application?.first_name||"",lastName:application?.last_name||"",
  day:dob[2]?String(+dob[2]):"",month:dob[1]?String(+dob[1]):"",year:dob[0]||"",
  yearId:application?.academic_year_id||initialYears.find(y=>y.status==="current")?.id||initialYears[0]?.id||"",
  coming:d.coming||"new",previous:{school:"",location:"",level:"",section:"",yearLeft:"",...(d.previous||{})},
  applyingFor:{level:"",section:"",...(d.applyingFor||{})},notes:d.notes||"",studentEmail:d.studentEmail||"",
  extra:Array.isArray(d.extra)?d.extra.map(x=>({...x})):[],
  parents:d.parents?.length?d.parents.map(p=>({...emptyParent("guardian"),...p})):[emptyParent("father"),emptyParent("mother")]});
 const [docs,setDocs]=useState([]),[busy,setBusy]=useState(""),[err,setErr]=useState(""),[photo,setPhoto]=useState(null);
 const [newYear,setNewYear]=useState(null);
 // New application by the school: admit straight into a class (on by default when allowed).
 const [admitNow,setAdmitNow]=useState(!application&&canAdmit),[admitClass,setAdmitClass]=useState("");
 // Levels and options come from the school's own classes for the chosen year (all years if none yet).
 const yearClasses=classes.filter(c=>c.status==="active"&&c.academic_year_id===f.yearId);
 const pool=yearClasses.length?yearClasses:classes.filter(c=>c.status==="active");
 const byOrder=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
 const schoolLevels=[...new Set(pool.map(c=>c.level).filter(Boolean))].sort(byOrder);
 const schoolOptions=[...new Set(pool.map(c=>c.section).filter(Boolean))].sort(byOrder);
 const set=(k,v)=>setF(o=>({...o,[k]:v}));
 const setIn=(k,sub,v)=>setF(o=>({...o,[k]:{...o[k],[sub]:v}}));
 const same=(x,y)=>String(x||"").trim().toLowerCase()===String(y||"").trim().toLowerCase();
 const guessClass=(yearClasses.find(c=>same(c.level,f.applyingFor.level)&&same(c.section,f.applyingFor.section))||yearClasses.find(c=>same(c.level,f.applyingFor.level)&&!f.applyingFor.section))?.id||"";
 const classToAdmit=yearClasses.some(c=>c.id===admitClass)?admitClass:guessClass;
 const willAdmit=!application&&canAdmit&&admitNow;
 const setParent=(i,k,v)=>setF(o=>({...o,parents:o.parents.map((p,j)=>j===i?{...p,[k]:v}:p)}));
 const admitted=application?.status==="admitted";
 const thisYear=new Date().getFullYear();
 const dobValue=()=>{
  if(!f.day&&!f.month&&!f.year)return null;
  if(!f.day||!f.month||!f.year)throw Error("Choose the day, month and year of birth, or leave all three empty");
  const v=f.year+"-"+String(f.month).padStart(2,"0")+"-"+String(f.day).padStart(2,"0");
  const t=new Date(v+"T00:00:00Z");if(t.toISOString().slice(0,10)!==v)throw Error("That date of birth does not exist");
  return v;
 };
 async function addYear(){
  setErr("");setBusy("year");
  try{const r=(await api({action:"year.create",name:newYear.name,startsOn:newYear.startsOn,endsOn:newYear.endsOn})).result;
   setYears(y=>[...y,r]);set("yearId",r.id);setNewYear(null);}
  catch(e){setErr(e.message);}finally{setBusy("");}
 }
 async function save(e){
  e.preventDefault();setErr("");
  let dateOfBirth;try{dateOfBirth=dobValue();}catch(x){setErr(x.message);return;}
  if(willAdmit&&!classToAdmit){setErr("Choose the class to admit the child into, or untick \"Admit now\".");return;}
  const details={coming:f.coming,previous:f.coming==="transfer"?f.previous:null,applyingFor:f.applyingFor,parents:f.parents,notes:f.notes,extra:f.extra,studentEmail:f.studentEmail};
  setBusy("save");
  try{
   const base={firstName:f.firstName,lastName:f.lastName,dateOfBirth,yearId:f.yearId,details};
   const r=application?await api({action:"application.update",applicationId:application.id,...base})
    :await api({action:"application.submit",...base});
   const id=application?.id||r.result?.id;
   let failed=[];
   const all=photo?[photo,...docs]:docs;
   if(all.length)failed=await uploadDocuments({api,client,applicationId:id,docs:all,onStep:(i,n)=>setBusy("Uploading "+(photo&&i===1?"photo":"document "+i+" of "+n)+"…")});
   let admittedId=null,admitNote="";
   if(willAdmit){setBusy("Admitting…");
    try{admittedId=(await api({action:"application.review",applicationId:id,decision:"admit",classId:classToAdmit})).result?.student_id||null;admitNote=" Admitted: Student ID and class created.";}
    catch(x){admitNote=" Saved, but not admitted yet: "+x.message+" Open the application and press Review to admit.";}}
   onDone((application?"Application updated.":"Application "+(r.result?.application_code||"")+" saved.")+(photo&&!failed.some(x=>x.startsWith("student-photo.jpg"))?" Photo attached.":"")+(docs.length?" "+(all.length-failed.length-(photo&&!failed.some(x=>x.startsWith("student-photo.jpg"))?1:0))+" document(s) attached.":"")+(failed.length?" Not uploaded: "+failed.join(", ")+". Open the application to try again.":"")+admitNote,admittedId);
  }catch(x){setErr(x.message);}finally{setBusy("");}
 }
 return <form className="af" onSubmit={save}>
  <datalist id="af-levels">{[...new Set([...RW_LEVELS,...LEVELS])].map(x=><option key={x} value={x}/>)}</datalist>
  <datalist id="af-sections">{[...new Set([...schoolOptions,...SECTIONS])].map(x=><option key={x} value={x}/>)}</datalist>

  <fieldset><legend><b>1</b> The child</legend>
   <PhotoPick photo={photo} setPhoto={setPhoto} current={currentPhoto} disabled={!!busy}/>
   <p className="af-hint">Student ID: given automatically when the child is admitted. The login (username = Student ID, plus a first password) is created at the same time.</p>
   <div className="af-grid">
    <label>First name<input className="input" required maxLength={90} disabled={admitted} value={f.firstName} onChange={e=>set("firstName",e.target.value)}/></label>
    <label>Last name<input className="input" required maxLength={90} disabled={admitted} value={f.lastName} onChange={e=>set("lastName",e.target.value)}/></label>
   </div>
   <div className="af-label">Date of birth</div>
   <div className="af-dob">
    <select className="input" aria-label="Day of birth" disabled={admitted} value={f.day} onChange={e=>set("day",e.target.value)}><option value="">Day</option>{Array.from({length:31},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select>
    <select className="input" aria-label="Month of birth" disabled={admitted} value={f.month} onChange={e=>set("month",e.target.value)}><option value="">Month</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select>
    <select className="input" aria-label="Year of birth" disabled={admitted} value={f.year} onChange={e=>set("year",e.target.value)}><option value="">Year</option>{Array.from({length:40},(_,i)=><option key={i} value={thisYear-2-i}>{thisYear-2-i}</option>)}</select>
   </div>
  </fieldset>

  <fieldset><legend><b>2</b> Where the child is coming from</legend>
   <div className="af-seg" role="radiogroup" aria-label="Where the child is coming from">
    <button type="button" role="radio" aria-checked={f.coming==="new"} className={f.coming==="new"?"on":""} onClick={()=>set("coming","new")}>Starting school / first school</button>
    <button type="button" role="radio" aria-checked={f.coming==="transfer"} className={f.coming==="transfer"?"on":""} onClick={()=>set("coming","transfer")}>Coming from another school</button>
   </div>
   {f.coming==="transfer"&&<div className="af-grid">
    <label className="af-wide">Previous school<input className="input" required maxLength={120} placeholder="e.g. GS Kacyiru" value={f.previous.school} onChange={e=>setIn("previous","school",e.target.value)}/></label>
    <label>Location of that school<input className="input" maxLength={120} placeholder="District, sector" value={f.previous.location} onChange={e=>setIn("previous","location",e.target.value)}/></label>
    <label>Year they left<input className="input" maxLength={20} placeholder={String(thisYear)} value={f.previous.yearLeft} onChange={e=>setIn("previous","yearLeft",e.target.value)}/></label>
    <label>Last level completed<input className="input" list="af-levels" maxLength={40} placeholder="e.g. Level 3, S3" value={f.previous.level} onChange={e=>setIn("previous","level",e.target.value)}/></label>
    <label>Option<input className="input" list="af-sections" maxLength={80} placeholder="e.g. Tourism, Accounting, PCM" value={f.previous.section} onChange={e=>setIn("previous","section",e.target.value)}/></label>
   </div>}
  </fieldset>

  <fieldset><legend><b>3</b> Applying for</legend>
   <div className="af-grid">
    <label className="af-wide">Academic year
     <div className="af-year">
      <select className="input" required value={f.yearId} onChange={e=>{if(e.target.value==="__new"){setNewYear({name:"",startsOn:"",endsOn:""});return;}set("yearId",e.target.value);}}>
       <option value="">Choose academic year</option>
       {years.map(y=><option key={y.id} value={y.id}>{y.name}{y.status==="current"?" (current)":""}</option>)}
       {canAddYear&&<option value="__new">+ Add a new academic year…</option>}
      </select>
     </div></label>
    {newYear&&<div className="af-newyear af-wide">
     <label>New academic year<input className="input" autoFocus maxLength={40} placeholder="e.g. 2027-2028" value={newYear.name} onChange={e=>setNewYear({...newYear,name:e.target.value})}/></label>
     {newYear.name&&!/^\d{4}(\s*[-/–]\s*\d{2,4})?$/.test(newYear.name.trim())&&<>
      <label>Starts<input className="input" type="date" value={newYear.startsOn} onChange={e=>setNewYear({...newYear,startsOn:e.target.value})}/></label>
      <label>Ends<input className="input" type="date" value={newYear.endsOn} onChange={e=>setNewYear({...newYear,endsOn:e.target.value})}/></label></>}
     <div className="af-row"><button type="button" className="button small" disabled={busy==="year"||newYear.name.trim().length<3} onClick={addYear}>{busy==="year"?"Adding…":"Add year"}</button>
      <button type="button" className="button secondary small" onClick={()=>setNewYear(null)}>Cancel</button></div>
     <small className="muted">"2027-2028" runs 1 September 2027 to 31 July 2028. You can change the dates later in School Settings.</small>
    </div>}
    <Pick label="Level they are going to" value={f.applyingFor.level} onChange={v=>setIn("applyingFor","level",v)} school={schoolLevels} common={RW_LEVELS} placeholder="e.g. Level 3" max={40}/>
    <Pick label="Option" value={f.applyingFor.section} onChange={v=>setIn("applyingFor","section",v)} school={schoolOptions} common={schoolOptions.length?[]:SECTIONS} placeholder="e.g. Accounting"/>
   </div>
  </fieldset>

  <fieldset><legend><b>4</b> Parents and guardians</legend>
   <label>Student's own email (optional, for report cards)<input className="input" type="email" maxLength={254} placeholder="student@example.com" value={f.studentEmail} onChange={e=>set("studentEmail",e.target.value)}/></label>
   <p className="af-hint">At least one with a phone number. When the child is admitted, the Rwandan numbers are added to the student's account so the school can reach them.</p>
   {f.parents.map((p,i)=><div className="af-parent" key={i}>
    <select className="input" aria-label="Relationship" value={p.relationship} onChange={e=>setParent(i,"relationship",e.target.value)}>{RELATIONS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
    <input className="input" aria-label="Full name" placeholder="Full name" maxLength={90} value={p.name} onChange={e=>setParent(i,"name",e.target.value)}/>
    <input className="input" aria-label="Phone" placeholder="078 123 4567" inputMode="tel" maxLength={20} value={p.phone} onChange={e=>setParent(i,"phone",e.target.value)}/>
    <input className="input" aria-label="Email (optional)" placeholder="Email (optional)" type="email" maxLength={254} value={p.email} onChange={e=>setParent(i,"email",e.target.value)}/>
    {f.parents.length>1&&<button type="button" className="af-x" aria-label="Remove this person" onClick={()=>set("parents",f.parents.filter((_,j)=>j!==i))}>✕</button>}
   </div>)}
   {f.parents.length<4&&<button type="button" className="button secondary small" onClick={()=>set("parents",[...f.parents,emptyParent("guardian")])}>+ Add another person</button>}
  </fieldset>

  <fieldset><legend><b>5</b> Documents brought</legend>
   {application&&(d.documents||[]).length>0&&<p className="af-hint">{d.documents.length} document(s) already attached. Add more here.</p>}
   <DocPicker docs={docs} setDocs={setDocs}/>
  </fieldset>

  <fieldset><legend><b>6</b> Additional information (optional)</legend>
   <p className="af-hint">Add anything else the school asks for. Give it a name and write the answer, for example Religion: Catholic, Medical condition: asthma, Boarding: yes.</p>
   <datalist id="af-extra">{EXTRA_IDEAS.map(x=><option key={x} value={x}/>)}</datalist>
   {f.extra.map((x,i)=><div className="af-extra" key={i}>
    <input className="input" list="af-extra" aria-label="Information name" maxLength={60} placeholder="Name, e.g. Religion" value={x.label} onChange={e=>set("extra",f.extra.map((y,j)=>j===i?{...y,label:e.target.value}:y))}/>
    <input className="input" aria-label="Answer" maxLength={500} placeholder="Answer" value={x.value} onChange={e=>set("extra",f.extra.map((y,j)=>j===i?{...y,value:e.target.value}:y))}/>
    <button type="button" className="af-x" aria-label="Remove this information" onClick={()=>set("extra",f.extra.filter((_,j)=>j!==i))}>✕</button>
   </div>)}
   {f.extra.length<12&&<button type="button" className="button secondary small" onClick={()=>set("extra",[...f.extra,{label:"",value:""}])}>+ Add information</button>}
  </fieldset>

  <fieldset><legend><b>7</b> Notes (optional)</legend>
   <textarea className="input" rows={3} maxLength={1000} placeholder="Anything the school should remember: health, boarding, how they heard of the school…" value={f.notes} onChange={e=>set("notes",e.target.value)}/>
  </fieldset>

  {!application&&canAdmit&&<fieldset><legend><b>8</b> Admit now</legend>
   <label className="af-row"><input type="checkbox" checked={admitNow} onChange={e=>setAdmitNow(e.target.checked)}/> Admit this child straight away (no separate review)</label>
   {admitNow&&<label>Class<select className="input" required value={classToAdmit} onChange={e=>setAdmitClass(e.target.value)}>
    <option value="">Select class</option>{yearClasses.map(c=><option key={c.id} value={c.id}>{c.name+(c.section?" · "+c.section:"")}</option>)}</select></label>}
   <p className="af-hint">{admitNow?"The child is saved as admitted: the Student ID, the class place and the login are created now.":"The application is saved as Submitted. Admit it later with Review."}</p>
  </fieldset>}
  {err&&<div className="notice error" role="alert">{err}</div>}
  <div className="af-actions">
   <button type="submit" className="button" disabled={!!busy||!f.yearId||(willAdmit&&!classToAdmit)}>{busy&&busy!=="year"?(busy==="save"?"Saving…":busy):application?"Save changes":willAdmit?"Save and admit":"Submit application"}</button>
   {onCancel&&<button type="button" className="button secondary" onClick={onCancel}>Cancel</button>}
  </div>
  {!application&&!willAdmit&&<p className="af-hint">This records the application only. The child becomes a student, with a Student ID and a class, when the application is admitted.</p>}
 </form>;
}

// Read-only view of an application: everything recorded, the documents, and buttons for the next step.
export function ApplicationFile({code,client,api,application:a,yearName,canManage,onEdit,onReview,onChanged,student,onStudent}){
 const d=a.details||{},rel=Object.fromEntries(RELATIONS),kind=Object.fromEntries(DOC_KINDS);
 const [docs,setDocs]=useState([]),[busy,setBusy]=useState(""),[err,setErr]=useState(""),[note,setNote]=useState("");
 const photoUrl=usePhotoUrl(code,client,a);
 const dmy=v=>v?new Date(v+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}):"—";
 async function openDoc(doc){
  setErr("");const w=window.open("","_blank");if(w)w.opener=null;
  try{const {data:{session}}=await client.auth.getSession();
   const r=await fetch("/api/school/"+code+"/admissions?application="+a.id+"&doc="+doc.id,{cache:"no-store",headers:{Authorization:"Bearer "+session.access_token}});
   const j=await r.json();if(!r.ok)throw Error(j.error||"Could not open");if(w)w.location.href=j.url;else window.location.href=j.url;}
  catch(x){if(w)w.close();setErr(x.message);}
 }
 async function upload(){
  setErr("");setNote("");
  const failed=await uploadDocuments({api,client,applicationId:a.id,docs,onStep:(i,n)=>setBusy("Uploading "+i+" of "+n+"…")});
  setBusy("");setDocs([]);
  if(failed.length)setErr("Not uploaded: "+failed.join(", "));else setNote("Documents attached.");
  onChanged();
 }
 async function remove(doc){
  if(!window.confirm("Remove "+doc.name+" from this application?"))return;
  setBusy("remove");setErr("");
  try{await api({action:"doc.remove",applicationId:a.id,docId:doc.id});onChanged();}catch(x){setErr(x.message);}finally{setBusy("");}
 }
 const Row=({k,v})=>v?<div className="af-kv"><span>{k}</span><b>{v}</b></div>:null;
 return <div className="af-file">
  <div className="af-file-head"><div><h3>{a.first_name} {a.last_name}</h3><small>{a.application_code} · {yearName} · {String(a.status).replace("_"," ")}</small></div>
   <div className="af-row">{canManage&&a.status!=="rejected"&&<button className="button secondary small" onClick={onEdit}>Edit details</button>}
    {canManage&&["submitted","under_review"].includes(a.status)&&<button className="button small" onClick={onReview}>Decide: admit or not</button>}</div></div>
  {student&&<button type="button" className="af-student" onClick={()=>onStudent(student)}><span>Student ID</span><b>{student.student_code}</b><em>Photo, login and printable sign-in card →</em></button>}
  <div className="af-cols">
   <section><h4>The child</h4>{photoUrl&&<img className="af-file-photo" src={photoUrl} alt={"Photo of "+a.first_name}/>}<Row k="Date of birth" v={dmy(a.date_of_birth)}/><Row k="Level going to" v={d.applyingFor?.level||"—"}/><Row k="Option" v={d.applyingFor?.section}/><Row k="Student's email" v={d.studentEmail}/></section>
   <section><h4>Coming from</h4>{d.previous?<><Row k="School" v={d.previous.school}/><Row k="Location" v={d.previous.location}/><Row k="Last level" v={[d.previous.level,d.previous.section].filter(Boolean).join(" · ")}/><Row k="Year left" v={d.previous.yearLeft}/></>:<p className="muted">{d.coming?"Starting school / first school":"Not recorded"}</p>}</section>
  </div>
  <section><h4>Parents and guardians</h4>{(d.parents||[]).length?<ul className="af-people">{d.parents.map((p,i)=><li key={i}><b>{p.name}</b><span>{rel[p.relationship]||"Guardian"}</span>{p.phone&&<a href={"tel:"+p.phone}>{p.phone}</a>}{p.email&&<a href={"mailto:"+p.email}>{p.email}</a>}</li>)}</ul>:<p className="muted">None recorded yet.{canManage?" Use Edit details.":""}</p>}</section>
  <section><h4>Documents</h4>
   {(d.documents||[]).length?<ul className="af-doclist">{d.documents.map(x=><li key={x.id}><button type="button" className="af-link" onClick={()=>openDoc(x)}>{x.label||x.name}</button><span>{kind[x.kind]||"Document"}{x.label?" · "+x.name:""} · {kb(x.size)}</span>
    {canManage&&<button type="button" className="button secondary small" disabled={!!busy} onClick={()=>remove(x)}>Remove</button>}</li>)}</ul>:<p className="muted">No documents attached yet.</p>}
   {canManage&&a.status!=="rejected"&&<><DocPicker docs={docs} setDocs={setDocs}/>{docs.length>0&&<button type="button" className="button small" disabled={!!busy} onClick={upload}>{busy||"Attach "+docs.length+" document"+(docs.length>1?"s":"")}</button>}</>}
  </section>
  {(d.extra||[]).length>0&&<section><h4>Additional information</h4>{d.extra.map((x,i)=><Row key={i} k={x.label} v={x.value}/>)}</section>}
  {d.notes&&<section><h4>Notes</h4><p>{d.notes}</p></section>}
  {err&&<div className="notice error" role="alert">{err}</div>}{note&&<div className="notice ok" role="status">{note}</div>}
 </div>;
}

"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {kigaliTime,mealNow} from "../../../../lib/student-qr.mjs";
import QrCamera from "./QrCamera.jsx";
import "./scan.css";

// Scan a student's QR code (on the ID card or report card) for class attendance, meals or school fees.
// Opening the code with the phone's own camera lands here too (?c=...) and shows that student.
const MODES=[["class","Class attendance"],["meal","Meals"],["look","School fees"]],STAFF=["staff","Staff arrivals"];
const MEALS=[["breakfast","Breakfast"],["lunch","Lunch"],["dinner","Dinner"]];
const mealName=m=>(MEALS.find(([k])=>k===m)||[,m])[1];
const rwf=n=>Number(n).toLocaleString("en-US")+" RWF";
const niceDay=d=>new Date(d+"T00:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",day:"numeric",month:"short",year:"numeric"});
let audio=null;
function wakeSound(){try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();audio.resume?.();}catch{}}
function beep(ok){
 try{navigator.vibrate?.(ok?80:[120,80,120]);}catch{}
 try{if(!audio)return;const o=audio.createOscillator(),v=audio.createGain();o.frequency.value=ok?880:260;v.gain.value=.12;o.connect(v);v.connect(audio.destination);o.start();o.stop(audio.currentTime+(ok?.12:.35));}catch{}
}
// What one scan means: [colour, big line, small line].
function verdict(r){
 if(r.action==="staff"){
  if(r.confirm)return ["info","Not arrived yet today","Press the button to save the arrival."];
  return r.arrival.already?["warn","Already recorded","Arrived at "+kigaliTime(r.arrival.at)+" today"]:["good","Arrived","Saved at "+kigaliTime(r.arrival.at)];
 }
 if(r.action==="class"){const a=r.attendance;return a.already?["warn","Already recorded",(a.status==="late"?"Late":"Present")+" since "+kigaliTime(a.at)+" today"]
  :[a.status==="late"?"warn":"good",a.status==="late"?"Late":"Present","Saved at "+kigaliTime(a.at)];}
 if(r.action==="meal"){
  if(r.decide)return ["bad","Owes school fees","Nothing is saved yet. You decide."];
  return r.meal.already?["bad","Already ate",mealName(r.meal.meal)+" at "+kigaliTime(r.meal.at)+" today"]:["good",mealName(r.meal.meal)+" saved","At "+kigaliTime(r.meal.at)];
 }
 return [r.fees.state==="owes"?"bad":r.fees.state==="none"?"info":"good",r.fees.label,""];
}

export default function ScanDesk({code}){
 const params=useSearchParams(),staffCode=params.get("p"),linked=staffCode||params.get("c");
 const [client,setClient]=useState(null),[base,setBase]=useState(null),[err,setErr]=useState("");
 const [mode,setMode]=useState(staffCode?"staff":linked?"look":"class"),[meal,setMeal]=useState(()=>mealNow()),[status,setStatus]=useState("present");
 const [classId,setClassId]=useState(""),[list,setList]=useState(null),[listErr,setListErr]=useState("");
 const [cam,setCam]=useState(false),[busy,setBusy]=useState(false),[res,setRes]=useState(null),[typed,setTyped]=useState(""),[day,setDay]=useState("");
 const now=useRef({}),working=useRef(false),opened=useRef(false),listNo=useRef(0);
 now.current={mode,meal,status,classId,day};
 useEffect(()=>{setClient(browserSupabase());},[]);
 const call=useCallback(async(query,body)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Sign in to your school first, then scan the card again.");
  const r=await fetch("/api/school/"+code+"/scan"+query,{method:body?"POST":"GET",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"The scan did not work. Try again.");return j;
 },[client,code]);
 const loadList=useCallback(async()=>{
  const {mode:m,meal:ml,classId:c}=now.current,no=++listNo.current;setListErr("");
  if(m==="staff"){
   try{const j=await call("?list=staff"+(now.current.day?"&on="+now.current.day:""));if(no===listNo.current)setList(j);}
   catch(e){if(no===listNo.current){setList(null);setListErr(e.message);}}
   return;
  }
  if(m!=="meal"&&!c){setList(null);return;}
  try{const j=await call("?list="+(m==="look"?"fees":m)+(c?"&classId="+c:"")+(m==="meal"?"&meal="+ml:""));if(no===listNo.current)setList(j);}
  catch(e){if(no===listNo.current){setList(null);setListErr(e.message);}}
 },[call]);
 const scan=useCallback(async(text,over={})=>{
  if(working.current)return;working.current=true;setBusy(true);
  const n=now.current,action=over.action||n.mode;
  try{
   const r=await call("",{action,...(over.userId?{userId:over.userId}:{scan:text}),...(over.save===false?{save:false}:{}),...(action==="class"?{status:n.status}:{}),...(action==="meal"?{meal:n.meal,allow:over.allow===true}:{})});
   const ok=!["bad"].includes(verdict(r)[0]);setRes({...r,text});beep(ok);
   if(action!=="look")loadList();
  }catch(e){setRes({error:e.message,text});beep(false);}
  finally{working.current=false;setBusy(false);}
 },[call,loadList]);
 useEffect(()=>{if(!client)return;call("").then(b=>{setBase(b);const mine=b.classes.filter(c=>c.mine);if(b.level==="teacher"&&mine.length)setClassId(mine[0].id);}).catch(e=>setErr(e.message));},[client,call]);
 useEffect(()=>{if(base&&linked&&!opened.current){opened.current=true;if(staffCode)scan(window.location.origin+"/s/"+code+"/scan?p="+staffCode,{action:"staff",save:false});else scan(linked,{action:"look"});}},[base,linked,staffCode,code,scan]);
 useEffect(()=>{if(base)loadList();},[base,mode,meal,classId,day,loadList]);
 function choose(m){setMode(m);setRes(null);setList(null);
  if(m==="class"&&base?.level==="teacher"&&!base.classes.find(c=>c.id===classId)?.mine)setClassId(base.classes.find(c=>c.mine)?.id||"");}
 if(err)return <section className="ds-panel sc"><div className="notice error" role="alert">{err}</div></section>;
 if(!base)return <section className="ds-panel sc"><p>Loading…</p></section>;
 const classes=mode==="class"?base.classes.filter(c=>c.mine):base.classes;
 const rows=list?.rows||[],done=rows.filter(r=>mode==="class"?["present","late"].includes(r.status):mode==="meal"||mode==="staff"?r.at:!r.owes),rest=rows.filter(r=>!done.includes(r));
 const [tone,big,small]=res&&!res.error?verdict(res):[];
 return <div className="sc">
  <div className="sc-modes" role="group" aria-label="What are you scanning for?">{(base.manager?[...MODES,STAFF]:MODES).map(([k,l])=><button type="button" key={k} aria-pressed={mode===k} className={mode===k?"on":""} onClick={()=>choose(k)}>{l}</button>)}</div>
  <div className="sc-cols">
  <section className="ds-panel sc-scan">
   {mode==="class"&&<div className="sc-pick" role="group" aria-label="Mark as">{[["present","Present"],["late","Late"]].map(([k,l])=><button type="button" key={k} aria-pressed={status===k} className={status===k?"on":""} onClick={()=>setStatus(k)}>{l}</button>)}</div>}
   {mode==="meal"&&<div className="sc-pick" role="group" aria-label="Meal">{MEALS.map(([k,l])=><button type="button" key={k} aria-pressed={meal===k} className={meal===k?"on":""} onClick={()=>{setMeal(k);setRes(null);}}>{l}</button>)}</div>}
   {cam?<QrCamera purpose={mode} onRead={t=>scan(t)} onClose={()=>setCam(false)}/>:<button type="button" className="button sc-open" onClick={()=>{wakeSound();setCam(true);}}>Open the camera to scan</button>}
   <div aria-live="assertive">
    {res?.error&&<div className="sc-res bad"><b>Not saved</b><span>{res.error}</span></div>}
    {res&&!res.error&&<div className={"sc-res "+tone}>
     <div className="sc-who">{res.student.photo?<img src={res.student.photo} alt={"Photo of "+res.student.name}/>:<i aria-hidden="true">{res.student.name.split(/\s+/).map(x=>x[0]).slice(0,2).join("")}</i>}
      <div><strong>{res.student.name}</strong><span>{res.student.code}{res.student.className?" · "+res.student.className:""}</span></div></div>
     <b>{big}</b>{small&&<span>{small}</span>}
     {res.fees?.state==="owes"&&<span>{res.fees.owed!=null?"Balance: "+rwf(res.fees.owed)+". ":""}{res.fees.lateSince?"Payment was due "+niceDay(res.fees.lateSince)+".":"The payment date has not passed yet."}</span>}
     {res.action==="meal"&&!res.decide&&res.fees.state!=="owes"&&<span>{res.fees.label}</span>}
     {res.decide&&<div className="sc-act"><button type="button" className="button" disabled={busy} onClick={()=>scan(res.text,{action:"meal",allow:true})}>Let in and save {mealName(meal).toLowerCase()}</button>
      <button type="button" className="button secondary" disabled={busy} onClick={()=>setRes(null)}>Do not let in</button></div>}
     {res.confirm&&<div className="sc-act"><button type="button" className="button" disabled={busy} onClick={()=>scan(res.text,{action:"staff"})}>Save arrival</button></div>}
     {res.action==="look"&&<><span>Today: {res.day.attendance?({present:"present",late:"late",absent:"absent",excused:"excused"}[res.day.attendance.status])+(res.day.attendance.at?" at "+kigaliTime(res.day.attendance.at):""):"no attendance yet"}{res.day.meals.map(m=>" · "+mealName(m.meal).toLowerCase()+" at "+kigaliTime(m.at)).join("")}</span>
      <div className="sc-act"><button type="button" className="button secondary" disabled={busy} onClick={()=>scan(res.text,{action:"class"})}>Mark {status} in class</button>
       <button type="button" className="button secondary" disabled={busy} onClick={()=>scan(res.text,{action:"meal"})}>Save {mealName(meal).toLowerCase()}</button></div></>}
    </div>}
   </div>
   {mode==="staff"?<p className="sc-type">Card lost or damaged? Find the name in the list and press "Arrived".</p>:<form className="sc-type" onSubmit={e=>{e.preventDefault();wakeSound();if(typed.trim())scan(typed.trim()).then(()=>setTyped(""));}}>
    <label htmlFor="sc-id">Card lost or damaged? Type the Student ID</label>
    <div><input id="sc-id" className="input" value={typed} onChange={e=>setTyped(e.target.value)} placeholder="STU-00000123" autoComplete="off" autoCapitalize="characters"/><button className="button secondary" disabled={busy||!typed.trim()}>{busy?"Checking…":"Check"}</button></div></form>}
  </section>
  <section className="ds-panel sc-list">
   {mode==="staff"?<div className="sc-lh"><h3>Staff arrivals</h3><label>Day <input type="date" className="input" value={day||base.today} max={base.today} onChange={e=>setDay(e.target.value===base.today?"":e.target.value)}/></label></div>:<div className="sc-lh"><h3>{mode==="class"?"Today in class":mode==="meal"?mealName(meal)+" today":"School fees by class"}</h3>
    <label>Class <select className="input" value={classId} onChange={e=>setClassId(e.target.value)}><option value="">{mode==="meal"?"Whole school":"Choose a class"}</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>}
   {listErr&&<div className="notice error" role="alert">{listErr}</div>}
   {!list&&!listErr&&(mode!=="meal"&&mode!=="staff"&&!classId?<p className="ds-empty">{classes.length?"Choose a class to see its list.":"You have no classes yet. The school gives classes on the Teachers & Classes page."}</p>:<p className="ds-empty">Loading…</p>)}
   {list&&<><Group title={{class:"In class",meal:"Ate",look:"Nothing owed",staff:"Arrived"}[mode]} tone="good" rows={done} text={r=>mode==="look"?(r.free?"Studies free":""):(r.status==="late"?"Late, ":"")+kigaliTime(r.at)} all={mode==="meal"&&!classId}/>
    <Group title={{class:"Not in class yet",meal:"Has not eaten",look:"Owes school fees",staff:day?"No arrival saved":"Not arrived yet"}[mode]} tone={mode==="look"?"bad":"warn"} rows={rest} text={r=>mode==="class"?({absent:"Absent",excused:"Excused"}[r.status]||""):mode==="look"&&r.owed!=null?rwf(r.owed):""} all={mode==="meal"&&!classId} act={mode==="staff"&&!day?r=><button type="button" className="button secondary small" disabled={busy} aria-label={r.name+" arrived"} onClick={()=>scan("",{action:"staff",userId:r.id})}>Arrived</button>:null}/></>}
  </section></div>
 </div>;
}
function Group({title,tone,rows,text,all,act}){
 const [open,setOpen]=useState(false),shown=open?rows:rows.slice(0,60);
 return <div className="sc-group"><h4>{title} <span className={"ds-pill "+tone}>{rows.length}</span></h4>
  {rows.length?<ul>{shown.map(r=><li key={r.id}><span>{r.name}<small>{r.code}{all&&r.className?" · "+r.className:""}</small></span>{act?act(r):<b>{text(r)}</b>}</li>)}</ul>:<p className="ds-empty">Nobody.</p>}
  {rows.length>shown.length&&<button type="button" className="button secondary small" onClick={()=>setOpen(true)}>Show all {rows.length}</button>}</div>;
}

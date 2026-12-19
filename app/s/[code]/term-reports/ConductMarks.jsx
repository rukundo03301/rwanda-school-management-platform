"use client";
import {useCallback,useEffect,useState} from "react";

const STATUS={none:"Not started",draft:"Draft",returned:"Returned",submitted:"Submitted",reviewed:"Reviewed",approved:"Approved",published:"Published"};
const open=s=>["none","draft","returned"].includes(s);

// Conduct marks for every class, entered by the discipline office (DOD). Only the conduct of each
// learner changes; the class teacher keeps writing the rest of the report.
export default function ConductMarks({classes,call,setNote}){
 const [classId,setClassId]=useState(classes[0]?.id||""),[term,setTerm]=useState(1);
 const [view,setView]=useState(null),[rows,setRows]=useState({}),[busy,setBusy]=useState(false),[q,setQ]=useState("");
 const load=useCallback(async()=>{if(!classId)return;setView(null);
  try{const d=await call(null,"?term="+term+"&conductClass="+classId);setView(d.conductView);
   setRows(Object.fromEntries((d.conductView?.students||[]).map(s=>[s.id,{marks:s.marks===""||s.marks==null?"":String(s.marks),comment:s.comment||""}])));}
  catch(e){setNote(e.message);}},[call,classId,term,setNote]);
 useEffect(()=>{load();},[load]);
 const changed=view?view.students.filter(s=>open(s.status)&&(String(rows[s.id]?.marks??"")!==String(s.marks??"")||(rows[s.id]?.comment||"")!==(s.comment||""))):[];
 const save=async()=>{setBusy(true);setNote("");
  try{const r=(await call({action:"conduct",classId,term,items:changed.map(s=>({studentId:s.id,marks:rows[s.id].marks,comment:rows[s.id].comment}))})).result;
   const bad=r.results.filter(x=>!x.ok).map(x=>(view.students.find(s=>s.id===x.studentId)?.name||"Student")+": "+x.error);
   setNote(r.saved+(r.saved===1?" conduct mark saved.":" conduct marks saved.")+(bad.length?" Not saved: "+bad.slice(0,3).join("; "):""));await load();}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 const list=(view?.students||[]).filter(s=>!q.trim()||(s.name+" "+s.code).toLowerCase().includes(q.trim().toLowerCase()));
 return <section>
  <h2>Conduct marks</h2>
  <p>Enter the conduct of every learner, class by class. Only conduct changes on the report; the class teacher writes the rest. A report already submitted can change only after it is returned.</p>
  <div className="rem-resource-toolbar">
   <label>Class<select value={classId} onChange={e=>{if(changed.length&&!window.confirm("Conduct marks you typed are not saved. Leave them?"))return;setClassId(e.target.value);}}>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <label>Term<select value={term} onChange={e=>{if(changed.length&&!window.confirm("Conduct marks you typed are not saved. Leave them?"))return;setTerm(Number(e.target.value));}}>{[1,2,3].map(t=><option key={t} value={t}>Term {t}</option>)}</select></label>
   <label>Find a learner<input className="input" value={q} placeholder="Name or Student ID" onChange={e=>setQ(e.target.value)}/></label>
  </div>
  {!view?<p>Loading the class…</p>:!view.students.length?<p>No learners are enrolled in this class.</p>:<>
   <div className="table-wrap"><table><thead><tr><th>Learner</th><th>Student ID</th><th>Report</th><th>Conduct (out of {view.conductMax})</th><th>Remark (optional)</th></tr></thead>
    <tbody>{list.map(s=>{const r=rows[s.id]||{marks:"",comment:""},can=open(s.status);
     return <tr key={s.id}><td style={{whiteSpace:"normal"}}>{s.name}</td><td>{s.code}</td><td>{STATUS[s.status]||s.status}</td>
      <td><input className="input" type="number" min={0} max={view.conductMax} step="any" disabled={!can} aria-label={"Conduct of "+s.name} value={r.marks} style={{width:100}}
       onChange={e=>setRows({...rows,[s.id]:{...r,marks:e.target.value}})}/></td>
      <td><input className="input" maxLength={300} disabled={!can} aria-label={"Conduct remark for "+s.name} value={r.comment} placeholder={can?"":"Locked: report submitted"}
       onChange={e=>setRows({...rows,[s.id]:{...r,comment:e.target.value}})}/></td></tr>;})}</tbody></table></div>
   <div className="rem-resource-links"><button type="button" className="button" disabled={busy||!changed.length} onClick={save}>{busy?"Saving…":"Save conduct ("+changed.length+")"}</button></div>
  </>}
 </section>;
}

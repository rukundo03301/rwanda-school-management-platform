"use client";
import {useMemo,useState} from "react";
import TvetReportTemplate from "../../../ui/TvetReportTemplate.jsx";
import {cleanClassTemplate,classDesign,hasMarks,moduleKey,ASSESSMENTS} from "../../../../lib/report-class-template.mjs";
import {maxFor} from "../../../../lib/report-design.mjs";
import {TVET_CATEGORIES,categoryFor} from "../../../../lib/report-templates.mjs";
import "./report-studio.css";

const inp={className:"input"};
const USES={fa:"FA (formative)",ia:"IA (integrated)",ca:"CA (comprehensive)"};
const copy=x=>JSON.parse(JSON.stringify(x));

// The report template of one class: which modules print, in which order and group, their Weight, the
// FA, IA and CA the class uses and the words at the top. Set once, it is used for every learner.
export default function ClassTemplate({data,cv,classId,call,reload,setNote}){
 const [t,setT]=useState(()=>copy(cv.template)),[busy,setBusy]=useState(false),[pick,setPick]=useState(""),[own,setOwn]=useState({code:"",name:""});
 const className=cv.name||data.classes.find(c=>c.id===classId)?.name||"Class";
 const set=(k,v)=>setT(x=>({...x,[k]:v}));
 const row=(i,k,v)=>setT(x=>({...x,modules:x.modules.map((m,j)=>j===i?{...m,[k]:v}:m)}));
 const problems=useMemo(()=>{const p=[];cleanClassTemplate(t,p);return p;},[t]);
 const design=useMemo(()=>classDesign(data.design,t),[data.design,t]);
 // Learners of this class and term who already have marks in a module.
 const marked=useMemo(()=>{const n={};for(const s of cv.students)for(const m of s.report?.content?.modules||[])if(hasMarks(m))n[moduleKey(m)]=(n[moduleKey(m)]||0)+1;return n;},[cv]);
 const on=new Set(t.modules.map(moduleKey));
 const free=(cv.catalog||[]).filter(s=>!on.has(moduleKey(s)));
 // Modules print group by group, so moving a module swaps it with its neighbour in the same group.
 const move=(i,by)=>setT(x=>{const l=[...x.modules];let j=i+by;while(l[j]&&l[j].category!==l[i].category)j+=by;if(!l[j])return x;[l[i],l[j]]=[l[j],l[i]];return {...x,modules:l};});
 const takeOff=i=>{const m=t.modules[i],n=marked[moduleKey(m)]||0;
  if(n&&!window.confirm(n+(n===1?" learner has":" learners have")+" marks in "+m.name+". It will leave the report. The marks are kept and come back if you put the module back. Remove it?"))return;
  setT(x=>({...x,modules:x.modules.filter((_,j)=>j!==i),hidden:[...x.hidden,{code:m.code,name:m.name}]}));};
 const add=m=>setT(x=>({...x,modules:[...x.modules,{code:m.code||"",name:m.name,category:categoryFor(m.code)}],hidden:x.hidden.filter(h=>moduleKey(h)!==moduleKey(m))}));
 const addOwn=()=>{const m={code:own.code.trim().toUpperCase(),name:own.name.trim()};if(!m.name)return;if(on.has(moduleKey(m))){setNote("That module is already on the report.");return;}add(m);setOwn({code:"",name:""});};
 const save=async()=>{setBusy(true);setNote("");
  try{const r=(await call({action:"template.save",classId,template:t})).result;await reload();
   setNote("Template saved for "+className+". "+r.updated+(r.updated===1?" report":" reports")+" in progress now follow it."
    +(r.keptWeight.length?" The old Weight was kept for learners whose mark is above the new one: "+r.keptWeight.join(", ")+".":"")+(r.skipped?" "+r.skipped+" could not be changed now; they follow the template when opened.":""));}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 const sample={term_number:1,status:"draft",teacher_comment:"Sample comment: a good term.",content:{conductMarks:Math.round(design.conductMax*0.9),classPosition:"3 out of 28",
  modules:t.modules.filter(m=>m.name).map((m,i)=>{const max=Number(m.max)||maxFor(design,m.code),out={...m,max};for(const [k,p] of [["fa",0.8],["ia",0.75],["ca",0.7]])out[k]=design.uses.includes(k)?Math.round(max*(p-(i%5)*0.04)*10)/10:null;return out;})}};
 const field=(label,k,max,placeholder)=><label>{label}<input {...inp} maxLength={max} value={t[k]||""} placeholder={placeholder} onChange={e=>set(k,e.target.value)}/></label>;
 const group=k=>TVET_CATEGORIES.find(([c])=>c===k)[1];
 return <section>
  <h2>Report template: {className}</h2>
  <p>Set this once. Every learner in this class gets a report with these modules and words, so you do not edit them one by one. Reports already submitted, approved or published do not change.</p>
  <div className="rem-resource-card">
   <h3>Top of the report</h3>
   <div className="rem-resource-toolbar">{field("Report title","reportTitle",80,data.design?.reportTitle)}{field("Qualification title","qualificationTitle",80,"Automatic, e.g. FBO Level 5")}{field("Trade","trade",40,"Automatic, from the class name")}{field("Sector","sector",60,data.design?.sector||"")}</div>
   <fieldset style={{border:0,padding:0,margin:"10px 0 0"}}><legend><strong>Marks this class uses</strong></legend>
    <div className="rem-resource-toolbar">{ASSESSMENTS.map(k=><label key={k} style={{display:"flex",gap:6,alignItems:"center"}}><input type="checkbox" checked={t.uses.includes(k)} onChange={e=>set("uses",ASSESSMENTS.filter(x=>x===k?e.target.checked:t.uses.includes(x)))}/> {USES[k]}</label>)}</div>
    <small>Untick one you do not give, for example IA. Teachers then no longer need to fill it, and it prints as N/A.</small></fieldset>
  </div>
  <div className="rem-resource-card">
   <h3>Modules on the report ({t.modules.length})</h3>
   <p className="rem-resource-banner" style={{margin:"0 0 10px"}}><strong>To remove a module the class does not want on its reports:</strong> press <strong>Remove</strong> on its line, then press <strong>Save template</strong> at the bottom. Every report of this class still being written drops it at once. Marks already typed are kept, and <strong>Put back</strong> brings it back.</p>
   <div className="table-wrap"><table><thead><tr><th>Order</th><th>Code</th><th>Module</th><th>Group</th><th>Weight</th><th/></tr></thead>
    {TVET_CATEGORIES.map(([k])=>{const list=t.modules.map((m,i)=>[m,i]).filter(([m])=>m.category===k);return list.length?<tbody key={k}><tr><th colSpan={6} style={{textAlign:"left"}}>{group(k)}</th></tr>
     {list.map(([m,i],n)=><tr key={moduleKey({code:m.code,name:m.code?"":String(i)})}>
      <td style={{whiteSpace:"nowrap"}}><button type="button" className="button small secondary" aria-label={"Move "+m.name+" up"} disabled={!n} onClick={()=>move(i,-1)}>↑</button> <button type="button" className="button small secondary" aria-label={"Move "+m.name+" down"} disabled={n===list.length-1} onClick={()=>move(i,1)}>↓</button></td>
      <td>{m.code||"—"}</td>
      <td>{m.code?<input {...inp} maxLength={120} aria-label={"Name of "+m.code} value={m.name} onChange={e=>row(i,"name",e.target.value)} style={{minWidth:260}}/>:m.name}</td>
      <td><select {...inp} aria-label={"Group of "+m.name} value={m.category} onChange={e=>row(i,"category",e.target.value)}>{TVET_CATEGORIES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></td>
      <td><input {...inp} type="number" min={1} max={1000} step="any" aria-label={"Weight of "+m.name} placeholder={String(maxFor(data.design,m.code))} value={m.max??""} onChange={e=>row(i,"max",e.target.value)} style={{width:90}}/></td>
      <td><button type="button" className="button small secondary danger" aria-label={"Remove "+m.name+" from this report"} onClick={()=>takeOff(i)}>✕ Remove</button></td></tr>)}</tbody>:null;})}
   </table></div>
   <div className="rem-resource-toolbar" style={{marginTop:12}}>
    <label>Add a module from your school<select {...inp} value={pick} onChange={e=>setPick(e.target.value)}><option value="">Choose a module</option>{free.map(s=><option key={moduleKey(s)} value={moduleKey(s)}>{s.code} {s.name}</option>)}</select></label>
    <button type="button" className="button small" disabled={!pick} onClick={()=>{const m=free.find(s=>moduleKey(s)===pick);if(m)add(m);setPick("");}}>Add to the report</button>
   </div>
   <div className="rem-resource-toolbar">
    <label>Or type a new one: code<input {...inp} maxLength={20} value={own.code} onChange={e=>setOwn({...own,code:e.target.value})} style={{width:130}}/></label>
    <label>Module name<input {...inp} maxLength={120} value={own.name} onChange={e=>setOwn({...own,name:e.target.value})}/></label>
    <button type="button" className="button small secondary" disabled={!own.name.trim()} onClick={addOwn}>Add</button>
   </div>
   {t.hidden.length>0&&<><h4>Removed from this report</h4><ul style={{listStyle:"none",padding:0,margin:0}}>{t.hidden.map(h=><li key={moduleKey(h)} style={{display:"flex",gap:10,alignItems:"center",padding:"4px 0"}}><span>{h.code} {h.name}</span><button type="button" className="button small secondary" onClick={()=>add(h)}>Put back</button></li>)}</ul></>}
  </div>
  {problems.length>0&&<div className="rem-resource-banner" role="alert" style={{borderColor:"#dc2626",color:"#991b1b"}}><strong>Please correct:</strong> {problems.join(" ")}</div>}
  <div className="rem-resource-links"><button type="button" className="button" disabled={busy||problems.length>0||!t.modules.length} onClick={save}>{busy?"Saving…":"Save template for "+className}</button>
   <button type="button" className="button secondary" disabled={busy} onClick={()=>setT(copy(cv.template))}>Undo my changes</button></div>
  <h3>Preview (sample learner)</h3>
  <TvetReportTemplate report={sample} student="Sample LEARNER" studentCode="STU-0000" className={className} yearName={data.year?.name}
   schoolName={data.school?.name} schoolCode={data.school?.code} logoUrl={data.school?.logoUrl} brandColor={data.school?.primaryColor}
   tagline={data.school?.tagline} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={design}/>
 </section>;
}

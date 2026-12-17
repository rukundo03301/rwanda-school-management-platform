"use client";
import {useMemo,useState} from "react";
import TvetReportTemplate from "../../../ui/TvetReportTemplate.jsx";
import {DEFAULT_DESIGN,cleanDesign,designProblems,deliberationLines,abbreviationsText,maxFor} from "../../../../lib/report-design.mjs";
import {categoryFor} from "../../../../lib/report-templates.mjs";

const inp={className:"input"};
const copy=d=>JSON.parse(JSON.stringify(d));

// Report design: the school changes every word, the Max of each module, the pass lines and the
// conduct maximum of its printed learner's assessment report, and sees the result straight away.
// The maths stays the same: FA, IA and CA each out of Max, TO their sum, % and positions from marks.
export default function ReportDesign({data,call,reload,setNote}){
 const [d,setD]=useState(()=>copy(cleanDesign(data.design||{})));
 const [drafts,setDrafts]=useState(false),[busy,setBusy]=useState(false);
 const set=(k,v)=>setD(x=>({...x,[k]:v}));
 const setIn=(group,k,v)=>setD(x=>({...x,[group]:{...x[group],[k]:v}}));
 const problems=designProblems(d);
 const mods=data.designModules||[];
 const clean=useMemo(()=>cleanDesign(d),[d]);
 const save=async()=>{setBusy(true);setNote("");
  try{const r=(await call({action:"design.save",design:d,applyToDrafts:drafts})).result;setD(copy(r.design));
   setNote("Report design saved."+(drafts?" "+r.updated+(r.updated===1?" draft report":" draft reports")+" now use the new Weight.":" New reports use it from now on."));await reload();}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 // A sample learner so the school sees its design with real numbers.
 const sample=useMemo(()=>{
  const list=(mods.length?mods.slice(0,5):[{code:"CCMEN502",name:"Use English at the workplace"},{code:"GENAC502",name:"Apply basics of analytical chemistry"},{code:"FBOBP501",name:"Prepare advanced bakery and pastry products"}]);
  return {term_number:1,status:"draft",content:{modules:list.map((m,i)=>{const max=maxFor(clean,m.code);const fa=Math.round(max*(0.8-i*0.08)*10)/10,ca=Math.round(max*(0.7-i*0.05)*10)/10;
   const total=Math.round((fa+ca)*10)/10;return {code:m.code,name:m.name,category:categoryFor(m.code),max,fa,ia:null,ca,total,outOf:max*2};}),conductMarks:Math.round(clean.conductMax*0.9),classPosition:"3 out of 28",annualPosition:"3 out of 28"},
   teacher_comment:"Sample comment: a good term."};},[mods,clean]);
 const field=(label,k,max,help)=><label>{label}<input {...inp} maxLength={max} value={d[k]??""} placeholder={String(DEFAULT_DESIGN[k]??"")} onChange={e=>set(k,e.target.value)}/>{help&&<small>{help}</small>}</label>;
 return <section>
  <p>Change anything printed on your school's learner's assessment report. This is the starting point for every class. Each class can then have its own modules, Weights and title: open Write reports, choose the class, then Report template of this class. Leave a box empty to use the official wording. Percentages, totals and positions are always worked out from the marks.</p>
  <div className="rem-resource-card">
   <h2>Top of the report</h2>
   <div className="rem-resource-toolbar">
    {field("First line","countryLine",80)}{field("Second line","ministryLine",80)}{field("Report title","reportTitle",80)}
    {field("Qualification word","qualification",40,"Used only when a class has no trade. With a trade it prints like \"FBO Level 5\"")}{field("Sector","sector",60,"Printed when a class has no sector of its own")}
   </div>
  </div>
  <div className="rem-resource-card">
   <h2>Weight (marks out of)</h2>
   <p>FA, IA and CA are each marked out of the module's Weight. Set the Weight your school uses, for example 20, 15 or 100.</p>
   <label>Default Weight for every module<input {...inp} type="number" min={1} max={1000} step="any" value={d.defaultMax??""} onChange={e=>set("defaultMax",e.target.value)}/></label>
   {mods.length>0&&<div className="table-wrap"><table><thead><tr><th>Code</th><th>Module</th><th>Weight</th></tr></thead><tbody>
    {mods.map(m=><tr key={m.code}><td>{m.code}</td><td>{m.name}</td><td><input {...inp} type="number" min={1} max={1000} step="any" aria-label={"Weight for "+m.name}
     placeholder={String(clean.defaultMax)} value={d.moduleMax?.[m.code]??""} onChange={e=>setIn("moduleMax",m.code,e.target.value)}/></td></tr>)}
   </tbody></table></div>}
   <label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={drafts} onChange={e=>setDrafts(e.target.checked)}/> Also give this year's draft reports (not yet submitted) the new Weight for each module</label>
   <small>Submitted, approved and published reports are never changed. Teachers can still change the Weight on any draft.</small>
  </div>
  <div className="rem-resource-card">
   <h2>Rules</h2>
   <div className="rem-resource-toolbar">
    <label>Pass line, specific modules (%)<input {...inp} type="number" min={0} max={100} step="any" value={d.passLines?.specific??""} onChange={e=>setIn("passLines","specific",e.target.value)}/></label>
    <label>Pass line, general modules (%)<input {...inp} type="number" min={0} max={100} step="any" value={d.passLines?.general??""} onChange={e=>setIn("passLines","general",e.target.value)}/></label>
    <label>Pass line, complementary modules (%)<input {...inp} type="number" min={0} max={100} step="any" value={d.passLines?.complementary??""} onChange={e=>setIn("passLines","complementary",e.target.value)}/></label>
    <label>Conduct marks out of<input {...inp} type="number" min={1} max={1000} step="any" value={d.conductMax??""} onChange={e=>set("conductMax",e.target.value)}/></label>
   </div>
   <label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={d.autoPositions!==false} onChange={e=>set("autoPositions",e.target.checked)}/> Work out positions from the marks (1st, 2nd, 3rd… in the class; equal marks share a place)</label>
  </div>
  <div className="rem-resource-card">
   <h2>Words in the table</h2>
   <div className="rem-resource-toolbar">
    {["fa","ia","ca","to","at"].map(k=><label key={k}>Column {DEFAULT_DESIGN.labels[k]}<input {...inp} maxLength={8} value={d.labels?.[k]??""} placeholder={DEFAULT_DESIGN.labels[k]} onChange={e=>setIn("labels",k,e.target.value)}/></label>)}
   </div>
   <div className="rem-resource-toolbar">
    {Object.keys(DEFAULT_DESIGN.groupLabels).map(k=><label key={k}>{DEFAULT_DESIGN.groupLabels[k]}<input {...inp} maxLength={60} value={d.groupLabels?.[k]??""} placeholder={DEFAULT_DESIGN.groupLabels[k]} onChange={e=>setIn("groupLabels",k,e.target.value)}/></label>)}
    {field("Comments row","commentsLabel",60)}
   </div>
  </div>
  <div className="rem-resource-card">
   <h2>Bottom of the report</h2>
   {[0,1,2].map(i=><label key={i}>Deliberation condition {i+1}<input {...inp} maxLength={200} value={d.deliberation?.[i]??""} placeholder={deliberationLines({...clean,deliberation:["","",""]})[i]}
    onChange={e=>set("deliberation",[0,1,2].map(j=>j===i?e.target.value:(d.deliberation?.[j]||"")))}/></label>)}
   <label>Abbreviations<textarea {...inp} maxLength={600} value={d.abbreviations??""} placeholder={abbreviationsText({...clean,abbreviations:""})} onChange={e=>set("abbreviations",e.target.value)}/></label>
   <div className="rem-resource-toolbar">{field("Signature 1","trainerLabel",40)}{field("Signature 2","headLabel",40)}{field("Signature 3","parentLabel",40)}</div>
   {field("Note at the very bottom","footerNote",300)}
  </div>
  {problems.length>0&&<div className="rem-resource-banner" role="alert" style={{borderColor:"#dc2626",color:"#991b1b"}}><strong>Please correct:</strong><ul style={{margin:"6px 0 0 18px"}}>{problems.map(x=><li key={x}>{x}</li>)}</ul></div>}
  <div className="rem-resource-links">
   <button type="button" className="button" disabled={busy||problems.length>0} onClick={save}>Save report design</button>
   <button type="button" className="button secondary" disabled={busy} onClick={()=>setD(copy(DEFAULT_DESIGN))}>Back to the official layout</button>
  </div>
  <h3>Preview (sample learner)</h3>
  <TvetReportTemplate report={sample} student="Sample LEARNER" studentCode="STU-0000" className="L5FBO Food and Beverage Operations" yearName={data.year?.name}
   schoolName={data.school?.name} schoolCode={data.school?.code} logoUrl={data.school?.logoUrl} brandColor={data.school?.primaryColor}
   tagline={data.school?.tagline} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={clean}/>
 </section>;
}

"use client";
import {useState} from "react";
import {POSITION_CATALOG} from "../../lib/school-custom-roles.mjs";
// Job title as a list to choose from. "Other" lets the school write one that is not in the list.
const GROUPS=[["Teaching","teacher"],["Leadership and office","school_admin"],["Support staff","staff"]];
const FIRST={teacher:["Teacher"],school_admin:["Principal"],staff:[]};
export default function JobTitle({value,onChange,used=[],...rest}){
 const groups=GROUPS.map(([l,b])=>[l,[...new Set([...FIRST[b],...POSITION_CATALOG.filter(p=>p.baseRole===b).map(p=>p.name)])]]);
 const known=new Set(groups.flatMap(g=>g[1])),own=[...new Set([...used,value].filter(x=>x&&!known.has(x)))].sort();
 const [other,setOther]=useState(false);
 return <span style={{display:"grid",gap:6}}>
  <select className="input" aria-label="Job title" {...rest} value={other?"__other":value||""} onChange={e=>{const o=e.target.value==="__other";setOther(o);onChange(o?"":e.target.value);}}>
   <option value="">Choose a job title</option>
   {own.length>0&&!other&&<optgroup label="Used at your school">{own.map(t=><option key={t} value={t}>{t}</option>)}</optgroup>}
   {groups.map(([l,ts])=><optgroup key={l} label={l}>{ts.map(t=><option key={t} value={t}>{t}</option>)}</optgroup>)}
   <option value="__other">Other (write it)</option></select>
  {other&&<input className="input" autoFocus maxLength={80} aria-label="Write the job title" placeholder="Write the job title" value={value||""} onChange={e=>onChange(e.target.value)}/>}
 </span>;
}

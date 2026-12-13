"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {buildXlsx,downloadBytes,MIME_XLSX} from "../../../../lib/export-files.js";
import {Icon} from "../../../ui/DashboardShell.jsx";
import "../students/students.css";

// The fees desk: this is where the school makes its money. Every student with what was billed,
// paid, still owed and waiting for approval. Search by Student ID or name; every row opens the
// student's account, where the payment, the bill and the statement are.
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const SHOW=[["all","Everyone"],["owe","Still owe"],["late","Late"],["wait","Waiting for approval"],["paid","Paid up"],["none","No bills yet"]];

export default function FeesDesk({code}){
 const [client,setClient]=useState(null),[d,setD]=useState(null),[err,setErr]=useState(""),[note,setNote]=useState(null),[busy,setBusy]=useState(false);
 const first=useSearchParams().get("show");
 const [q,setQ]=useState(""),[show,setShow]=useState(SHOW.some(x=>x[0]===first)?first:"all"),[cls,setCls]=useState("");
 useEffect(()=>{setClient(browserSupabase());},[]);
 const call=useCallback(async(body)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const r=await fetch("/api/school/"+code+"/student-records",{method:body?"POST":"GET",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code]);
 const load=useCallback(async()=>{try{setD(await call());setErr("");}catch(e){setErr(e.message);}},[call]);
 useEffect(()=>{if(client)load();},[client,load]);
 const rows=d?.students||[];
 const classes=useMemo(()=>[...new Set(rows.map(r=>r.className))].sort(),[rows]);
 const list=useMemo(()=>{const t=q.trim().toLowerCase();return rows.filter(r=>{
  const f=r.fees||{};
  if(t&&!(r.code||"").toLowerCase().includes(t)&&!r.name.toLowerCase().includes(t))return false;
  if(cls&&r.className!==cls)return false;
  if(show==="owe")return f.balance>0;if(show==="late")return f.overdue>0;if(show==="wait")return f.pending>0;
  if(show==="paid")return f.bills>0&&f.balance===0;if(show==="none")return !f.bills;return true;
 }).sort((a,b)=>(b.fees?.balance||0)-(a.fees?.balance||0)||a.name.localeCompare(b.name));},[rows,q,show,cls]);
 const tot=useMemo(()=>rows.reduce((a,r)=>{const f=r.fees||{};a.billed+=f.billed||0;a.paid+=f.paid||0;a.owed+=f.balance||0;a.late+=f.overdue||0;a.wait+=f.pending||0;if(f.balance>0)a.owing++;return a;},{billed:0,paid:0,owed:0,late:0,wait:0,owing:0}),[rows]);
 async function remindAll(){
  if(!window.confirm("Send a fee reminder to the parents of all "+tot.owing+" students who still owe?"))return;
  setBusy(true);setNote(null);
  try{const r=await call({action:"fees.remindAll"});setNote({ok:true,text:"Reminders sent to the parents of "+r.sent+" students."+(r.noParent?" "+r.noParent+" students who owe have no parent with a login yet.":"")});}
  catch(e){setNote({ok:false,text:e.message});}finally{setBusy(false);}
 }
 function excel(){
  const bytes=buildXlsx([{name:"School fees",title:"School fees - "+new Date().toLocaleDateString("en-GB"),
   columns:[{header:"Student ID",width:16},{header:"Name",width:30},{header:"Class",width:16},{header:"Billed (RWF)",width:16,type:"int"},{header:"Paid (RWF)",width:16,type:"int"},{header:"Still owed (RWF)",width:18,type:"int"},{header:"Late (RWF)",width:14,type:"int"},{header:"Waiting approval (RWF)",width:22,type:"int"}],
   rows:list.map(r=>{const f=r.fees||{};return [r.code,r.name,r.className,f.billed||0,f.paid||0,f.balance||0,f.overdue||0,f.pending||0];})}]);
  downloadBytes("school-fees-"+new Date().toISOString().slice(0,10)+".xlsx",MIME_XLSX,bytes);
 }
 if(err)return <section className="ds-panel"><h2>School Fees</h2><p className="sr-alert">{err}</p></section>;
 if(!d)return <section className="ds-panel"><p>Loading school fees…</p></section>;
 if(!d.can?.finance)return <section className="ds-panel"><h2>School Fees</h2><p>Only the school owner and staff with finance rights can see school fees. Ask the owner to give you finance rights in Fees &amp; Payments → Finance Permissions.</p></section>;
 const acct=(r,act)=>"/s/"+code+"/students?student="+r.id+(act?"&do="+act:"");
 return <div className="sr-wrap">
  <section className="ds-panel">
   <div className="sr-head"><div><h2><Icon name="wallet"/> School Fees</h2><p className="muted">Every student and what they owe. Click a student to take a payment, add a bill (school fees, meals, boarding, uniform…) or download their statement.</p></div></div>
   <div className="sr-stats">
    <button className={"sr-stat blue"+(show==="all"?" on":"")} onClick={()=>setShow("all")}><small>Billed</small><b>{rwf(tot.billed)}</b></button>
    <button className={"sr-stat green"+(show==="paid"?" on":"")} onClick={()=>setShow("paid")}><small>Collected</small><b>{rwf(tot.paid)}</b></button>
    <button className={"sr-stat red"+(show==="owe"?" on":"")} onClick={()=>setShow("owe")}><small>Still owed · {tot.owing} students</small><b>{rwf(tot.owed)}</b></button>
    <button className={"sr-stat orange"+(show==="wait"?" on":"")} onClick={()=>setShow("wait")}><small>Waiting for approval</small><b>{rwf(tot.wait)}</b></button>
   </div>
   <div className="sr-actions">
    {d.can.approve&&tot.wait>0&&<a className="button small" href={"/s/"+code+"/fees?tab=payments"}>Approve waiting payments</a>}
    {d.can.newFee&&<a className="button secondary small" href={"/s/"+code+"/fees?tab=catalog"}>Set a fee and bill a whole class</a>}
    {d.can.remind&&tot.owing>0&&<button className="button secondary small" disabled={busy} onClick={remindAll}>{busy?"Sending…":"Remind all parents who owe"}</button>}
    <button className="button secondary small" onClick={excel}>Download this list (Excel)</button>
   </div>
   {note&&<p className={note.ok?"sr-ok":"sr-alert"}>{note.text}</p>}
   <div className="sr-filters">
    <input className="input" autoFocus placeholder="Search by Student ID or name" value={q} onChange={e=>setQ(e.target.value)}/>
    <select className="input" value={cls} onChange={e=>setCls(e.target.value)}><option value="">All classes</option>{classes.map(c=><option key={c}>{c}</option>)}</select>
    <select className="input" value={show} onChange={e=>setShow(e.target.value)}>{SHOW.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
   </div>
   <p className="micro">{list.length} of {rows.length} students</p>
   <div className="sr-scroll"><table className="sr-table sr-click"><thead><tr><th>Student</th><th>Class</th><th>Billed</th><th>Paid</th><th>Still owed</th><th/></tr></thead><tbody>
    {list.slice(0,400).map(r=>{const f=r.fees||{};return <tr key={r.id} onClick={()=>{location.href=acct(r);}}>
     <td><a href={acct(r)} onClick={e=>e.stopPropagation()}><b>{r.name}</b></a><br/><small className="muted">{r.code}</small></td>
     <td>{r.className}</td><td>{f.bills?rwf(f.billed):<span className="muted">No bills</span>}</td><td className="pos">{f.paid?rwf(f.paid):""}</td>
     <td>{f.bills?(f.balance>0?<span className={"sr-owe"+(f.overdue>0?" late":"")}>{rwf(f.balance)}</span>:<span className="sr-paid">Paid</span>):""}
      {f.pending>0&&<><br/><small className="sr-wait">{rwf(f.pending)} waiting</small></>}</td>
     <td className="sr-rowbtns" onClick={e=>e.stopPropagation()}>
      {d.can.record&&f.balance>0&&<a className="button small" href={acct(r,"pay")}>Take payment</a>}
      {d.can.bill&&<a className="button secondary small" href={acct(r,"bill")}>Add bill</a>}
     </td></tr>;})}
   </tbody></table></div>
   {list.length>400&&<p className="micro">Showing the first 400. Search by Student ID or name to find others.</p>}
  </section>
 </div>;
}

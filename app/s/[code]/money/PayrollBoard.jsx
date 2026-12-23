"use client";
import {Fragment,useState} from "react";
import {Icon} from "../../../ui/DashboardShell.jsx";
import {ITEM_KINDS,payRows} from "../../../../lib/payroll-refresh.mjs";
import {buildXlsx,downloadBytes,MIME_XLSX} from "../../../../lib/export-files.js";
import {paySheetPdf,payslipsPdf,paySheets,monthLabel} from "../../../../lib/payroll-docs.mjs";

// Salaries to pay: one month at a time, everyone on one list. For each person: the account they are
// paid on, their salary, what is added, what is taken off, and what they will receive.
const METHOD={mtn_momo:"MTN MoMo",airtel_money:"Airtel Money",bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};
const KIND=Object.fromEntries(ITEM_KINDS.map(([k,l,s])=>[k,{label:l,sign:s}]));
const num=v=>Number(v||0).toLocaleString("en-US"),rwf=v=>num(v)+" RWF";
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Kigali"}).format(new Date());
const dmy=s=>{const [y,m,d]=String(s||"").slice(0,10).split("-");return d?d+"/"+m+"/"+y:"";};
const STATUS={none:["Not prepared yet","none"],draft:["Prepared, waiting for the owner","pending"],approved:["Approved, ready to pay","approved"],paid:["Paid","paid"]};
const initials=n=>String(n).split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join("").toUpperCase();

export default function PayrollBoard({d,run,busy,code}){
 const [period,setPeriod]=useState(today().slice(0,7)),[q,setQ]=useState(""),[only,setOnly]=useState("all"),[openId,setOpenId]=useState(""),[adding,setAdding]=useState(null),[edit,setEdit]=useState(null);
 const runs=d.payroll.filter(r=>r.status!=="cancelled"),r=runs.find(x=>x.period===period)||null,status=r?.status||"none";
 const items=(d.payItems||[]).filter(i=>i.period===period),rows=payRows(d.staff,r,items);
 const month=period?monthLabel(period):"";
 const prev=runs.filter(x=>x.status==="paid"&&x.period<period).sort((a,b)=>a.period<b.period?1:-1)[0],prevBy=new Map((prev?.lines||[]).map(l=>[l.auth_user_id,l]));
 const locked=status==="approved"||status==="paid";
 const counted=rows.filter(x=>x.counts),sum=k=>counted.reduce((a,x)=>a+x[k],0),total=r?Number(r.total_rwf):counted.reduce((a,x)=>a+Math.max(0,x.net),0);
 const flags=x=>{const w=[],p=prevBy.get(x.id);if(x.noSalary&&!locked)w.push("No salary set");if(x.old)w.push(x.line?"Salary changed since":"Not on this month yet");
  if(x.net<0)w.push("Deductions are more than the pay");
  if(!locked&&x.counts&&!x.noSalary){if(prev&&!p)w.push("New on payroll");if(p&&Number(p.base_rwf)!==x.base)w.push("Salary was "+rwf(p.base_rwf));
   if(x.bonus>x.base*0.5&&x.bonus>0)w.push("Bonus is more than half the salary");if(Number(x.line?.deductions_rwf)>0&&!x.line.note)w.push("Deduction without a reason");}
  return w;};
 const noAccount=x=>!!x.staff?.pay&&x.method!=="cash"&&!x.account&&x.base>0;
 const lists={all:rows,unchecked:rows.filter(x=>x.line&&!x.line.checked_at),extras:rows.filter(x=>x.reimburse||x.canteen||x.other||x.bonus),nosalary:rows.filter(x=>x.noSalary),noaccount:rows.filter(noAccount)};
 const pills=[["all","Everyone"],...(status==="draft"?[["unchecked","Still to check"]]:[]),["extras","With additions or deductions"],["nosalary","No salary set"],["noaccount","No account number"]];
 const shown=(lists[only]||rows).filter(x=>!q||(x.name+" "+x.job+" "+x.account).toLowerCase().includes(q.toLowerCase()));
 const left=lists.unchecked.length,stale=rows.filter(x=>x.old).length;
 const setup=id=>"/s/"+code+"/money?tab=salaries"+(id?"&person="+id:"");
 const refresh=()=>run({action:"payroll.refresh",runId:r.id},j=>{const x=j.result,parts=[x.added&&x.added+" added",x.changed&&x.changed+" changed",x.removed&&x.removed+" taken off"].filter(Boolean);
  return parts.length?month+" updated: "+parts.join(", ")+". New total "+rwf(x.total)+".":month+" already matches Salary setup. Nothing changed.";});
 const pick=p=>{setPeriod(p);setOnly("all");setOpenId("");setEdit(null);setAdding(null);};
 const at={none:sum("base")>0?1:0,draft:left?2:3,approved:4,paid:5}[status];
 return <>
  <section className={"pb-hero "+status}>
   <div className="pb-top"><div><small>Salaries</small><h3>{month||"Choose a month"}</h3><span className={"mn-status "+STATUS[status][1]}>{STATUS[status][0]}</span></div>
    <div className="pb-total"><small>{status==="paid"?"Paid in total":"To pay in total"}</small><b>{rwf(total)}</b><span>{(n=>n+(n===1?" person":" people"))(counted.filter(x=>x.net>0).length)}</span></div></div>
   <ol className="pb-steps">{["Set salaries","Prepare the month","Check each person","Owner approves","Pay"].map((l,i)=><li key={l} className={i<at?"done":i===at?"now":""}><span>{i<at?"✓":i+1}</span>{l}</li>)}</ol>
   <div className="pb-bar">
    <label>Month<input className="input" type="month" value={period} onChange={e=>pick(e.target.value)}/></label>
    {runs.slice(0,6).map(x=><button key={x.id} type="button" className={"pb-month"+(x.period===period?" on":"")} onClick={()=>pick(x.period)}>{monthLabel(x.period)}</button>)}
    <div className="pb-acts">
     {!r&&d.can.record&&<button className="button" disabled={busy||!period} onClick={()=>run({action:"payroll.create",period},j=>"Salaries for "+month+" prepared: "+j.result.people+" people, "+rwf(j.result.total))}>Prepare salaries</button>}
     {status==="draft"&&d.can.owner&&<button className="button" disabled={busy||left>0||!r.lines.length} onClick={()=>run({action:"payroll.approve",runId:r.id},"Salaries for "+month+" approved")}>Approve salaries</button>}
     {status==="approved"&&d.can.record&&<button className="button" disabled={busy} onClick={()=>run({action:"payroll.paid",runId:r.id},"Salaries for "+month+" marked as paid")}>Mark as paid</button>}
     {status==="draft"&&d.can.record&&<button className="button secondary" disabled={busy} onClick={refresh}>Update this month</button>}
     {((status==="draft")||(status==="approved"&&d.can.owner))&&d.can.record&&<button className="button secondary" disabled={busy} onClick={()=>{if(window.confirm("Cancel the salaries prepared for "+month+"? You can prepare them again."))run({action:"payroll.cancel",runId:r.id},"The salaries for "+month+" were cancelled");}}>Cancel this month</button>}
    </div></div>
   {status==="draft"&&left>0&&<p className="pb-tip">{left} {left===1?"person is":"people are"} still to check. Tick Checked on each line, then the owner can approve.</p>}
   {status==="draft"&&stale>0&&<p className="pb-tip warn">{stale} {stale===1?"person has":"people have"} a new or changed salary. Press Update this month to bring it in.</p>}
   {status==="approved"&&<p className="pb-tip">Send each person the amount under "Will receive", give the payslips, then press Mark as paid.</p>}
  </section>

  <div className="pb-cards">
   <div><Icon name="users"/><small>Salaries</small><b>{rwf(sum("base"))}</b></div>
   <div className="plus"><Icon name="wallet"/><small>Bonus and money to pay back</small><b>+ {rwf(sum("bonus")+sum("reimburse"))}</b></div>
   <div className="minus"><Icon name="wallet"/><small>Canteen</small><b>− {rwf(sum("canteen"))}</b></div>
   <div className="minus"><Icon name="alert"/><small>Advances and other deductions</small><b>− {rwf(sum("other"))}</b></div>
  </div>

  <section className="ds-panel">
   <div className="mn-row"><h3>All staff</h3><div className="mn-row"><input className="input" style={{width:230}} aria-label="Search staff" placeholder="Search name or account" value={q} onChange={e=>setQ(e.target.value)}/>
    {d.can.record&&!locked&&<button className="button" onClick={()=>setAdding(adding?null:{who:""})}>+ Canteen, advance or pay back</button>}</div></div>
   {adding&&<ItemForm staff={d.staff} period={period} who={adding.who} run={run} busy={busy} onDone={()=>setAdding(null)}/>}
   <div className="mn-pills sm">{pills.map(([k,l])=><button key={k} type="button" className={only===k?"on":""} aria-pressed={only===k} onClick={()=>setOnly(k)}>{l} ({lists[k].length})</button>)}</div>
   {r&&<PayFiles d={d} r={r} items={items}/>}
   <div className="pb-scroll"><table className="mn-table pb-table"><thead><tr><th>Name</th><th>Paid on account</th><th className="n">Salary</th><th className="n">Bonus</th><th className="n">Pay back</th><th className="n">Canteen</th><th className="n">Other deductions</th><th className="n">{status==="paid"?"Received":"Will receive"}</th>{r&&<th>Checked</th>}<th/></tr></thead><tbody>
    {shown.map(x=>{const on=openId===x.id,w=flags(x);return <Fragment key={x.id}><tr className={(on?"on ":"")+(x.counts?"":"off")}>
     <td><div className="pb-who"><i>{initials(x.name)}</i><div><b>{x.name}</b><small>{x.job||"No job title"}</small>{w.map(t=><span key={t} className="mn-warn">{t}</span>)}</div></div></td>
     <td>{x.method?<><b className="pb-acc">{x.account||(x.method==="cash"?"Cash":"No number yet")}</b><small className="muted">{[x.method==="cash"&&!x.account?"":METHOD[x.method],x.accountName].filter(Boolean).join(" · ")}</small></>:<small className="muted">Not set</small>}
      {d.can.owner&&(noAccount(x)||(x.noSalary&&x.staff))&&<a className="pb-link" href={setup(x.id)}>{x.noSalary?"Set salary":"Add account"}</a>}</td>
     <td className="n">{num(x.base)}</td><td className="n plus">{x.bonus?"+ "+num(x.bonus):"–"}</td><td className="n plus">{x.reimburse?"+ "+num(x.reimburse):"–"}</td><td className="n minus">{x.canteen?"− "+num(x.canteen):"–"}</td><td className="n minus">{x.other?"− "+num(x.other):"–"}</td>
     <td className="n"><b className="pb-net">{num(x.net)}</b></td>
     {r&&<td>{!x.line?<small className="muted">Not added</small>:status==="draft"&&d.can.record?<label className="mn-tick"><input type="checkbox" aria-label={"Checked: "+x.name} checked={!!x.line.checked_at} disabled={busy} onChange={e=>run({action:"payroll.check",lineId:x.line.id,checked:e.target.checked})}/><small>{x.line.checked_at?x.line.checkedByName:"Not yet"}</small></label>:<small>{x.line.checked_at?"✓ "+x.line.checkedByName:"Not checked"}</small>}</td>}
     <td><button type="button" className="button secondary small" aria-expanded={on} onClick={()=>{setOpenId(on?"":x.id);setEdit(null);}}>{on?"Close":"Details"}</button></td></tr>
     {on&&<tr className="pb-open"><td colSpan={r?10:9}><Detail x={x} d={d} r={r} month={month} period={period} locked={locked} run={run} busy={busy} edit={edit} setEdit={setEdit} past={runs.filter(p=>p.status==="paid").map(p=>({p,l:p.lines.find(l=>l.auth_user_id===x.id)})).filter(z=>z.l).slice(0,6)}/></td></tr>}
    </Fragment>;})}
    {!shown.length&&<tr><td colSpan={10}>Nobody in this list.</td></tr>}
   </tbody><tfoot><tr className="mn-total"><td colSpan={2}>Total for everyone (RWF)</td><td className="n">{num(sum("base"))}</td><td className="n">{num(sum("bonus"))}</td><td className="n">{num(sum("reimburse"))}</td><td className="n">{num(sum("canteen"))}</td><td className="n">{num(sum("other"))}</td><td className="n">{num(total)}</td><td colSpan={r?2:1}/></tr></tfoot></table></div>
  </section>
 </>;
}

// How one person's pay is worked out, line by line, with the forms to change it.
function Detail({x,d,r,month,period,locked,run,busy,edit,setEdit,past}){
 const l=x.line,typed=Number(l?.deductions_rwf||0),can=d.can.record&&!locked;
 const e=edit||{bonus:l?.bonus_rwf||0,deductions:typed,note:l?.note||""};
 const net=x.net-x.bonus+typed+Number(e.bonus||0)-Number(e.deductions||0);
 return <div className="pb-detail">
  <div><h4>How {month} is worked out</h4><ul className="pb-sum">
   <li><span>Salary</span><b>{rwf(x.base)}</b></li>
   {x.bonus>0&&<li className="plus"><span>Bonus</span><b>+ {rwf(x.bonus)}</b></li>}
   {x.items.map(i=><li key={i.id} className={KIND[i.kind].sign>0?"plus":"minus"}><span>{KIND[i.kind].label}: {i.title}<small>{dmy(i.item_on)}{i.recordedByName?" · "+i.recordedByName:""}{can&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Remove "+i.title+" ("+rwf(i.amount_rwf)+") from "+x.name+"?"))run({action:"payItem.remove",itemId:i.id},"Removed from "+x.name+"'s pay");}}>Remove</button>}</small></span><b>{KIND[i.kind].sign>0?"+":"−"} {rwf(i.amount_rwf)}</b></li>)}
   {typed>0&&<li className="minus"><span>Deduction{l.note?": "+l.note:""}</span><b>− {rwf(typed)}</b></li>}
   <li className="net"><span>{r?.status==="paid"?"Received":"Will receive"}</span><b>{rwf(x.net)}</b></li></ul></div>
  <div>
   {can&&x.staff&&<><h4>Add to this month</h4><ItemForm staff={d.staff} period={period} who={x.id} fixed run={run} busy={busy}/></>}
   {r?.status==="draft"&&l&&d.can.record&&<><h4>Bonus or one-time deduction</h4><form className="pb-form" onSubmit={async ev=>{ev.preventDefault();if(await run({action:"payroll.line",lineId:l.id,bonus:Number(e.bonus||0),deductions:Number(e.deductions||0),note:e.note},"Saved. Check this line again."))setEdit(null);}}>
     <label>Bonus<input className="input" type="number" min={0} value={e.bonus} onChange={v=>setEdit({...e,bonus:v.target.value})}/></label>
     <label>Deduction<input className="input" type="number" min={0} value={e.deductions} onChange={v=>setEdit({...e,deductions:v.target.value})}/></label>
     <label className="wide">Reason (needed for a deduction)<input className="input" maxLength={300} value={e.note} onChange={v=>setEdit({...e,note:v.target.value})}/></label>
     <button className="button small" disabled={busy||!edit||net<0||(Number(e.deductions||0)>0&&!String(e.note||"").trim())}>Save</button><small className="muted">Will receive {rwf(net)}</small></form></>}
   {past.length>0&&<><h4>Paid before</h4><ul className="pb-sum">{past.map(({p,l:y})=><li key={p.id}><span>{monthLabel(p.period)}</span><b>{rwf(y.net_rwf)}</b></li>)}</ul></>}
   {locked&&!past.length&&<p className="muted">This month is {r.status}. It can no longer be changed.</p>}
  </div></div>;
}

function ItemForm({staff,period,who,fixed,run,busy,onDone}){
 const blank={userId:who||"",kind:"canteen",title:"",amount:"",on:today()};
 const [f,setF]=useState(blank);
 return <form className={"pb-form"+(fixed?"":" box")} onSubmit={async e=>{e.preventDefault();
   if(await run({action:"payItem.add",userId:f.userId,period,kind:f.kind,title:f.title,amount:Number(f.amount),itemOn:f.on},KIND[f.kind].label+" of "+rwf(f.amount)+" added for "+(staff.find(s=>s.id===f.userId)?.name||"this person")+" in "+monthLabel(period))){setF({...blank,kind:f.kind});}}}>
  {!fixed&&<label>Who<select className="input" required value={f.userId} onChange={e=>setF({...f,userId:e.target.value})}><option value="">Choose a person</option>{staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
  <label>What<select className="input" value={f.kind} onChange={e=>setF({...f,kind:e.target.value})}>{ITEM_KINDS.map(([k,l,s])=><option key={k} value={k}>{l} ({s>0?"added to pay":"taken from pay"})</option>)}</select></label>
  <label>Amount (RWF)<input className="input" type="number" required min={1} step={1} value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
  <label>For what<input className="input" required minLength={2} maxLength={160} placeholder={f.kind==="canteen"?"Lunch and tea":f.kind==="reimbursement"?"Bus ticket bought for the school":"Write what it is for"} value={f.title} onChange={e=>setF({...f,title:e.target.value})}/></label>
  <label>Date<input className="input" type="date" required value={f.on} onChange={e=>setF({...f,on:e.target.value})}/></label>
  <button className="button small" disabled={busy}>{busy?"Saving…":"Add"}</button>{onDone&&<button type="button" className="button secondary small" onClick={onDone}>Close</button>}
  {f.kind==="reimbursement"&&<small className="muted wide">It is paid with the salary, so do not also record it under Expenses.</small>}
 </form>;
}

function PayFiles({d,r,items}){
 const school=d.school?.name||"School",methodBy=Object.fromEntries(d.staff.map(s=>[s.id,s.pay?.payment_method])),accountBy=Object.fromEntries(d.staff.map(s=>[s.id,[s.pay?.account_number,s.pay?.account_name].filter(Boolean).join(" · ")]));
 const full={...r,lines:r.lines.map(l=>({...l,items:items.filter(i=>i.auth_user_id===l.auth_user_id).map(i=>({label:KIND[i.kind].label+": "+i.title,amount:KIND[i.kind].sign*Number(i.amount_rwf)}))}))};
 const name=k=>(school+"-"+k+"-"+r.period).replace(/[^A-Za-z0-9-]+/g,"-"),pdf="application/pdf";
 return <div className="mn-files"><b>Download</b>
  <button className="button secondary small" onClick={()=>downloadBytes(name("salaries")+".pdf",pdf,paySheetPdf(school,full,methodBy,accountBy))}>Pay sheet (PDF)</button>
  <button className="button secondary small" onClick={()=>downloadBytes(name("salaries")+".xlsx",MIME_XLSX,buildXlsx(paySheets(school,full,methodBy,accountBy)))}>Pay sheet (Excel)</button>
  <button className="button secondary small" onClick={()=>downloadBytes(name("payslips")+".pdf",pdf,payslipsPdf(school,full,full.lines,methodBy,accountBy))}>All payslips (PDF)</button>
  <select className="input" aria-label="One payslip" value="" onChange={e=>{const l=full.lines.find(x=>x.id===e.target.value);if(l)downloadBytes(name("payslip-"+l.name)+".pdf",pdf,payslipsPdf(school,full,[l],methodBy,accountBy));}}>
   <option value="">One person's payslip…</option>{r.lines.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></div>;
}

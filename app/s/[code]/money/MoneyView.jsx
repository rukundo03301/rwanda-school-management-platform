"use client";
import {useCallback,useEffect,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {Icon} from "../../../ui/DashboardShell.jsx";
import {buildXlsx,downloadBytes,MIME_XLSX} from "../../../../lib/export-files.js";
import {paySheetPdf,payslipsPdf,paySheets} from "../../../../lib/payroll-docs.mjs";
import {EXPENSE_GROUPS,expenseType} from "../../../../lib/expense-types.mjs";
import {PERIOD_KINDS,periodRange} from "../../../../lib/finance-periods.mjs";
import "./money.css";

const METHOD={mtn_momo:"MTN MoMo",airtel_money:"Airtel Money",bank_transfer:"Bank transfer",cash:"Cash",other:"Other"};
const TABS=[["pnl","Profit and loss","chart","blue"],["expenses","Expenses and bills","wallet","orange"],["payroll","Salaries to pay","check","green"],["salaries","Salary setup","users","purple"]];
const rwf=v=>Number(v||0).toLocaleString("en-US")+" RWF";
const short=v=>{const n=Number(v||0),a=Math.abs(n);return (n<0?"-":"")+(a>=1e6?(a/1e6).toFixed(1)+"M":a>=1e3?Math.round(a/1e3)+"k":String(a));};
const monthName=m=>new Date(m+"-01T00:00:00").toLocaleDateString("en-GB",{month:"short",year:"numeric"});
// Dates are school days in Rwanda. Read date-only values as text, never through new Date(),
// which shifts them a day for anyone west of UTC.
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Kigali"}).format(new Date());
const dmy=s=>{const [y,m,d]=String(s||"").slice(0,10).split("-");return y&&m&&d?d+"/"+m+"/"+y:"";};

export default function MoneyView({code}){
 const sp=useSearchParams(),router=useRouter();
 const tab=TABS.some(t=>t[0]===sp.get("tab"))?sp.get("tab"):"pnl";
 const [client,setClient]=useState(null),[d,setD]=useState(null),[err,setErr]=useState(""),[note,setNote]=useState(null),[busy,setBusy]=useState(false);
 useEffect(()=>{setClient(browserSupabase());},[]);
 const [per,setPer]=useState(null),[range,setRange]=useState(null);
 const call=useCallback(async body=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw Error("Your school sign-in has expired. Sign in again.");
  const q=!body&&range?"?from="+range.from+"&to="+range.to:"";
  const r=await fetch("/api/school/"+code+"/money"+q,{method:body?"POST":"GET",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"Request failed");return j;
 },[client,code,range]);
 const load=useCallback(()=>call().then(x=>{setD(x);setErr("");}).catch(e=>setErr(e.message)),[call]);
 useEffect(()=>{if(client)load();},[client,load]);
 const run=useCallback(async(body,ok)=>{setBusy(true);setNote(null);
  try{const j=await call(body);await load();if(ok)setNote({ok:true,text:typeof ok==="function"?ok(j):ok});return j;}
  catch(e){setNote({ok:false,text:e.message});return null;}finally{setBusy(false);}},[call,load]);
 if(err&&!d)return <section className="ds-panel"><h3>Money and profit are not available</h3><p role="alert">{err}</p></section>;
 if(!d)return <section className="ds-panel"><p>Loading money and profit…</p></section>;
 const t=d.totals,margin=t.income?Math.round(t.profit*100/t.income):0;
 const typeOf=k=>expenseType(k,d.customTypes||[]);
 const shown=range||{from:d.range.from,to:d.range.to,label:d.year?.name?"Academic year "+d.year.name:dmy(d.range.from)+" to "+dmy(d.range.to)};
 const props={d,run,busy,typeOf,period:shown};
 return <div className="mn-wrap">
  <header className="mn-head"><div><h2>Money and Profit</h2><p>Money in is school fees received. Money out is approved expenses and paid salaries.</p></div></header>
  <Period d={d} per={per} setPer={setPer} shown={shown} apply={r=>{setNote(null);setRange(r);}}/>
  <div className="mn-stats">
   <div className="mn-stat green"><Icon name="wallet"/><div><small>Money in (fees received)</small><b>{rwf(t.income)}</b></div></div>
   <div className="mn-stat orange"><Icon name="alert"/><div><small>Expenses and bills</small><b>{rwf(t.costs-t.salaries)}</b></div></div>
   <div className="mn-stat purple"><Icon name="users"/><div><small>Salaries paid</small><b>{rwf(t.salaries)}</b></div></div>
   <div className={"mn-stat "+(t.profit>=0?"blue":"red")}><Icon name="chart"/><div><small>{t.profit>=0?"Profit":"Loss"} ({margin}% of money in)</small><b>{rwf(t.profit)}</b></div></div>
  </div>
  <nav className="mn-tabs" role="tablist">{TABS.map(([k,l,ic,c])=><button key={k} role="tab" aria-selected={tab===k} className={"mn-tab "+c+(tab===k?" on":"")} onClick={()=>{setNote(null);router.push("/s/"+code+"/money?tab="+k,{scroll:false});}}>
   <Icon name={ic} size={17}/>{l}{k==="expenses"&&d.pendingExpenses>0&&<span className="mn-badge">{d.pendingExpenses}</span>}</button>)}</nav>
  {note&&<div className={"notice "+(note.ok?"info":"error")} role={note.ok?"status":"alert"}>{note.text}</div>}
  {tab==="pnl"&&<Pnl d={d} typeOf={typeOf} period={shown}/>}
  {tab==="expenses"&&<Expenses {...props}/>}
  {tab==="payroll"&&<Payroll {...props} code={code}/>}
  {tab==="salaries"&&<Salaries {...props}/>}
 </div>;
}

// Report period: academic year, term, fiscal year, quarter, month or chosen dates.
function Period({d,per,setPer,shown,apply}){
 const periods=d.periods||{years:[],terms:[]};
 const thisYear=Number(today().slice(0,4));
 const p=per||{kind:"year",yearId:d.year?.id||periods.years[0]?.id||"",termKey:"",fy:thisYear,quarter:Math.ceil(Number(today().slice(5,7))/3),month:today().slice(0,7),from:d.range.from,to:d.range.to};
 const set=x=>setPer({...p,...x});
 const r=periodRange(p,periods);
 const yearName=id=>(periods.years.find(y=>y.id===id)||{}).name||"";
 const fys=[];for(let y=thisYear+1;y>=thisYear-5;y--)fys.push(y);
 return <section className="ds-panel mn-period">
  <div className="mn-period-now"><div><small>Report period</small><b>{shown.label}</b><span>{dmy(shown.from)} to {dmy(shown.to)}</span></div>
   <div><small>Report date</small><b>{dmy(today())}</b></div></div>
  <div className="mn-period-pick">
   <label>Show<select className="input" value={p.kind} onChange={e=>set({kind:e.target.value})}>{PERIOD_KINDS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
   {p.kind==="year"&&<label>Academic year<select className="input" value={p.yearId} onChange={e=>set({yearId:e.target.value})}><option value="">Choose</option>{periods.years.map(y=><option key={y.id} value={y.id}>{y.name}{y.status==="current"?" (current)":""}</option>)}</select></label>}
   {p.kind==="term"&&<label>Term<select className="input" value={p.termKey} onChange={e=>set({termKey:e.target.value})}><option value="">Choose</option>{periods.terms.map(t=>{const k=t.academic_year_id+"#"+t.term_number;return <option key={k} value={k}>Term {t.term_number} · {yearName(t.academic_year_id)}</option>;})}</select></label>}
   {(p.kind==="fy"||p.kind==="quarter")&&<label>Year<select className="input" value={p.fy} onChange={e=>set({fy:Number(e.target.value)})}>{fys.map(y=><option key={y} value={y}>{y}</option>)}</select></label>}
   {p.kind==="quarter"&&<label>Quarter<select className="input" value={p.quarter} onChange={e=>set({quarter:Number(e.target.value)})}>{[1,2,3,4].map(q=><option key={q} value={q}>{["Q1 (Jan to Mar)","Q2 (Apr to Jun)","Q3 (Jul to Sep)","Q4 (Oct to Dec)"][q-1]}</option>)}</select></label>}
   {p.kind==="month"&&<label>Month<input className="input" type="month" value={p.month} onChange={e=>set({month:e.target.value})}/></label>}
   {p.kind==="custom"&&<><label>From<input className="input" type="date" value={p.from} onChange={e=>set({from:e.target.value})}/></label><label>To<input className="input" type="date" value={p.to} onChange={e=>set({to:e.target.value})}/></label></>}
   <button className="button" disabled={!r} onClick={()=>r&&apply(r)}>Show this period</button>
  </div>
  {p.kind==="term"&&!periods.terms.length&&<p className="muted">No terms are set up yet. Add term dates in Term Reports, or choose another period.</p>}
  {p.kind==="custom"&&!r&&p.from&&p.to&&<p className="muted">The start date must be before the end date.</p>}
 </section>;
}

function Pnl({d,typeOf,period}){
 const max=Math.max(1,...d.pnl.map(r=>Math.max(r.income,r.costs)));
 const cats=Object.entries(d.totals.byCat).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
 const allCosts=d.totals.costs||1;
 return <>
  <section className="ds-panel"><h3>Month by month</h3>
   <div className="mn-legend"><span><i className="g"/>Money in</span><span><i className="r"/>Money out</span></div>
   <div className="mn-bars" role="img" aria-label="Money in and money out by month">{d.pnl.map(r=><div key={r.month} className="mn-barcol" title={monthName(r.month)+": in "+rwf(r.income)+", out "+rwf(r.costs)}>
    <div className="mn-barpair"><i className="g" style={{height:(r.income*100/max)+"%"}}/><i className="r" style={{height:(r.costs*100/max)+"%"}}/></div>
    <small>{monthName(r.month).split(" ")[0]}</small><b className={r.profit<0?"neg":""}>{short(r.profit)}</b></div>)}</div>
  </section>
  <section className="ds-panel"><div className="mn-row"><h3>Profit and loss statement</h3>
   <button className="button secondary small" onClick={()=>downloadBytes("profit-and-loss-"+period.from+"-to-"+period.to+".xlsx",MIME_XLSX,buildXlsx([{name:"Profit and loss",
    title:(d.school?.name||"School")+" - Profit and loss - "+period.label+" ("+dmy(period.from)+" to "+dmy(period.to)+") - Report date "+dmy(today()),
    columns:[{header:"Month",width:16},{header:"Money in (RWF)",width:18,type:"int"},{header:"Salaries (RWF)",width:18,type:"int"},{header:"Other expenses (RWF)",width:20,type:"int"},{header:"Profit or loss (RWF)",width:20,type:"int"}],
    rows:[...d.pnl.map(r=>[monthName(r.month),r.income,r.salaries,r.costs-r.salaries,r.profit]),["Total",d.totals.income,d.totals.salaries,d.totals.costs-d.totals.salaries,d.totals.profit],[],
     ["Where the money goes","","","",""],["Salaries","","",d.totals.salaries,""],...cats.map(([k,v])=>[typeOf(k).label,"","",v,""])]}]))}>Profit and loss (Excel)</button></div>
   <table className="mn-table"><thead><tr><th>Month</th><th>Money in</th><th>Salaries</th><th>Other expenses</th><th>Profit or loss</th></tr></thead><tbody>
    {d.pnl.map(r=><tr key={r.month}><td>{monthName(r.month)}</td><td className="in">{rwf(r.income)}</td><td>{rwf(r.salaries)}</td><td>{rwf(r.costs-r.salaries)}</td><td className={r.profit<0?"neg":"pos"}><b>{rwf(r.profit)}</b></td></tr>)}
    <tr className="mn-total"><td>Total</td><td className="in">{rwf(d.totals.income)}</td><td>{rwf(d.totals.salaries)}</td><td>{rwf(d.totals.costs-d.totals.salaries)}</td><td className={d.totals.profit<0?"neg":"pos"}>{rwf(d.totals.profit)}</td></tr>
   </tbody></table>
  </section>
  <section className="ds-panel"><h3>Where the money goes</h3>
   {!cats.length&&!d.totals.salaries?<p className="muted">No approved expenses or paid salaries yet in this period.</p>:<div className="mn-split">
    {d.totals.salaries>0&&<div className="mn-catrow"><span style={{background:"#7c3aed"}}/><b>Salaries</b><div className="mn-catbar"><i style={{width:(d.totals.salaries*100/allCosts)+"%",background:"#7c3aed"}}/></div><em>{rwf(d.totals.salaries)}</em></div>}
    {cats.map(([k,v])=>{const t=typeOf(k);return <div key={k} className="mn-catrow"><span style={{background:t.color}}/><b>{t.label}</b><div className="mn-catbar"><i style={{width:(v*100/allCosts)+"%",background:t.color}}/></div><em>{rwf(v)}</em></div>;})}
   </div>}
   <p className="muted">Fees still owed by parents are not counted until they are paid. See Fees and Finance for students past due.</p>
  </section>
 </>;
}

function Expenses({d,run,busy,typeOf,period}){
 const [f,setF]=useState(null),[cat,setCat]=useState("all"),[st,setSt]=useState("all"),[newType,setNewType]=useState(null);
 const custom=(d.customTypes||[]).filter(x=>x.active);
 const used=[...new Set(d.expenses.map(e=>e.category))].sort((a,b)=>typeOf(a).label.localeCompare(typeOf(b).label));
 const list=d.expenses.filter(e=>(cat==="all"||e.category===cat)&&(st==="all"||e.status===st));
 return <>
  <section className="ds-panel">
   <div className="mn-row"><h3>Expenses and bills</h3>{d.can.record&&!f&&<button className="button" onClick={()=>setF({category:"",title:"",amount:"",spentOn:today(),paidTo:"",method:"cash",reference:"",notes:""})}><Icon name="plus" size={16}/> Record an expense</button>}</div>
   <p className="muted">{d.can.owner?"Expenses you record are approved straight away. Expenses recorded by your accountant wait for your approval.":"Expenses you record wait for the owner's approval before they count in profit and loss."}</p>
   <div className="mn-files"><b>Download</b><button className="button secondary small" onClick={()=>downloadBytes("expenses-"+period.from+"-to-"+period.to+".xlsx",MIME_XLSX,buildXlsx([{name:"Expenses",title:(d.school?.name||"School")+" - Expenses - "+period.label+" ("+dmy(period.from)+" to "+dmy(period.to)+") - Report date "+dmy(today()),
    columns:[{header:"Date",width:12},{header:"Type",width:22},{header:"Description",width:40},{header:"Paid to",width:22},{header:"How",width:14},{header:"Reference",width:16},{header:"Amount (RWF)",width:16,type:"int"},{header:"Status",width:12},{header:"Recorded by",width:20}],
    rows:[...list.map(e=>[dmy(e.spent_on),typeOf(e.category).label,e.title,e.paid_to||"",METHOD[e.method]||e.method||"",e.reference||"",Number(e.amount_rwf),e.status,e.recordedByName||""]),[],["","","Total","","","",list.reduce((a,e)=>a+Number(e.amount_rwf),0),"",""]]}]))}>Expenses list (Excel)</button></div>
   {f&&<form className="mn-form" onSubmit={async e=>{e.preventDefault();if(await run({action:"expense.add",...f},d.can.owner?"Expense saved":"Expense saved and sent to the owner for approval"))setF(null);}}>
    <label>What was it for<select className="input" required value={f.category} onChange={e=>{if(e.target.value==="__new"){setNewType("");return;}setF({...f,category:e.target.value});}}>
     <option value="">Choose the type of expense</option>
     {EXPENSE_GROUPS.map(g=><optgroup key={g.group} label={g.group}>{g.items.map(([k,l])=><option key={k} value={k}>{l}</option>)}</optgroup>)}
     {custom.length>0&&<optgroup label="Your own types">{custom.map(x=><option key={x.id} value={"custom:"+x.id}>{x.name}</option>)}</optgroup>}
     <option value="__new">+ Add your own type…</option></select></label>
    {newType!==null&&<div className="mn-newtype"><label>Name of the new expense type<input className="input" autoFocus maxLength={60} placeholder="Example: Bread for students" value={newType} onChange={e=>setNewType(e.target.value)}/></label>
     <div className="mn-actions"><button type="button" className="button small" disabled={busy||newType.trim().length<2} onClick={async()=>{const j=await run({action:"expenseType.add",name:newType},x=>"\""+x.result.name+"\" added to the list and chosen.");if(j){setF(v=>({...v,category:j.result.key}));setNewType(null);}}}>Add type</button>
     <button type="button" className="button secondary small" onClick={()=>setNewType(null)}>Cancel</button></div></div>}
    <label>Description<input className="input" required minLength={2} maxLength={160} placeholder="Example: Maize flour 50 kg, REG electricity November" value={f.title} onChange={e=>setF({...f,title:e.target.value})}/></label>
    <label>Amount (RWF)<input className="input" required type="number" min={1} step={1} value={f.amount} onChange={e=>setF({...f,amount:e.target.value})}/></label>
    <label>Date paid<input className="input" required type="date" value={f.spentOn} onChange={e=>setF({...f,spentOn:e.target.value})}/></label>
    <label>Paid to<input className="input" maxLength={160} placeholder="Supplier or person" value={f.paidTo} onChange={e=>setF({...f,paidTo:e.target.value})}/></label>
    <label>Paid by<select className="input" value={f.method} onChange={e=>setF({...f,method:e.target.value})}>{Object.entries(METHOD).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Receipt or reference<input className="input" maxLength={120} value={f.reference} onChange={e=>setF({...f,reference:e.target.value})}/></label>
    <div className="mn-actions"><button className="button" disabled={busy}>Save expense</button><button type="button" className="button secondary" onClick={()=>{setF(null);setNewType(null);}}>Cancel</button></div></form>}
   {d.can.owner&&custom.length>0&&<div className="mn-owntypes"><b>Your own types</b>{custom.map(x=><span key={x.id} className="mn-cat">{x.name}<button type="button" title={"Remove "+x.name+" from the list"} aria-label={"Remove "+x.name} disabled={busy} onClick={()=>run({action:"expenseType.remove",typeId:x.id},"\""+x.name+"\" removed from the list. Old expenses keep it.")}>×</button></span>)}</div>}
   <div className="mn-pills"><button className={cat==="all"?"on":""} onClick={()=>setCat("all")}>All</button>{used.map(k=>{const {label:l,color:c}=typeOf(k);return <button key={k} className={cat===k?"on":""} style={cat===k?{background:c,borderColor:c}:{borderColor:c,color:c}} onClick={()=>setCat(k)}>{l}</button>;})}</div>
   <div className="mn-pills sm">{[["all","Any status"],["pending","Waiting for approval"],["approved","Approved"],["rejected","Rejected"]].map(([k,l])=><button key={k} className={st===k?"on":""} onClick={()=>setSt(k)}>{l}</button>)}</div>
   <table className="mn-table"><thead><tr><th>Date</th><th>Expense</th><th>Type</th><th>Amount</th><th>Status</th><th/></tr></thead><tbody>
    {list.map(e=><tr key={e.id}><td>{dmy(e.spent_on)}</td><td><b>{e.title}</b><br/><small className="muted">{[e.paid_to,METHOD[e.method],e.reference,e.recordedByName&&"recorded by "+e.recordedByName].filter(Boolean).join(" · ")}</small></td>
     <td>{(()=>{const t=typeOf(e.category);return <span className="mn-cat" style={{background:t.color+"1a",color:t.color}}>{t.label}</span>;})()}</td><td><b>{rwf(e.amount_rwf)}</b></td>
     <td><span className={"mn-status "+e.status}>{e.status==="pending"?"Waiting for approval":e.status==="approved"?"Approved":"Rejected"}</span></td>
     <td>{d.can.owner&&e.status==="pending"&&<div className="mn-row"><button className="button small" disabled={busy} onClick={()=>run({action:"expense.decide",expenseId:e.id,decision:"approve"},"Expense approved")}>Approve</button>
      <button className="button secondary small" disabled={busy} onClick={()=>run({action:"expense.decide",expenseId:e.id,decision:"reject"},"Expense rejected")}>Reject</button></div>}
      {d.can.owner&&e.status!=="pending"&&<button className="button secondary small" disabled={busy} onClick={()=>run({action:"expense.delete",expenseId:e.id},"Expense deleted")}>Delete</button>}</td></tr>)}
    {!list.length&&<tr><td colSpan={6}>No expenses here yet.</td></tr>}
   </tbody></table>
  </section>
 </>;
}

const pdfMime="application/pdf";
function PayFiles({d,r}){
 const school=d.school?.name||"School",methodBy=Object.fromEntries(d.staff.map(s=>[s.id,s.pay?.payment_method]));
 const name=k=>(school+"-"+k+"-"+r.period).replace(/[^A-Za-z0-9-]+/g,"-");
 const [who,setWho]=useState("");
 return <div className="mn-files">
  <b>Download</b>
  <button className="button secondary small" onClick={()=>downloadBytes(name("salaries")+".pdf",pdfMime,paySheetPdf(school,r,methodBy))}>Pay sheet (PDF)</button>
  <button className="button secondary small" onClick={()=>downloadBytes(name("salaries")+".xlsx",MIME_XLSX,buildXlsx(paySheets(school,r,methodBy)))}>Pay sheet (Excel)</button>
  <button className="button secondary small" onClick={()=>downloadBytes(name("payslips")+".pdf",pdfMime,payslipsPdf(school,r,r.lines,methodBy))}>All payslips (PDF)</button>
  <select className="input" aria-label="One payslip" value={who} onChange={e=>{const l=r.lines.find(x=>x.id===e.target.value);setWho("");if(l)downloadBytes(name("payslip-"+l.name)+".pdf",pdfMime,payslipsPdf(school,r,[l],methodBy));}}>
   <option value="">One person's payslip…</option>{r.lines.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
 </div>;
}

// The four steps to pay teachers and staff, with the step the school is on lit up.
function PaySteps({d,code}){
 const runs=d.payroll.filter(r=>r.status!=="cancelled"),cur=runs[0];
 const noPay=d.staff.filter(s=>!s.pay||!s.pay.active||Number(s.pay.monthly_salary_rwf)===0).length;
 const at=!d.staff.some(s=>s.pay&&Number(s.pay.monthly_salary_rwf)>0)?1:!cur||cur.status==="paid"?2:cur.status==="draft"?3:4;
 const steps=[["Set each person's salary","Salary setup tab: amount, pay day, MoMo or bank."+(noPay?" "+noPay+" people have none yet.":""),"/s/"+code+"/money?tab=salaries"],
  ["Prepare the month","Choose the month and press Prepare salaries. Add bonuses or deductions.",null],
  ["Check and approve","The accountant ticks each line. The owner presses Approve salaries.",null],
  ["Pay and mark as paid","Send each person their money (MoMo or bank), give payslips, then press Mark as paid.",null]];
 return <ol className="mn-steps">{steps.map(([t,h,href],i)=><li key={t} className={i+1<at?"done":i+1===at?"now":""}>
  <span>{i+1<at?"✓":i+1}</span><div><b>{href?<a href={href}>{t}</a>:t}</b><small>{h}</small></div></li>)}</ol>;
}

function Payroll({d,run,busy,code}){
 const next=today().slice(0,7);
 const [period,setPeriod]=useState(next),[edit,setEdit]=useState(null);
 const open=d.payroll.filter(r=>r.status!=="cancelled");
 const STATUS={draft:["Prepared, waiting for the owner","pending"],approved:["Approved, ready to pay","approved"],paid:["Paid","paid"],cancelled:["Cancelled","rejected"]};
 return <>
  <section className="ds-panel"><h3>How to pay teachers and staff</h3><PaySteps d={d} code={code}/></section>
  <section className="ds-panel">
   <h3>Prepare a month's salaries</h3>
   <p className="muted">Uses each person's salary from Salary setup ({rwf(d.monthlyPayroll)} a month in total). The accountant prepares it, the owner approves it, then it is marked paid and counts in profit and loss.</p>
   {d.can.record&&<div className="mn-row" style={{justifyContent:"flex-start"}}><label className="mn-inline">Month<input className="input" type="month" value={period} onChange={e=>setPeriod(e.target.value)}/></label>
    <button className="button" disabled={busy||!period} onClick={()=>run({action:"payroll.create",period},j=>"Salaries for "+monthName(period)+" prepared: "+j.result.people+" people, "+rwf(j.result.total))}>Prepare salaries</button></div>}
  </section>
  {open.map(r=>{
   const prev=d.payroll.filter(x=>x.status==="paid"&&x.period<r.period).sort((a,b)=>a.period<b.period?1:-1)[0];
   const prevBy=new Map((prev?.lines||[]).map(l=>[l.auth_user_id,l]));
   const warn=l=>{const w=[],p=prevBy.get(l.auth_user_id),b=Number(l.base_rwf);
    if(prev&&!p)w.push("New on payroll");
    if(p&&Number(p.base_rwf)!==b)w.push("Salary changed from "+rwf(p.base_rwf));
    if(Number(l.bonus_rwf)>b*0.5&&Number(l.bonus_rwf)>0)w.push("Bonus is more than half the salary");
    if(Number(l.deductions_rwf)>0&&!l.note)w.push("Deduction without a reason");
    if(Number(l.net_rwf)===0)w.push("Nothing to pay");
    if(b+Number(l.bonus_rwf)-Number(l.deductions_rwf)!==Number(l.net_rwf))w.push("Does not add up");
    return w;};
   const onRun=new Set(r.lines.map(l=>l.auth_user_id));
   const missingPay=d.staff.filter(s=>!s.pay||!s.pay.active||Number(s.pay.monthly_salary_rwf)===0);
   const leftOut=d.staff.filter(s=>s.pay&&s.pay.active&&Number(s.pay.monthly_salary_rwf)>0&&!onRun.has(s.id));
   const done=r.lines.filter(l=>l.checked_at).length,all=r.lines.length,flagged=r.lines.filter(l=>warn(l).length).length;
   const change=prev&&Number(prev.total_rwf)?Math.round((Number(r.total_rwf)-Number(prev.total_rwf))*100/Number(prev.total_rwf)):null;
   return <section key={r.id} className="ds-panel mn-run">
   <div className="mn-row"><div><h3>Salaries for {monthName(r.period)}</h3><span className={"mn-status "+STATUS[r.status][1]}>{STATUS[r.status][0]}</span> <b className="mn-big">{rwf(r.total_rwf)}</b></div>
    <div className="mn-row">
     {r.status==="draft"&&d.can.owner&&<button className="button" disabled={busy||done<all} title={done<all?"Check every salary first":""} onClick={()=>run({action:"payroll.approve",runId:r.id},"Salaries for "+monthName(r.period)+" approved")}>Approve salaries</button>}
     {r.status==="approved"&&d.can.record&&<button className="button" disabled={busy} onClick={()=>run({action:"payroll.paid",runId:r.id},"Salaries for "+monthName(r.period)+" marked as paid")}>Mark as paid</button>}
     {(r.status==="draft"||(r.status==="approved"&&d.can.owner))&&d.can.record&&<button className="button secondary" disabled={busy} onClick={()=>run({action:"payroll.cancel",runId:r.id},"Payroll cancelled")}>Cancel</button>}
    </div></div>
   {r.status==="approved"&&<div className="mn-check warn" style={{margin:"10px 0"}}>Approved. Now send each person the amount in <b>To pay</b> by the way shown in Salary setup, hand out the payslips, then press <b>Mark as paid</b>.</div>}
   <PayFiles d={d} r={r}/>
   {r.status==="draft"&&<div className="mn-checks">
    <div className={"mn-check "+(done===all?"ok":"todo")}><b>{done} of {all}</b> salaries checked{done<all?". Tick Checked on each line before the owner can approve.":". Ready for the owner to approve."}</div>
    <div className={"mn-check "+(flagged?"warn":"ok")}><b>{flagged}</b> {flagged===1?"line needs":"lines need"} a closer look (marked below)</div>
    {change!==null&&<div className={"mn-check "+(Math.abs(change)>10?"warn":"ok")}>Total is <b>{change>0?"+":""}{change}%</b> compared with {monthName(prev.period)} ({rwf(prev.total_rwf)})</div>}
    {leftOut.length>0&&<div className="mn-check warn">Not on this payroll but has a salary: <b>{leftOut.map(s=>s.name).join(", ")}</b>. Cancel and prepare again to include them.</div>}
    {missingPay.length>0&&<div className="mn-check warn"><b>{missingPay.length}</b> teachers or staff have no salary set, so they are not paid: {missingPay.slice(0,6).map(s=>s.name).join(", ")}{missingPay.length>6?" and "+(missingPay.length-6)+" more":""}.</div>}
   </div>}
   <table className="mn-table"><thead><tr><th>Name</th><th>Job</th><th>Salary</th><th>Bonus</th><th>Deductions</th><th>To pay</th><th>Checked</th><th/></tr></thead><tbody>
    {r.lines.map(l=>{const w=warn(l);return edit?.id===l.id?<tr key={l.id}><td><b>{l.name}</b></td><td>{l.job_title}</td><td>{rwf(l.base_rwf)}</td>
     <td><input className="input mn-num" type="number" min={0} aria-label="Bonus" value={edit.bonus} onChange={e=>setEdit({...edit,bonus:e.target.value})}/></td>
     <td><input className="input mn-num" type="number" min={0} aria-label="Deductions" value={edit.deductions} onChange={e=>setEdit({...edit,deductions:e.target.value})}/></td>
     <td colSpan={2}><input className="input" maxLength={300} placeholder="Reason (needed for a deduction)" aria-label="Note" value={edit.note} onChange={e=>setEdit({...edit,note:e.target.value})}/>
      <small className="muted">To pay: {rwf(Number(l.base_rwf)+Number(edit.bonus||0)-Number(edit.deductions||0))}</small></td>
     <td><button className="button small" disabled={busy||(Number(edit.deductions||0)>0&&!String(edit.note||"").trim())||Number(l.base_rwf)+Number(edit.bonus||0)-Number(edit.deductions||0)<0} onClick={async()=>{if(await run({action:"payroll.line",lineId:l.id,bonus:Number(edit.bonus||0),deductions:Number(edit.deductions||0),note:edit.note},"Saved. Check this line again."))setEdit(null);}}>Save</button>
      <button className="button secondary small" onClick={()=>setEdit(null)}>Cancel</button></td></tr>
     :<tr key={l.id} className={w.length&&r.status==="draft"?"mn-flag":""}><td><b>{l.name}</b>{l.note&&<><br/><small className="muted">{l.note}</small></>}{r.status==="draft"&&w.map(x=><span key={x} className="mn-warn">{x}</span>)}</td><td>{l.job_title}</td><td>{rwf(l.base_rwf)}</td><td>{rwf(l.bonus_rwf)}</td><td>{rwf(l.deductions_rwf)}</td><td><b>{rwf(l.net_rwf)}</b></td>
      <td>{r.status==="draft"&&d.can.record?<label className="mn-tick"><input type="checkbox" checked={!!l.checked_at} disabled={busy} onChange={e=>run({action:"payroll.check",lineId:l.id,checked:e.target.checked})}/>{l.checked_at?<small>{l.checkedByName}</small>:<small>Not yet</small>}</label>
       :l.checked_at?<small>✓ {l.checkedByName}</small>:<small className="muted">Not checked</small>}</td>
      <td>{r.status==="draft"&&d.can.record&&<button className="button secondary small" onClick={()=>setEdit({id:l.id,bonus:l.bonus_rwf,deductions:l.deductions_rwf,note:l.note})}>Change</button>}</td></tr>;})}
   </tbody></table>
  </section>;})}
  {!open.length&&<section className="ds-panel"><p>No salaries prepared yet.</p></section>}
 </>;
}

function Salaries({d,run,busy}){
 const [edit,setEdit]=useState(null),[q,setQ]=useState("");
 const ROLE={teacher:"Teacher",staff:"Staff",school_admin:"Principal / admin"};
 const shown=d.staff.filter(s=>!q||(s.name+" "+s.email).toLowerCase().includes(q.toLowerCase()));
 const missing=d.staff.filter(s=>!s.pay).length;
 return <section className="ds-panel">
  <div className="mn-row"><h3>Salary setup</h3><input className="input" style={{maxWidth:260}} aria-label="Search staff" placeholder="Search" value={q} onChange={e=>setQ(e.target.value)}/></div>
  <p className="muted">Set the monthly salary and the pay day for every teacher and staff member. {missing?missing+" people have no salary yet.":"Everyone has a salary."} Monthly total: <b>{rwf(d.monthlyPayroll)}</b>.</p>
  {!d.can.owner&&<p className="notice info">Only the school owner can set or change salaries.</p>}
  <table className="mn-table"><thead><tr><th>Name</th><th>Role</th><th>Job title</th><th>Monthly salary</th><th>Pay day</th><th>Paid by</th><th/></tr></thead><tbody>
   {shown.map(s=>edit?.userId===s.id?<tr key={s.id}><td><b>{s.name}</b></td><td>{s.roles.map(r=>ROLE[r]||r).join(", ")}</td>
    <td><input className="input" maxLength={80} aria-label="Job title" value={edit.jobTitle} onChange={e=>setEdit({...edit,jobTitle:e.target.value})}/></td>
    <td><input className="input mn-num" type="number" min={0} aria-label="Monthly salary" value={edit.monthlySalary} onChange={e=>setEdit({...edit,monthlySalary:e.target.value})}/></td>
    <td><select className="input" aria-label="Pay day" value={edit.payDay} onChange={e=>setEdit({...edit,payDay:Number(e.target.value)})}>{Array.from({length:28},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}</select></td>
    <td><select className="input" aria-label="Paid by" value={edit.method} onChange={e=>setEdit({...edit,method:e.target.value})}>{Object.entries(METHOD).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></td>
    <td>{(()=>{const old=Number(s.pay?.monthly_salary_rwf||0),nw=Number(edit.monthlySalary||0);return (old&&Math.abs(nw-old)>old*0.3)||(!old&&nw>5000000)?<label className="mn-tick mn-big-change"><input type="checkbox" checked={!!edit.sure} onChange={e=>setEdit({...edit,sure:e.target.checked})}/><small>{old?"Big change from "+rwf(old)+". Yes, this is correct":"Yes, "+rwf(nw)+" a month is correct"}</small></label>:null;})()}
     <button className="button small" disabled={busy||edit.monthlySalary===""||Number(edit.monthlySalary)<0||(()=>{const old=Number(s.pay?.monthly_salary_rwf||0),nw=Number(edit.monthlySalary||0);return ((old&&Math.abs(nw-old)>old*0.3)||(!old&&nw>5000000))&&!edit.sure;})()} onClick={async()=>{const nw=Number(edit.monthlySalary);const {sure,...rest}=edit;
     if(await run({action:"pay.set",...rest,monthlySalary:nw},s.name+": "+rwf(edit.monthlySalary)+" a month, paid on day "+edit.payDay))setEdit(null);}}>Save</button>
     <button className="button secondary small" onClick={()=>setEdit(null)}>Cancel</button></td></tr>
    :<tr key={s.id}><td><b>{s.name}</b><br/><small className="muted">{s.email}</small></td><td>{s.roles.map(r=>ROLE[r]||r).join(", ")}</td><td>{s.pay?.job_title||""}</td>
     <td>{s.pay?<b>{rwf(s.pay.monthly_salary_rwf)}</b>:<span className="mn-status pending">Not set</span>}</td><td>{s.pay?"Day "+s.pay.pay_day:""}</td><td>{s.pay?METHOD[s.pay.payment_method]:""}</td>
     <td>{d.can.owner&&<button className="button secondary small" onClick={()=>setEdit({userId:s.id,jobTitle:s.pay?.job_title||(s.roles.includes("teacher")?"Teacher":""),monthlySalary:s.pay?.monthly_salary_rwf??"",payDay:s.pay?.pay_day||28,method:s.pay?.payment_method||"bank_transfer"})}>{s.pay?"Change":"Set salary"}</button>}</td></tr>)}
  </tbody></table>
 </section>;
}

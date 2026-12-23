"use client";
import JobTitle from "../../../ui/JobTitle.jsx";
import {useCallback,useEffect,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {browserSupabase} from "../../../../lib/client.js";
import {Icon} from "../../../ui/DashboardShell.jsx";
import PayrollBoard from "./PayrollBoard.jsx";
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
  {tab==="payroll"&&<PayrollBoard {...props} code={code}/>}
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
   {f&&<form className="mn-form" onSubmit={async e=>{e.preventDefault();if(await run({action:f.expenseId?"expense.edit":"expense.add",...f},f.expenseId?"Expense changed":d.can.owner?"Expense saved":"Expense saved and sent to the owner for approval"))setF(null);}}>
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
    <div className="mn-actions"><button className="button" disabled={busy}>{f.expenseId?"Save change":"Save expense"}</button><button type="button" className="button secondary" onClick={()=>{setF(null);setNewType(null);}}>Cancel</button></div></form>}
   {d.can.owner&&custom.length>0&&<div className="mn-owntypes"><b>Your own types</b>{custom.map(x=><span key={x.id} className="mn-cat">{x.name}<button type="button" title={"Remove "+x.name+" from the list"} aria-label={"Remove "+x.name} disabled={busy} onClick={()=>run({action:"expenseType.remove",typeId:x.id},"\""+x.name+"\" removed from the list. Old expenses keep it.")}>×</button></span>)}</div>}
   <div className="mn-pills"><button className={cat==="all"?"on":""} onClick={()=>setCat("all")}>All</button>{used.map(k=>{const {label:l,color:c}=typeOf(k);return <button key={k} className={cat===k?"on":""} style={cat===k?{background:c,borderColor:c}:{borderColor:c,color:c}} onClick={()=>setCat(k)}>{l}</button>;})}</div>
   <div className="mn-pills sm">{[["all","Any status"],["pending","Waiting for approval"],["approved","Approved"],["rejected","Rejected"]].map(([k,l])=><button key={k} className={st===k?"on":""} onClick={()=>setSt(k)}>{l}</button>)}</div>
   <table className="mn-table"><thead><tr><th>Date</th><th>Expense</th><th>Type</th><th>Amount</th><th>Status</th><th/></tr></thead><tbody>
    {list.map(e=><tr key={e.id}><td>{dmy(e.spent_on)}</td><td><b>{e.title}</b><br/><small className="muted">{[e.paid_to,METHOD[e.method],e.reference,e.recordedByName&&"recorded by "+e.recordedByName].filter(Boolean).join(" · ")}</small></td>
     <td>{(()=>{const t=typeOf(e.category);return <span className="mn-cat" style={{background:t.color+"1a",color:t.color}}>{t.label}</span>;})()}</td><td><b>{rwf(e.amount_rwf)}</b></td>
     <td><span className={"mn-status "+e.status}>{e.status==="pending"?"Waiting for approval":e.status==="approved"?"Approved":"Rejected"}</span></td>
     <td>{(d.can.owner||(e.mine&&e.status==="pending"))&&<button className="button secondary small" disabled={busy} onClick={()=>{setF({expenseId:e.id,category:e.category,title:e.title,amount:e.amount_rwf,spentOn:e.spent_on,paidTo:e.paid_to||"",method:e.method||"cash",reference:e.reference||"",notes:e.notes||""});window.scrollTo({top:0,behavior:"smooth"});}}>Edit</button>}
      {d.can.owner&&e.status==="pending"&&<div className="mn-row"><button className="button small" disabled={busy} onClick={()=>run({action:"expense.decide",expenseId:e.id,decision:"approve"},"Expense approved")}>Approve</button>
      <button className="button secondary small" disabled={busy} onClick={()=>run({action:"expense.decide",expenseId:e.id,decision:"reject"},"Expense rejected")}>Reject</button></div>}
      {d.can.owner&&e.status!=="pending"&&<button className="button secondary small" disabled={busy} onClick={()=>run({action:"expense.delete",expenseId:e.id},"Expense deleted")}>Delete</button>}</td></tr>)}
    {!list.length&&<tr><td colSpan={6}>No expenses here yet.</td></tr>}
   </tbody></table>
  </section>
 </>;
}

function Salaries({d,run,busy}){
 const editOf=s=>({userId:s.id,jobTitle:s.pay?.job_title||(s.roles.includes("teacher")?"Teacher":""),monthlySalary:s.pay?.monthly_salary_rwf??"",payDay:s.pay?.pay_day||28,method:s.pay?.payment_method||"bank_transfer",accountNumber:s.pay?.account_number||"",accountName:s.pay?.account_name||""});
 // A link from the salary list opens one person ready to edit.
 const want=useSearchParams().get("person"),first=d.can.owner?d.staff.find(s=>s.id===want):null;
 const [edit,setEdit]=useState(()=>first?editOf(first):null),[q,setQ]=useState(first?.name||"");
 const ROLE={teacher:"Teacher",staff:"Staff",school_admin:"Principal / admin"};
 const shown=d.staff.filter(s=>!q||(s.name+" "+s.email).toLowerCase().includes(q.toLowerCase()));
 const missing=d.staff.filter(s=>!Number(s.pay?.monthly_salary_rwf)).length;
 return <section className="ds-panel">
  <div className="mn-row"><h3>Salary setup</h3><input className="input" style={{maxWidth:260}} aria-label="Search staff" placeholder="Search" value={q} onChange={e=>setQ(e.target.value)}/></div>
  <p className="muted">Set the monthly salary and the pay day for every teacher and staff member. {missing?missing+(missing===1?" person has":" people have")+" no salary yet.":"Everyone has a salary."} Monthly total: <b>{rwf(d.monthlyPayroll)}</b>.</p>
  {!d.can.owner&&<p className="notice info">Only the school owner can set or change salaries.</p>}
  <table className="mn-table"><thead><tr><th>Name</th><th>Role</th><th>Job title</th><th>Monthly salary</th><th>Pay day</th><th>Paid on account</th><th/></tr></thead><tbody>
   {shown.map(s=>edit?.userId===s.id?<tr key={s.id}><td><b>{s.name}</b></td><td>{s.roles.map(r=>ROLE[r]||r).join(", ")}</td>
    <td><JobTitle value={edit.jobTitle} used={d.staff.map(x=>x.pay?.job_title)} onChange={v=>setEdit({...edit,jobTitle:v})}/></td>
    <td><input className="input mn-num" type="number" min={0} aria-label="Monthly salary" value={edit.monthlySalary} onChange={e=>setEdit({...edit,monthlySalary:e.target.value})}/></td>
    <td><select className="input" aria-label="Pay day" value={edit.payDay} onChange={e=>setEdit({...edit,payDay:Number(e.target.value)})}>{Array.from({length:28},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}</select></td>
    <td><select className="input" aria-label="Paid by" value={edit.method} onChange={e=>setEdit({...edit,method:e.target.value})}>{Object.entries(METHOD).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
     {edit.method!=="cash"&&<><input className="input" maxLength={60} style={{display:"block",marginTop:6,width:"100%"}} aria-label="Account or phone number" placeholder={/momo|airtel/.test(edit.method)?"Phone number, 078…":"Account number"} value={edit.accountNumber} onChange={e=>setEdit({...edit,accountNumber:e.target.value})}/>
     <input className="input" maxLength={120} style={{display:"block",marginTop:6,width:"100%"}} aria-label="Bank or account name" placeholder={/momo|airtel/.test(edit.method)?"Name on the number":"Bank name"} value={edit.accountName} onChange={e=>setEdit({...edit,accountName:e.target.value})}/></>}</td>
    <td>{(()=>{const old=Number(s.pay?.monthly_salary_rwf||0),nw=Number(edit.monthlySalary||0);return (old&&Math.abs(nw-old)>old*0.3)||(!old&&nw>5000000)?<label className="mn-tick mn-big-change"><input type="checkbox" checked={!!edit.sure} onChange={e=>setEdit({...edit,sure:e.target.checked})}/><small>{old?"Big change from "+rwf(old)+". Yes, this is correct":"Yes, "+rwf(nw)+" a month is correct"}</small></label>:null;})()}
     <button className="button small" disabled={busy||edit.monthlySalary===""||Number(edit.monthlySalary)<0||(()=>{const old=Number(s.pay?.monthly_salary_rwf||0),nw=Number(edit.monthlySalary||0);return ((old&&Math.abs(nw-old)>old*0.3)||(!old&&nw>5000000))&&!edit.sure;})()} onClick={async()=>{const nw=Number(edit.monthlySalary);const {sure,...rest}=edit;
     if(await run({action:"pay.set",...rest,monthlySalary:nw},s.name+": "+rwf(edit.monthlySalary)+" a month, paid on day "+edit.payDay))setEdit(null);}}>Save</button>
     <button className="button secondary small" onClick={()=>setEdit(null)}>Cancel</button></td></tr>
    :<tr key={s.id}><td><b>{s.name}</b><br/><small className="muted">{s.email}</small></td><td>{s.roles.map(r=>ROLE[r]||r).join(", ")}</td><td>{s.pay?.job_title||""}</td>
     <td>{s.pay?<b>{rwf(s.pay.monthly_salary_rwf)}</b>:<span className="mn-status pending">Not set</span>}</td><td>{s.pay?"Day "+s.pay.pay_day:""}</td><td>{s.pay?<>{s.pay.account_number&&<><b>{s.pay.account_number}</b><br/></>}<small className="muted">{[METHOD[s.pay.payment_method],s.pay.account_name].filter(Boolean).join(" · ")}</small></>:""}</td>
     <td>{d.can.owner&&<button className="button secondary small" onClick={()=>setEdit(editOf(s))}>{s.pay?"Change":"Set salary"}</button>}</td></tr>)}
  </tbody></table>
 </section>;
}
